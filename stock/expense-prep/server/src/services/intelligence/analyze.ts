export interface AccountRule {
  category: string;
  keywords: string[];
  rule: string;
}

/** 摘要・支払先のキーワード規則表。最初に当たった規則を1件だけ返す。 */
export const ACCOUNT_RULES: AccountRule[] = [
  { category: '旅費交通費', keywords: ['新幹線', '電車', 'JR', 'バス', 'タクシー', '交通', '飛行機', '航空', 'ガソリン', '高速道路', '切符', '運賃', '出張', 'ホテル', '宿泊', 'Suica', 'PASMO'], rule: '旅費交通費: 交通・出張・宿泊の語句' },
  { category: '通信費', keywords: ['携帯', 'スマホ', 'スマートフォン', 'インターネット', '回線', 'Wi-Fi', '電話', '通信', 'プロバイダ'], rule: '通信費: 携帯・回線・電話の語句' },
  { category: '消耗品費', keywords: ['文具', '文房具', 'コピー用紙', 'インク', 'プリンター', '消耗品', '筆記具', 'ノート', 'ファイル', '封筒'], rule: '消耗品費: 文具・事務用品の語句' },
  { category: '会議費', keywords: ['会議', '打ち合わせ', '会食', '懇親会', 'カフェ'], rule: '会議費: 会議・打ち合わせ・会食の語句' },
  { category: '広告宣伝費', keywords: ['広告', '宣伝', 'チラシ', 'ポスター', 'SNS広告', 'Google広告'], rule: '広告宣伝費: 広告・宣伝の語句' },
  { category: '外注工賃', keywords: ['外注', '委託', '業務委託', 'デザイン料', '制作料', '謝礼', '報酬', 'ライター', '翻訳'], rule: '外注工賃: 外注・委託・報酬の語句' },
  { category: '水道光熱費', keywords: ['電気', 'ガス', '水道', '光熱', '電力'], rule: '水道光熱費: 電気・ガス・水道の語句' },
  { category: '地代家賃', keywords: ['家賃', '地代', '賃料', '月極駐車場', 'オフィス賃料'], rule: '地代家賃: 家賃・地代・賃料の語句' },
  { category: '租税公課', keywords: ['税金', '固定資産税', '印紙', '登録免許', '自動車税'], rule: '租税公課: 税金・印紙の語句' },
  { category: '雑費', keywords: ['雑費', '手数料', '振込手数料'], rule: '雑費: 手数料・雑費の語句' },
];

export interface AccountSuggestion {
  category: string;
  matchedRule: string | null;
}

export function suggestAccount(description: string, payee: string): AccountSuggestion {
  const text = `${description} ${payee}`;
  for (const entry of ACCOUNT_RULES) {
    if (entry.keywords.some((keyword) => text.includes(keyword))) {
      return { category: entry.category, matchedRule: entry.rule };
    }
  }
  return { category: '未分類', matchedRule: null };
}

/** analyze: 摘要・支払先から勘定科目を提案する。失敗しても未分類を返す。 */
export function analyzeExpense(input: { description: string; payee: string }): AccountSuggestion {
  try {
    return suggestAccount(input.description ?? '', input.payee ?? '');
  } catch {
    return { category: '未分類', matchedRule: null };
  }
}
