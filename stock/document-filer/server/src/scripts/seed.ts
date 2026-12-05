import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_RULES } from '../config.js';
import { saveStore, type StoreData } from '../lib/store.js';
import { ensureDataDirs, inboxDir } from '../services/filer.js';

// すべて架空の見本データ。規則は config.ts の見本規則、台帳は空から始める。
// 見本ファイルは製品フォルダの samples/ から受け取りフォルダへ写す。
const data: StoreData = { rules: DEFAULT_RULES, ledger: [] };
saveStore(data);

// 初回起動時に store が無い場合は server/seed.json から作られる。
// seed の内容と store の初期状態を一致させるため、同じ内容を書き出す。
const seedPath = join(dirname(fileURLToPath(import.meta.url)), '../../seed.json');
writeFileSync(seedPath, `${JSON.stringify(data, null, 2)}\n`, 'utf-8');

ensureDataDirs();
const samplesDir = join(dirname(fileURLToPath(import.meta.url)), '../../../samples');
let copied = 0;
if (existsSync(samplesDir)) {
  mkdirSync(inboxDir, { recursive: true });
  for (const entry of readdirSync(samplesDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const dest = join(inboxDir, entry.name);
    // 既にあるファイルは実書類かもしれないので、上書きせずに飛ばす。
    if (existsSync(dest)) continue;
    copyFileSync(join(samplesDir, entry.name), dest);
    copied += 1;
  }
}
console.log(`seeded ${DEFAULT_RULES.length} rules, copied ${copied} sample files to inbox`);
