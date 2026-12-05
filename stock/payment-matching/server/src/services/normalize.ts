// 名前の表記ゆれを吸収する正規化。
// 銀行の入金名義と売掛の取引先名は、書き方が違っても同じ相手を指すことが多い。
// ここでは「比べられる形」にそろえることだけを行い、意味の推測はしない。
// 規則の一覧は shared の NORMALIZATION_RULES と対応している（画面表示用）。
// 取り除く法人格のリストは config.ts（変える所1か所）に置く。
import { LEGAL_FORMS } from '../config.js';

export function normalizeName(input: string): string {
  // 全角・半角をそろえる（半角カタカナ→全角カタカナ、全角英数字→半角など）。
  let s = input.normalize('NFKC');
  // ひらがなをカタカナにする。
  s = s.replace(/[ぁ-ゖ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
  // 括弧つき法人格の略記を取り除く。（株）（カ）など。NFKC 後は半角括弧になる。
  s = s.replace(/[(](株|有|同|資|名|社|カ|ユ|ド)[)]/g, '');
  // 文頭の「カ）」「ユ）」のような略記を取り除く。
  s = s.replace(/^[カユド][)]/, '');
  // 法人格を取り除く。
  for (const form of LEGAL_FORMS) s = s.split(form).join('');
  // 空白を取り除く。
  s = s.replace(/\s/g, '');
  // 長音のゆれを吸収する。
  s = s.replace(/ー/g, '');
  // 記号を取り除く。
  s = s.replace(/[・.,、。，()「」『』［］[\]{}<>!?:;\/\\\-‐―~'"’]/g, '');
  return s;
}
