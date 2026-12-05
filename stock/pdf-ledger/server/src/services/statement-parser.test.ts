import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Settings } from '@pdf-ledger/shared';
import type { PdfPageText, PositionedText } from './pdf-text.js';
import { extractPdfText } from './pdf-text.js';
import { parseStatement } from './statement-parser.js';

const settings: Settings = {
  bankAccountName: '普通預金',
  accountRules: [
    { keyword: '家賃', account: '地代家賃', side: 'withdrawal' },
    { keyword: '電気', account: '水道光熱費', side: 'withdrawal' },
    { keyword: '電話', account: '通信費', side: 'withdrawal' },
    { keyword: '売上', account: '売上高', side: 'deposit' },
  ],
  formats: [{
    name: '標準', dateMaxX: 120, withdrawalMinX: 305, withdrawalMaxX: 398,
    depositMinX: 398, depositMaxX: 486, balanceMinX: 486,
  }],
};

function item(str: string, x: number, y: number): PositionedText {
  return { str, x, y };
}

function page(rows: PositionedText[][]): PdfPageText[] {
  return [{ pageNumber: 1, items: rows.flat() }];
}

describe('parseStatement', () => {
  it('splits rows into date, description, withdrawal and deposit by column', () => {
    const result = parseStatement(page([
      [item('日付', 48, 760), item('摘要', 124, 760), item('お支払金額', 320, 760), item('お預かり金額', 410, 760), item('残高', 495, 760)],
      [item('2026/11/02', 48, 700), item('家賃 11月分', 124, 700), item('88,000', 330, 700), item('512,000', 500, 700)],
      [item('2026/11/08', 48, 660), item('売上入金 アオゾラ商店', 124, 660), item('165,000', 420, 660), item('664,660', 500, 660)],
    ]), settings);
    expect(result.formatName).toBe('標準');
    expect(result.lines).toHaveLength(2);
    const [rent, sales] = result.lines;
    expect(rent.date).toBe('2026-11-02');
    expect(rent.withdrawal).toBe(88000);
    expect(rent.deposit).toBeNull();
    expect(rent.account).toBe('地代家賃');
    expect(rent.matchedKeyword).toBe('家賃');
    expect(rent.needsCheck).toBe(false);
    expect(sales.deposit).toBe(165000);
    expect(sales.account).toBe('売上高');
    expect(sales.needsCheck).toBe(false);
  });

  it('appends a wrapped description line to the previous transaction', () => {
    const result = parseStatement(page([
      [item('2026/11/02', 48, 700), item('家賃', 124, 700), item('88,000', 330, 700)],
      [item('（11月分・振替）', 124, 686)],
    ]), settings);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].description).toContain('（11月分・振替）');
    expect(result.lines[0].account).toBe('地代家賃');
  });

  it('marks a line with no matching keyword as 要確認 without guessing an account', () => {
    const result = parseStatement(page([
      [item('2026/11/20', 48, 700), item('ナゾノフリコミ', 124, 700), item('30,000', 420, 700)],
    ]), settings);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].account).toBeNull();
    expect(result.lines[0].needsCheck).toBe(true);
    expect(result.lines[0].checkReasons.join(' ')).toContain('勘定科目が決められません');
  });

  it('marks a line whose amount sits outside the amount columns as 要確認', () => {
    const result = parseStatement(page([
      [item('2026/11/22', 48, 700), item('臨時メンテナンス費', 124, 700), item('50,000', 500, 700)],
    ]), settings);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].withdrawal).toBeNull();
    expect(result.lines[0].deposit).toBeNull();
    expect(result.lines[0].needsCheck).toBe(true);
    expect(result.lines[0].checkReasons.join(' ')).toContain('金額が取れません');
    expect(result.lines[0].rawText).toContain('臨時メンテナンス費');
  });

  it('marks a line with an unreadable date as 要確認 but still proposes an account', () => {
    const result = parseStatement(page([
      [item('2026/13/40', 48, 700), item('電話料金', 124, 700), item('6,580', 330, 700)],
    ]), settings);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].date).toBeNull();
    expect(result.lines[0].needsCheck).toBe(true);
    expect(result.lines[0].checkReasons.join(' ')).toContain('日付が読めません');
    expect(result.lines[0].account).toBe('通信費');
  });

  it('marks a line with amounts on both sides as 要確認', () => {
    const result = parseStatement(page([
      [item('2026/11/25', 48, 700), item('相殺処理', 124, 700), item('10,000', 330, 700), item('10,000', 420, 700)],
    ]), settings);
    expect(result.lines[0].needsCheck).toBe(true);
    expect(result.lines[0].checkReasons.join(' ')).toContain('出金と入金の両方に金額があります');
  });

  it('skips headers and footers that carry no date or amount', () => {
    const result = parseStatement(page([
      [item('サンプル銀行 お取引明細書', 48, 780)],
      [item('2026/11/02', 48, 700), item('家賃', 124, 700), item('88,000', 330, 700)],
      [item('本明細は見本です', 48, 100)],
    ]), settings);
    expect(result.lines).toHaveLength(1);
  });
});

describe('bundled sample PDF', () => {
  it('extracts text from the sample statement and parses it end to end', async () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const pdfPath = join(here, '../../../samples/sample-statement.pdf');
    const extracted = await extractPdfText(new Uint8Array(readFileSync(pdfPath)));
    expect(extracted.totalChars).toBeGreaterThan(100);
    const fullSettings: Settings = JSON.parse(
      readFileSync(join(here, '../../seed.json'), 'utf-8'),
    ).settings as Settings;
    const result = parseStatement(extracted.pages, fullSettings);
    const clean = result.lines.filter((line) => !line.needsCheck);
    const flagged = result.lines.filter((line) => line.needsCheck);
    expect(clean.length).toBeGreaterThanOrEqual(6);
    expect(flagged.length).toBeGreaterThanOrEqual(3);
    const rent = result.lines.find((line) => line.description.includes('家賃'));
    expect(rent?.withdrawal).toBe(88000);
    expect(rent?.account).toBe('地代家賃');
  });
});
