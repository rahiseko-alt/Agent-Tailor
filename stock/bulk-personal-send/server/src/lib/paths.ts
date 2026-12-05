import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Runtime data lives in server/data. Tests point BULK_PERSONAL_SEND_DATA_DIR
// at a temporary directory so they never touch the real store or token file.
export const dataDir = process.env.BULK_PERSONAL_SEND_DATA_DIR
  ?? join(dirname(fileURLToPath(import.meta.url)), '../../data');
