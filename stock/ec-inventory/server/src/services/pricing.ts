import type { MallSetting } from "@ec-inventory/shared";

// 基本価格にモールの上乗せ率を掛け、端数処理を適用したモール価格を返す。
// 基本価格が未設定（null）の商品は null のまま返す（CSVでは空欄、画面では要確認）。
export function mallPrice(basePrice: number | null, mall: MallSetting): number | null {
  if (basePrice === null) return null;
  const raw = basePrice * (1 + mall.priceMarkupRate / 100);
  switch (mall.rounding) {
    case "floor1":
      return Math.floor(raw);
    case "floor10":
      return Math.floor(raw / 10) * 10;
    case "floor100":
      return Math.floor(raw / 100) * 100;
    case "ceil10":
      return Math.ceil(raw / 10) * 10;
    case "none":
    default:
      return Math.round(raw);
  }
}
