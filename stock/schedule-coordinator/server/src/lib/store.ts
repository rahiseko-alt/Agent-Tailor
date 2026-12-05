import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BookingSchema,
  DefaultSettings,
  SettingsSchema,
  SlotSchema,
} from '@schedule-tailor/shared';
import type { Booking, Settings, Slot } from '@schedule-tailor/shared';

// 実行時データの置き場所。テストでは APP_DATA_DIR で差し替えられる。
const dataDir = process.env.APP_DATA_DIR
  ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
const storePath = path.join(dataDir, 'store.json');
const backupPath = path.join(dataDir, 'store.json.bak');
// 初期データ（seed）は Git管理対象の別ファイルに分離する。実行時データはここから作る。
const seedPath = path.join(path.dirname(dataDir), 'src', 'seed.json');

export interface StoreData {
  bookings: Booking[];
  settings: Settings;
  slots: Slot[];
}

export function emptyStore(): StoreData {
  return {
    bookings: [],
    settings: { ...DefaultSettings, updatedAt: new Date().toISOString() },
    slots: [],
  };
}

function parseStore(raw: string): StoreData {
  const parsed = JSON.parse(raw) as { bookings?: unknown; settings?: unknown; slots?: unknown };
  if (typeof parsed !== 'object' || parsed === null) throw new Error('store data is not an object');
  const slots = Array.isArray(parsed.slots)
    ? parsed.slots.flatMap((item) => {
        const checked = SlotSchema.safeParse(item);
        return checked.success ? [checked.data] : [];
      })
    : [];
  const bookings = Array.isArray(parsed.bookings)
    ? parsed.bookings.flatMap((item) => {
        const checked = BookingSchema.safeParse(item);
        return checked.success ? [checked.data] : [];
      })
    : [];
  const settingsChecked = SettingsSchema.safeParse(parsed.settings);
  const settings = settingsChecked.success
    ? settingsChecked.data
    : { ...DefaultSettings, updatedAt: new Date().toISOString() };
  return { bookings, settings, slots };
}

export async function loadStore(): Promise<StoreData> {
  let raw: string;
  try {
    raw = await fs.readFile(storePath, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      // 初回起動: seed から実行時データを作る。seed が無い場合は空で始める。
      try {
        const seed = parseStore(await fs.readFile(seedPath, 'utf-8'));
        await saveStore(seed);
        return seed;
      } catch {
        const empty = emptyStore();
        await saveStore(empty);
        return empty;
      }
    }
    throw err;
  }
  try {
    return parseStore(raw);
  } catch {
    // 壊れたデータを空として扱うと、次の保存で既存データが消える。
    // 別ファイルへ退避してからエラーを投げ、利用者に気づかせる。
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const corruptPath = path.join(dataDir, `store.corrupt-${stamp}.json`);
    await fs.rename(storePath, corruptPath).catch(() => undefined);
    throw new Error(`データファイルが壊れていたため ${path.basename(corruptPath)} へ退避しました`);
  }
}

export async function saveStore(data: StoreData): Promise<void> {
  await fs.mkdir(dataDir, { recursive: true });
  // 直前の内容をバックアップに残してから、一時ファイル経由で原子的に差し替える。
  await fs.copyFile(storePath, backupPath).catch(() => undefined);
  const tmpPath = path.join(dataDir, `store.json.tmp-${process.pid}`);
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  await fs.rename(tmpPath, storePath);
}

export function sortSlots(slots: Slot[]): Slot[] {
  return [...slots].sort((a, b) =>
    a.date === b.date ? (a.startTime < b.startTime ? -1 : 1) : a.date < b.date ? -1 : 1,
  );
}

export function sortBookings(bookings: Booking[]): Booking[] {
  return [...bookings].sort((a, b) =>
    a.date === b.date ? (a.startTime < b.startTime ? -1 : 1) : a.date < b.date ? -1 : 1,
  );
}

export function getDataDir(): string {
  return dataDir;
}
