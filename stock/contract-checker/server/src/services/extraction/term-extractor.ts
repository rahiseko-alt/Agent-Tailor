import {
  TERM_KEYS,
  type ExtractedTerm,
  type TermKey,
} from '@contract-checker/shared';

/**
 * 語句の規則だけで条件を抜き出す（AIは使わない）。
 * 文単位に切り、項目ごとの手がかり語と数値のパターンで拾う。
 * 拾えなかった項目は found: false にし、後段の「要確認」に回す。
 * 書かれていても内容が確定していないもの（別途協議・別途定める等）は
 * uncertain: true にし、確定として扱わず「要確認」に回す。
 */

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[。！？])|\r?\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function normalizeDigits(text: string): string {
  return text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

function findSentence(sentences: string[], keywords: string[]): string | null {
  for (const sentence of sentences) {
    if (keywords.some((k) => sentence.includes(k))) return sentence;
  }
  return null;
}

function base(key: TermKey): ExtractedTerm {
  return { key, found: false, value: null, excerpt: null, metric: null, uncertain: false };
}

function splitClauses(sentence: string): string[] {
  return sentence
    .split(/[、，]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

// 内容が確定していないことを示す言い回し
const UNDECIDED_PATTERN =
  /別途協議|別途定める|別途決定|別途相談|協議の上|協議により|後日決定|未定/;

function undecidedPhrase(text: string): string | null {
  const match = text.match(UNDECIDED_PATTERN);
  return match ? match[0] : null;
}

const AMOUNT_KEYWORDS = ['報酬', '委託料', '対価', '制作費', '料金', '金額', '請求額', '作業費', '費用'];
const MONEY_PATTERN = /([0-9][0-9,]*)\s*(万円|円)/;

function toYen(raw: string, unit: string): number {
  const n = Number(raw.replaceAll(',', ''));
  return unit === '万円' ? n * 10000 : n;
}

function extractAmount(sentences: string[]): ExtractedTerm {
  const term = base('amount');
  // 金額は、報酬・委託料などの語と同じ節（、で区切った範囲）にあるものだけを報酬額とする。
  // 交通費など別の費目の金額は拾わない。文章全体の最初の金額への fallback はしない。
  for (const sentence of sentences) {
    for (const clause of splitClauses(sentence)) {
      if (!AMOUNT_KEYWORDS.some((k) => clause.includes(k))) continue;
      const match = normalizeDigits(clause).match(MONEY_PATTERN);
      if (match) {
        const yen = toYen(match[1], match[2]);
        const taxNote = clause.includes('税込') ? '（税込）' : clause.includes('税別') ? '（税別）' : '';
        term.found = true;
        term.value = `${yen.toLocaleString('ja-JP')}円${taxNote}`;
        term.excerpt = sentence;
        term.metric = yen;
        return term;
      }
    }
  }
  // 金額が決まっておらず「別途協議」などと書かれている場合は、未確定として出す
  for (const sentence of sentences) {
    const phrase = undecidedPhrase(sentence);
    if (
      phrase &&
      ['報酬', '委託料', '対価', '金額', '料金'].some((k) => sentence.includes(k))
    ) {
      term.found = true;
      term.uncertain = true;
      term.value = `未確定（${phrase}）`;
      term.excerpt = sentence;
      term.metric = null;
      return term;
    }
  }
  return term;
}

const PAYMENT_KEYWORDS = ['支払', '振込', '入金', 'お支払い'];

function extractPaymentDue(sentences: string[]): ExtractedTerm {
  const term = base('paymentDue');
  const sentence = findSentence(sentences, PAYMENT_KEYWORDS);
  if (!sentence) return term;
  term.found = true;
  term.excerpt = sentence;
  term.value = sentence;
  const normalized = normalizeDigits(sentence);
  const daysMatch = normalized.match(/(\d+)\s*日以内/) ?? normalized.match(/後\s*(\d+)\s*日/) ?? normalized.match(/(\d+)\s*日後/);
  if (daysMatch) {
    term.metric = Number(daysMatch[1]);
  } else if (undecidedPhrase(sentence)) {
    // 日数が決まっていない支払条件は確定として扱わない
    term.uncertain = true;
  }
  return term;
}

// 納期の強い手がかり（「納品後◯日に支払う」のような支払条件の文は含めない）
const DELIVERY_STRONG_KEYWORDS = [
  '納期',
  '納品日',
  '納品期限',
  '提出期限',
  '締切',
  '納品する',
  '納品とする',
  '納品をもって',
  '納入期限',
];

function extractDeliveryDue(sentences: string[]): ExtractedTerm {
  const term = base('deliveryDue');
  for (const sentence of sentences) {
    const hasStrong = DELIVERY_STRONG_KEYWORDS.some((k) => sentence.includes(k));
    const hasDeliveryWord = hasStrong || sentence.includes('納品') || sentence.includes('期限まで');
    if (!hasDeliveryWord) continue;
    const isPaymentSentence = PAYMENT_KEYWORDS.some((k) => sentence.includes(k));
    // 支払の文（例: 納品後30日以内に支払う）は、納期の強い手がかりが無ければ納期として拾わない。
    // 期日の分類は近くの動詞（支払う／納品する等）で決める。
    if (isPaymentSentence && !hasStrong) continue;
    term.found = true;
    term.excerpt = sentence;
    term.value = sentence;
    if (term.metric === null && undecidedPhrase(sentence) && !/\d/.test(normalizeDigits(sentence))) {
      term.uncertain = true;
    }
    return term;
  }
  return term;
}

function extractRevisionScope(sentences: string[]): ExtractedTerm {
  const term = base('revisionScope');
  const sentence = findSentence(sentences, ['修正', 'リテイク', '差し戻し', '手直し']);
  if (!sentence) return term;
  term.found = true;
  term.excerpt = sentence;
  term.value = sentence;
  if (sentence.includes('無制限')) {
    // 「無制限ではない」など否定が続く場合は無制限と判定しない
    const negated =
      /無制限(では|じゃ|には)?(ない|ありません|ありませんでした)/.test(sentence) ||
      /無制限[^。]{0,12}(不可|禁止|できません|認めません)/.test(sentence);
    if (negated) {
      term.value = '制限あり（詳細は要確認）';
      term.metric = null;
      term.uncertain = true;
      return term;
    }
    term.metric = 9999; // 無制限は大きな数として扱い、標準との照合で「超えている」と判定する
    return term;
  }
  const countMatch = normalizeDigits(sentence).match(/(\d+)\s*回/);
  if (countMatch) {
    term.metric = Number(countMatch[1]);
    return term;
  }
  if (undecidedPhrase(sentence)) {
    term.uncertain = true;
  }
  return term;
}

function extractRights(sentences: string[]): ExtractedTerm {
  const term = base('rights');
  const sentence = findSentence(sentences, ['著作権', '知的財産', '権利']);
  if (!sentence) return term;
  term.found = true;
  term.excerpt = sentence;
  term.value = sentence;
  if (undecidedPhrase(sentence)) term.uncertain = true;
  return term;
}

function extractNda(sentences: string[]): ExtractedTerm {
  const term = base('nda');
  const sentence = findSentence(sentences, ['秘密保持', '機密', '秘密情報', 'NDA']);
  if (!sentence) return term;
  term.found = true;
  term.excerpt = sentence;
  // 「秘密保持条件は別途定める」のように中身が別途になっている場合は、
  // 単なる「記載あり」と区別して出す
  if (/別途定める|別途協議|別途決定|別紙に定める|別途締結/.test(sentence)) {
    term.value = '記載あり（内容は別途・要確認）';
    term.uncertain = true;
    return term;
  }
  term.value = sentence;
  return term;
}

function extractCancellation(sentences: string[]): ExtractedTerm {
  const term = base('cancellation');
  const sentence = findSentence(sentences, ['解約', '解除', 'キャンセル', '中止']);
  if (!sentence) return term;
  term.found = true;
  term.excerpt = sentence;
  term.value = sentence;
  if (undecidedPhrase(sentence)) term.uncertain = true;
  return term;
}

export function extractTerms(text: string): ExtractedTerm[] {
  const sentences = splitSentences(text ?? '');
  const byKey: Record<TermKey, ExtractedTerm> = {
    amount: extractAmount(sentences),
    paymentDue: extractPaymentDue(sentences),
    deliveryDue: extractDeliveryDue(sentences),
    revisionScope: extractRevisionScope(sentences),
    rights: extractRights(sentences),
    nda: extractNda(sentences),
    cancellation: extractCancellation(sentences),
  };
  return TERM_KEYS.map((key) => byKey[key]);
}
