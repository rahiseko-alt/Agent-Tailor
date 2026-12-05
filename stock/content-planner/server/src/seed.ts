import type { Store } from "@content-planner/shared";

// 初期データ（seed）。見本データの一式は scripts/seed.ts が作る。
// store.json が無い初回起動時は、この空の初期データから実行時データを作る。
export const seedStore: Store = {
  profile: {
    businessName: "",
    ownerName: "",
    services: [],
    tone: "polite",
    signature: "",
    hashtags: [],
  },
  achievements: [],
  knowhows: [],
  voices: [],
  drafts: [],
};
