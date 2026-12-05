// 見本PDF（架空の銀行明細）の生成スクリプト。
//
// 使い方: リポジトリのルートではなく、この製品フォルダで
//   node samples/make-sample-pdf.mjs
// を実行すると samples/sample-statement.pdf を作り直します。
//
// 日本語フォントが必要です。次の順で探します。
//   1. 環境変数 SAMPLE_FONT_PATH で指定した TTF/OTF ファイル
//   2. samples/fonts/NotoSansJP-Regular.ttf（無ければ自動でダウンロード）
// フォントファイル自体は Git に入れません（samples/fonts/ は .gitignore 対象）。
// 明細の内容はすべて架空です。列の x 座標は seed.json の標準書式
// （dateMaxX 120 / 出金 305-398 / 入金 398-486 / 残高 486-）に合わせてあります。
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

const here = dirname(fileURLToPath(import.meta.url));
const fontsDir = join(here, 'fonts');
const fontPath = process.env.SAMPLE_FONT_PATH ?? join(fontsDir, 'NotoSansJP-Regular.ttf');
const outPath = join(here, 'sample-statement.pdf');

const FONT_URLS = [
  'https://raw.githubusercontent.com/google/fonts/main/ofl/notosansjp/NotoSansJP%5Bwght%5D.ttf',
];

async function ensureFont() {
  if (existsSync(fontPath)) return;
  mkdirSync(fontsDir, { recursive: true });
  for (const url of FONT_URLS) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const buffer = Buffer.from(await res.arrayBuffer());
      const { writeFileSync } = await import('node:fs');
      writeFileSync(fontPath, buffer);
      return;
    } catch { /* try the next source */ }
  }
  throw new Error('日本語フォントを用意できませんでした。SAMPLE_FONT_PATH で TTF/OTF フォントを指定してください。');
}

// [日付, 摘要, 出金, 入金, 残高]。金額が null の列には何も描かない。
// 8行目は金額の印刷位置がずれた行（摘要の範囲に金額がある）で、
// 「金額が取れません」の要確認の見本。9行目は日付が読めない行の見本。
const ROWS = [
  ['2026/11/02', '家賃 11月分', '88,000', null, '512,000'],
  ['2026/11/05', '電気料金', '12,340', null, '499,660'],
  ['2026/11/08', '売上入金 アオゾラ商店', null, '165,000', '664,660'],
  ['2026/11/12', '電話料金', '6,580', null, '658,080'],
  ['2026/11/15', '消耗品購入', '9,800', null, '648,280'],
  ['2026/11/18', '振込手数料', '440', null, '647,840'],
  ['2026/11/20', 'ナゾノフリコミ', null, '30,000', '677,840'],
  ['2026/11/22', '臨時メンテナンス費', null, null, '677,840'],
  ['2026/13/40', '電話料金', '6,580', null, '671,260'],
];

async function main() {
  await ensureFont();
  const doc = new PDFDocument({ size: 'A4', margin: 48 });
  doc.pipe(createWriteStream(outPath));
  doc.registerFont('jp', fontPath);
  doc.font('jp');

  doc.fontSize(14).text('サンプル銀行 お取引明細書（見本）', 48, 48, { lineBreak: false });
  doc.fontSize(10);
  doc.text('口座名義: サンプル商店（架空）', 48, 74, { lineBreak: false });
  doc.text('対象期間: 2026年11月1日 〜 2026年11月30日', 48, 90, { lineBreak: false });

  const headerY = 120;
  doc.text('日付', 48, headerY, { lineBreak: false });
  doc.text('摘要', 124, headerY, { lineBreak: false });
  doc.text('お支払金額', 305, headerY, { width: 93, align: 'right', lineBreak: false });
  doc.text('お預かり金額', 398, headerY, { width: 88, align: 'right', lineBreak: false });
  doc.text('残高', 486, headerY, { width: 61, align: 'right', lineBreak: false });
  doc.moveTo(48, headerY + 16).lineTo(547, headerY + 16).stroke();

  let y = 144;
  for (const [date, description, withdrawal, deposit, balance] of ROWS) {
    doc.text(date, 48, y, { lineBreak: false });
    doc.text(description, 124, y, { lineBreak: false });
    if (withdrawal) doc.text(withdrawal, 305, y, { width: 93, align: 'right', lineBreak: false });
    if (deposit) doc.text(deposit, 398, y, { width: 88, align: 'right', lineBreak: false });
    if (balance) doc.text(balance, 486, y, { width: 61, align: 'right', lineBreak: false });
    y += 20;
  }
  // 印刷位置がずれた金額（摘要の範囲に描く）
  doc.text('50,000', 255, 144 + 20 * 7, { lineBreak: false });

  doc.text('この明細は架空の見本です。実在の銀行・口座・取引とは関係ありません。', 48, y + 16, { lineBreak: false });
  doc.end();
  console.log(`wrote ${outPath}`);
}

await main();
