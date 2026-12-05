import type { DateOutputFormat, Transform } from '@format-converter/shared';

// Thrown when a value cannot be converted (e.g. text that is not a date).
// The converter turns this into a 要確認 reason instead of guessing.
export class TransformError extends Error {}

const FULLWIDTH_DIGITS = '０１２３４５６７８９';

export function halfWidthDigits(value: string): string {
  return value.replace(/[０-９]/g, (ch) => String(FULLWIDTH_DIGITS.indexOf(ch)));
}

export function toHankaku(value: string): string {
  return value
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/　/g, ' ');
}

export function toZenkaku(value: string): string {
  return value.replace(/[A-Za-z0-9]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0xfee0));
}

interface Ymd { y: number; m: number; d: number }

const ERAS: { name: string; short: string; startYear: number }[] = [
  { name: '令和', short: 'R', startYear: 2019 },
  { name: '平成', short: 'H', startYear: 1989 },
  { name: '昭和', short: 'S', startYear: 1926 },
  { name: '大正', short: 'T', startYear: 1912 },
  { name: '明治', short: 'M', startYear: 1868 },
];

function validYmd(y: number, m: number, d: number): Ymd | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return { y, m, d };
}

// Parse a date written as 和暦（令和7年12月2日 / R7.12.2）, 2026/12/1,
// 2026-12-01, 2026年12月1日 or 20261201. Returns null when it is not a date
// this app understands — the caller reports it as 要確認 rather than guessing.
export function parseDate(value: string): Ymd | null {
  const s = halfWidthDigits(value.trim()).replace(/　/g, ' ');

  const warekiKanji = s.match(/^(明治|大正|昭和|平成|令和)(元|\d{1,2})年(\d{1,2})月(\d{1,2})日$/);
  if (warekiKanji) {
    const era = ERAS.find((e) => e.name === warekiKanji[1]);
    if (!era) return null;
    const eraYear = warekiKanji[2] === '元' ? 1 : Number(warekiKanji[2]);
    return validYmd(era.startYear + eraYear - 1, Number(warekiKanji[3]), Number(warekiKanji[4]));
  }

  const warekiShort = s.match(/^([MTSHR])(\d{1,2})[./-](\d{1,2})[./-](\d{1,2})$/i);
  if (warekiShort) {
    const era = ERAS.find((e) => e.short === warekiShort[1].toUpperCase());
    if (!era) return null;
    return validYmd(era.startYear + Number(warekiShort[2]) - 1, Number(warekiShort[3]), Number(warekiShort[4]));
  }

  const westernKanji = s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/);
  if (westernKanji) return validYmd(Number(westernKanji[1]), Number(westernKanji[2]), Number(westernKanji[3]));

  const separated = s.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (separated) return validYmd(Number(separated[1]), Number(separated[2]), Number(separated[3]));

  const compact = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) return validYmd(Number(compact[1]), Number(compact[2]), Number(compact[3]));

  return null;
}

export function formatDate({ y, m, d }: Ymd, format: DateOutputFormat): string {
  const yyyy = String(y);
  const mm = String(m).padStart(2, '0');
  const dd = String(d).padStart(2, '0');
  switch (format) {
    case 'YYYY/MM/DD': return `${yyyy}/${mm}/${dd}`;
    case 'YYYYMMDD': return `${yyyy}${mm}${dd}`;
    case 'YYYY年M月D日': return `${yyyy}年${m}月${d}日`;
    case 'YYYY-MM-DD':
    default: return `${yyyy}-${mm}-${dd}`;
  }
}

// Normalize an amount: drop thousand separators, currency marks and spaces,
// unify full-width digits, then require a plain number. Anything else is a
// TransformError — amounts are never guessed.
export function normalizeAmount(value: string): string {
  const cleaned = halfWidthDigits(value)
    .replace(/[\s,，、¥￥円]/g, '')
    .replace(/−/g, '-');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    throw new TransformError(`金額として解釈できません: ${value}`);
  }
  const sign = cleaned.startsWith('-') ? '-' : '';
  const body = sign ? cleaned.slice(1) : cleaned;
  const [intPart, ...rest] = body.split('.');
  const intNormalized = intPart.replace(/^0+(?=\d)/, '');
  return sign + intNormalized + (rest.length > 0 ? `.${rest.join('.')}` : '');
}

export function applyTransform(value: string, transform: Transform): string {
  switch (transform.type) {
    case 'trim':
      return value.trim();
    case 'hankaku':
      return toHankaku(value);
    case 'zenkaku':
      return toZenkaku(value);
    case 'amount':
      return normalizeAmount(value);
    case 'date': {
      const parsed = parseDate(value);
      if (!parsed) throw new TransformError(`日付として解釈できません: ${value}`);
      return formatDate(parsed, transform.dateFormat ?? 'YYYY-MM-DD');
    }
    default:
      return value;
  }
}

export function applyTransforms(value: string, transforms: Transform[]): string {
  return transforms.reduce((current, t) => applyTransform(current, t), value);
}
