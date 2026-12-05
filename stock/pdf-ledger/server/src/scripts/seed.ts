import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveStore, type StoreData } from '../lib/store.js';

// Seed resets the whole store to the version-controlled seed: no documents,
// and the default settings (account keyword rules and statement layouts).
const seedPath = join(dirname(fileURLToPath(import.meta.url)), '../../seed.json');
const seed = JSON.parse(readFileSync(seedPath, 'utf-8')) as StoreData;
saveStore(seed);
console.log(`seeded settings with ${seed.settings.accountRules.length} account rules and ${seed.settings.formats.length} formats`);
