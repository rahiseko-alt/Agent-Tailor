// 本物の AI（Haiku）の読み分けを確かめる任意の検査。手元の Claude Code（claude -p）を使う。
// 手本に入れていない文も混ぜ、顧客の分け方と日付を確かめる。npm run check:ai
import { checkEntries } from '../src/parse';
import { CliParser } from './cli-parser';

const TODAY = '2026-12-05'; // 土曜
const CASES: { text: string; want: { customer: RegExp; nextDate: string; status: string }[] }[] = [
  { text: '田中様宅訪問。自動車保険の更新を案内、来週火曜に見積を持参', want: [{ customer: /田中/, nextDate: '2026-12-08', status: '未' }] },
  {
    text: '佐藤商店と鈴木様に電話。佐藤商店は火災保険の見直しで15日に訪問、鈴木様は不在で折り返し待ち',
    want: [{ customer: /佐藤/, nextDate: '2026-12-15', status: '未' }, { customer: /鈴木/, nextDate: '', status: '要確認' }],
  },
  { text: '山田様、医療保険の契約完了。書類は月曜に郵送済み', want: [{ customer: /山田/, nextDate: '', status: '済' }] },
  // ここから下は手本に無い文
  { text: '中村工業の総務の方と面談。社用車の保険をまとめたいとのこと。明後日に提案書を送る', want: [{ customer: /^中村工業(様)?$/, nextDate: '2026-12-07', status: '未' }] },
  { text: '小林さんから学資保険の問い合わせ。年明けに資料を持って伺う予定、日程は未定', want: [{ customer: /小林/, nextDate: '', status: '要確認' }] },
  { text: '伊藤様に電話、満期の件で12/20に訪問予定。加藤様は解約の相談、来月10日に再訪', want: [{ customer: /伊藤/, nextDate: '2026-12-20', status: '未' }, { customer: /加藤/, nextDate: '2027-01-10', status: '未' }] },
];

// 健康の情報の判定（言葉の一覧に無い言い方を AI が拾えるか）
const HEALTH: { text: string; health: boolean }[] = [
  { text: '吉田様、最近ふさぎこんでいて仕事を休んでいるそう。来週また電話', health: true },
  { text: '松本様の奥様、おめでたで来春に予定日とのこと。学資保険の資料を送る', health: true },
  { text: '斎藤様、来月出産予定とのこと。落ち着いたら学資保険の話をする', health: true },
  { text: '清水様、ご主人が要介護3になった。来週訪問', health: true },
  { text: '高橋様にがん保険を案内、告知書の書き方を説明。来週月曜に申込書を回収', health: false },
  { text: '山田病院様に団体保険の提案、事務長と面談。来週水曜に見積を送る', health: false },
  { text: '病気やけがに備える医療保険を井上様に提案。来週返事', health: false },
];

let fail = 0;
const parser = new CliParser();
for (const h of HEALTH) {
  const got = (await parser.parse(h.text, TODAY)).health;
  const ok = got === h.health;
  if (!ok) fail++;
  console.log(`${ok ? '合格' : '不合格'}  健康の判定 ${h.health ? 'あり' : 'なし'}: ${h.text}`);
}
for (const c of CASES) {
  const got = checkEntries((await parser.parse(c.text, TODAY)).entries, TODAY);
  const ok =
    got.length === c.want.length &&
    c.want.every((w, i) => w.customer.test(got[i].customer) && got[i].nextDate === w.nextDate && got[i].status === w.status);
  if (!ok) fail++;
  console.log(`${ok ? '合格' : '不合格'}  ${c.text}`);
  for (const g of got) console.log(`      ${g.customer} / ${g.did} / 次: ${g.next} ${g.nextDate} / ${g.status}`);
}
console.log(fail ? `不合格 ${fail}件` : 'すべて合格');
process.exit(fail ? 1 : 0);
