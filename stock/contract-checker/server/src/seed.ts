import {
  DEFAULT_STANDARD_TERMS,
  type CheckRecord,
  type StandardTerms,
} from '@contract-checker/shared';

export interface StoreData {
  records: CheckRecord[];
  standards: StandardTerms;
}

// 初期データ（seed）。見本レコードの一式は scripts/seed.ts が作る。
// store.json が無い初回起動時は、この空の初期データから実行時データを作る。
export const seedStore: StoreData = {
  records: [],
  standards: DEFAULT_STANDARD_TERMS,
};
