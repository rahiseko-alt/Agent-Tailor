import { randomUUID} from 'node:crypto';
import { writeFileSync} from 'node:fs';
import { dirname, join} from 'node:path';
import { fileURLToPath} from 'node:url';
import type { Recipient, Template} from '@bulk-personal-send/shared';
import { saveStore, type StoreData} from '../lib/store.js';

// すべて架空の見本データ。正常な宛先のほか、ファイルの重なり・送り先が空・
// ファイル一覧に無いファイル・差し込み項目が空、という「要確認」の例を
// ひととおり含めている。送り先はすべて example.com の架空アドレス。
const recipients: Recipient[] = [
{
id: randomUUID(), name: '青木 さくら', destination: 'aoki@example.com',
fileName: '報酬表_青木さくら.pdf',
fields: { '対象月': '2026年11月分', '金額': '52,000円'}, confirmed: false,
},
{
id: randomUUID(), name: '井上 健太', destination: 'inoue@example.com',
fileName: '報酬表_井上健太.pdf',
fields: { '対象月': '2026年11月分', '金額': '48,500円'}, confirmed: false,
},
{
// 差し込み項目「金額」が空 → 要確認。
id: randomUUID(), name: '高橋 美咲', destination: 'takahashi@example.com',
fileName: '報酬表_高橋美咲.pdf',
fields: { '対象月': '2026年11月分', '金額': ''}, confirmed: false,
},
{
// 送り先が空 → 要確認。
id: randomUUID(), name: '中村 翔', destination: '',
fileName: '報酬表_中村翔.pdf',
fields: { '対象月': '2026年11月分', '金額': '36,000円'}, confirmed: false,
},
{
// ファイル一覧に無いファイルを割り当て → 要確認。
id: randomUUID(), name: '小林 葵', destination: 'kobayashi@example.com',
fileName: '報酬表_小林葵_旧.pdf',
fields: { '対象月': '2026年11月分', '金額': '41,200円'}, confirmed: false,
},
{
// 青木と同じファイルを割り当て → 両方とも要確認（重なり）。
id: randomUUID(), name: '伊藤 蓮', destination: 'ito@example.com',
fileName: '報酬表_青木さくら.pdf',
fields: { '対象月': '2026年11月分', '金額': '39,800円'}, confirmed: false,
},
];

const files: string[] = [
'報酬表_青木さくら.pdf',
'報酬表_井上健太.pdf',
'報酬表_高橋美咲.pdf',
'報酬表_中村翔.pdf',
'報酬表_小林葵.pdf',
'報酬表_伊藤蓮.pdf',
];

const template: Template = {
subject: '{{対象月}}の報酬表をお送りします',
body: [
'{{名前}} 様',
'',
'お世話になっております。サンプル商事の経理担当です。',
'{{対象月}}の報酬表（{{ファイル名}}）をお送りします。',
'金額は {{金額}} です。',
'',
'ご確認のほど、よろしくお願いいたします。',
].join('\n'),
};

const data: StoreData = { recipients, files, template};
saveStore(data);

// 初回起動時に store が無い場合は server/seed.json から作られる。
// seed の内容と store の初期状態を一致させるため、同じ内容を書き出す。
const seedPath = join(dirname(fileURLToPath(import.meta.url)), '../../seed.json');
writeFileSync(seedPath, `${JSON.stringify(data, null, 2)}\n`, 'utf-8');
console.log(`seeded ${recipients.length} recipients, ${files.length} files`);
