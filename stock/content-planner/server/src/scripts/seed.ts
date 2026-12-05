import type { Store} from "@content-planner/shared";
import { saveStore} from "../lib/store.js";

// 見本データはすべて架空。本物の顧客名・個人名・金額は入れない。
// 日付は実行した日からの相対日付で作り、今月のカレンダーに下書きが並び、
// 下書きの無い週（発信が止まっている週）が警告に出る状態にする。

function key(offsetDays: number): string {
const d = new Date();
d.setUTCDate(d.getUTCDate() + offsetDays);
const y = d.getUTCFullYear();
const m = `${d.getUTCMonth() + 1}`.padStart(2, "0");
const day = `${d.getUTCDate()}`.padStart(2, "0");
return `${y}-${m}-${day}`;
}

function firstOfMonthPlus(days: number): string {
const now = new Date();
const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1 + days));
const y = d.getUTCFullYear();
const m = `${d.getUTCMonth() + 1}`.padStart(2, "0");
const day = `${d.getUTCDate()}`.padStart(2, "0");
return `${y}-${m}-${day}`;
}

const store: Store = {
profile: {
businessName: "サンプルデザイン室",
ownerName: "サンプル店主",
services: [
{ name: "ホームページ制作", description: "小規模事業者向けのホームページを作る"},
{ name: "SNS運用の相談", description: "発信の続け方を一緒に考える"},
],
tone: "polite",
signature: "サンプルデザイン室",
hashtags: ["個人事業主", "ホームページ制作"],
},
achievements: [
{
id: "ach-seed-1",
title: "小売店のホームページを公開",
detail:
"見本の小売店で、商品紹介と営業時間がすぐ分かるホームページを公開しました。問い合わせの入口を1か所にまとめました。",
serviceName: "ホームページ制作",
noteDate: key(-20),
},
{
id: "ach-seed-2",
title: "発信の型を3つに整理",
detail:
"見本の相談者と一緒に、実績紹介・ノウハウ・お知らせの3つの型に分けて、無理なく続く形にしました。",
serviceName: "SNS運用の相談",
noteDate: key(-9),
},
],
knowhows: [
{
id: "kno-seed-1",
topic: "発信が続かないときの考え方",
points:
"1. 毎日ではなく週2回と決める\n2. 型を決めて、書く内容で迷わない\n3. 反応は月1回だけ見返す",
},
],
voices: [
{
id: "voi-seed-1",
customerLabel: "小売店オーナー（見本）",
comment: "何を書けばよいか分かるようになり、発信が苦でなくなりました。",
serviceName: "SNS運用の相談",
},
],
drafts: [
{
id: "drf-seed-1",
templateType: "achievement",
channel: "sns",
title: "実績紹介｜小売店のホームページを公開",
body: "小売店のホームページを公開\n見本の小売店で、商品紹介と営業時間がすぐ分かるホームページを公開しました。問い合わせの入口を1か所にまとめました。\nホームページ制作のご相談も承っています。\n詳しくはお気軽にお問い合わせください。\nサンプルデザイン室\n#個人事業主 #ホームページ制作",
scheduledDate: firstOfMonthPlus(2),
status: "used",
usedAt: new Date().toISOString(),
reaction: { likes: 12, comments: 2, memo: "問い合わせの入口についての質問が来た（見本）"},
createdAt: new Date().toISOString(),
},
{
id: "drf-seed-2",
templateType: "knowhow",
channel: "sns",
title: "ノウハウ｜発信が続かないときの考え方",
body: "発信が続かないときの考え方\n1. 毎日ではなく週2回と決める\n2. 型を決めて、書く内容で迷わない\n3. 反応は月1回だけ見返す\n詳しくはお気軽にお問い合わせください。\nサンプルデザイン室\n#個人事業主 #ホームページ制作",
scheduledDate: firstOfMonthPlus(9),
status: "draft",
usedAt: null,
reaction: null,
createdAt: new Date().toISOString(),
},
],
};

await saveStore(store);
console.log("seed completed");
