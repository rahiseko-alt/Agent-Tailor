import { describe, expect, it } from "vitest";
import type { MallSetting } from "@ec-inventory/shared";
import { mallPrice } from "./pricing.js";

function mall(partial: Partial<MallSetting>): MallSetting {
  return {
    id: "m1",
    name: "テストモール",
    priceMarkupRate: 10,
    rounding: "floor1",
    allocationMode: "same",
    allocationRatio: 100,
    columns: [{ header: "価格", field: "price" }],
    ...partial,
  };
}

describe("mallPrice", () => {
  it("上乗せ率を掛けて1円単位で切り捨てる", () => {
    expect(mallPrice(1250, mall({ rounding: "floor1" }))).toBe(1375);
  });
  it("10円単位で切り捨てる", () => {
    expect(mallPrice(1250, mall({ rounding: "floor10" }))).toBe(1370);
  });
  it("100円単位で切り捨てる", () => {
    expect(mallPrice(1250, mall({ rounding: "floor100" }))).toBe(1300);
  });
  it("10円単位で切り上げる", () => {
    expect(mallPrice(1250, mall({ rounding: "ceil10" }))).toBe(1380);
  });
  it("端数処理なしは四捨五入する", () => {
    expect(mallPrice(1255, mall({ rounding: "none", priceMarkupRate: 0 }))).toBe(1255);
    expect(mallPrice(1000, mall({ rounding: "none", priceMarkupRate: 5 }))).toBe(1050);
  });
  it("基本価格が未設定なら null のまま", () => {
    expect(mallPrice(null, mall({}))).toBeNull();
  });
});
