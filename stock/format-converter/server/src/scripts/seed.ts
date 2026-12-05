import { existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir, loadStore, storePath } from '../lib/store.js';

// Reset the live store to the bundled seed (server/seed.json): the previous
// store is kept as a timestamped backup instead of being silently dropped.
if (existsSync(storePath)) {
  const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
  renameSync(storePath, join(dataDir, `store.before-seed-${stamp}.json`));
}
const store = loadStore();
console.log(`seeded ${store.rules.length} rules and ${store.samples.length} samples`);
