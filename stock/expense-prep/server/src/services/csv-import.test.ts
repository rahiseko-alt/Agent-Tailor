import { describe, expect, it } from 'vitest';
import { expenseRowKey, parseBankCsv } from './csv-import.js';

describe('parseBankCsv', () => {
  it('支払方法の列が無ければ「未設定」にして警告を出す（一律「現金」にしない）', () => {
    const result = parseBankCsv('2026-12-01,携帯電話の料金,9800,携帯会社', new Set());
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.paymentMethod).toBe('unset');
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('見出し行の「支払方法」列の値を使う', () => {
    const csv = ['日付,摘要,金額,支払先,支払方法', '2026-12-01,携帯電話の料金,9800,携帯会社,普通預金'].join('\n');
    const result = parseBankCsv(csv, new Set());
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.paymentMethod).toBe('bank');
    expect(result.warnings).toHaveLength(0);
  });

  it('既存と同じ行（日付・金額・摘要）は二重登録せず、重複として数える', () => {
    const existing = new Set([expenseRowKey({ amount: 9800, date: '2026-12-01', description: '携帯電話の料金' })]);
    const result = parseBankCsv('2026-12-01,携帯電話の料金,9800,携帯会社', existing);
    expect(result.rows).toHaveLength(0);
    expect(result.duplicateCount).toBe(1);
  });

  it('同じCSVの中の重複行も2件目は数えるだけにする', () => {
    const csv = ['2026-12-01,携帯電話の料金,9800,携帯会社', '2026-12-01,携帯電話の料金,9800,携帯会社'].join('\n');
    const result = parseBankCsv(csv, new Set());
    expect(result.rows).toHaveLength(1);
    expect(result.duplicateCount).toBe(1);
  });
});
