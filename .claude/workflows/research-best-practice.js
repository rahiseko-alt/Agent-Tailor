export const meta = {
  name: 'research-best-practice',
  description: '問いについて、公式文書や大手企業の一次情報を並行して読み、直リンクと引用つきで比べてまとめる',
}

const question = typeof args === 'string' ? args : JSON.stringify(args)

phase('情報源を選ぶ')
const found = await agent(
  `次の問いに答えるための一次情報（道具の作り手の公式文書、大手企業の技術ブログ、標準化団体のページ）を3〜6件選び、URL を返す。まとめサイトは選ばない。問い: ${question}`,
  {
    label: '情報源を選ぶ',
    schema: { type: 'object', required: ['urls'], properties: { urls: { type: 'array', items: { type: 'string' } } } },
  },
)

phase('読む')
const notes = await pipeline(found.urls, url =>
  agent(
    `researcher の手順に従い、${url} を全文読む。問い「${question}」に関わる記述を原文のまま引用し、URL を添えて返す。読めなかったら読めなかったと書く。`,
    { label: url },
  ),
)

phase('まとめる')
return await agent(
  `次の読み取り結果だけを根拠に、問い「${question}」への答えを日本語でまとめる。結論を先に書き、主張ごとに直リンクを付け、情報源どうしで食い違う点と、根拠が足りない点（【曖昧】）を明記する。\n\n${notes.filter(Boolean).join('\n\n---\n\n')}`,
  { label: 'まとめる' },
)
