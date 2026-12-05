export interface ReceiptExtraction {
  amount: number | null;
  date: string | null;
  description: string;
  missingFields: string[];
  payee: string;
}

/** 全角数字と全角記号を半角へ寄せる。 */
function normalize(text: string): string {
  return text
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/，/g, ',')
    .replace(/￥/g, '¥');
}

function toDateString(year: string, month: string, day: string): string | null {
  const m = Number(month);
  const d = Number(day);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function extractDate(text: string): string | null {
  const patterns = [
    /(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日/,
    /(\d{4})\/(\d{1,2})\/(\d{1,2})/,
    /(\d{4})-(\d{1,2})-(\d{1,2})/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      const found = toDateString(match[1], match[2], match[3]);
      if (found) return found;
    }
  }
  return null;
}

function parseAmount(raw: string): number | null {
  const value = Number(raw.replace(/,/g, ''));
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
}

function extractAmount(text: string): number | null {
  // 合計・総計・請求金額の近くの数値を最優先する。
  const totalMatch = text.match(/(?:合計|総計|総合計|請求金額|お会計)[^0-9¥]{0,8}¥?\s*([0-9,]+)\s*円?/);
  if (totalMatch) {
    const amount = parseAmount(totalMatch[1]);
    if (amount !== null) return amount;
  }
  // 次点は、消費税の数値を除いた「円」表記の最大値。
  const candidates: number[] = [];
  for (const match of text.matchAll(/¥?\s*([0-9,]+)\s*円/g)) {
    const before = text.slice(Math.max(0, (match.index ?? 0) - 6), match.index ?? 0);
    if (/消費税|税額|内税/.test(before)) continue;
    const amount = parseAmount(match[1]);
    if (amount !== null) candidates.push(amount);
  }
  return candidates.length > 0 ? Math.max(...candidates) : null;
}

function extractPayee(text: string): string {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length >= 2) {
    const first = lines[0];
    if (!/領収書|領収証/.test(first) && !/\d{4}年|\d{4}\//.test(first)) return first.slice(0, 100);
  }
  // 改行が無い塊テキストでは「領収書」より前を店名とみなす。
  const blob = text.replace(/\s+/g, '');
  const idx = blob.search(/領収書|領収証/);
  if (idx > 0 && idx <= 30) {
    const prefix = blob.slice(0, idx);
    if (!/\d/.test(prefix)) return prefix;
  }
  if (lines.length === 1 && !/領収書|領収証/.test(lines[0])) return lines[0].slice(0, 100);
  return '';
}

function buildDescription(text: string, payee: string): string {
  let body = text.replace(/\r?\n/g, ' ');
  if (payee) body = body.split(payee).join(' ');
  body = body
    .replace(/領収書|領収証/g, ' ')
    .replace(/\d{4}年\s*\d{1,2}月\s*\d{1,2}日/g, ' ')
    .replace(/\d{4}[\/-]\d{1,2}[\/-]\d{1,2}/g, ' ')
    .replace(/(?:合計|総計|総合計|請求金額|お会計)[^0-9¥]{0,8}¥?\s*[0-9,]+\s*円?/g, ' ')
    .replace(/消費税[^0-9¥]{0,4}¥?\s*[0-9,]+\s*円?/g, ' ')
    .replace(/¥?\s*[0-9,]+\s*円/g, ' ')
    .replace(/ありがとうございました/g, ' ')
    .replace(/\s+/g, '')
    .trim();
  if (body) return body.slice(0, 200);
  return payee ? `${payee} 領収書` : '領収書（OCR）';
}

/** OCRテキストから日付・金額・支払先・摘要を規則で抽出する。取れない項目は missingFields に入れる。 */
export function extractReceipt(rawText: string): ReceiptExtraction {
  const text = normalize(rawText ?? '');
  const date = extractDate(text);
  const amount = extractAmount(text);
  const payee = extractPayee(text);
  const missingFields: string[] = [];
  if (amount === null) missingFields.push('amount');
  if (date === null) missingFields.push('date');
  if (!payee) missingFields.push('payee');
  return {
    amount,
    date,
    description: buildDescription(text, payee),
    missingFields,
    payee,
  };
}
