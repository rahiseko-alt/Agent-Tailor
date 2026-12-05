import { describe, expect, it } from "vitest";
import {
  daysRemaining,
  detectGaps,
  detectSalesIssues,
  progress,
} from "./logic.js";
import type {
  Certificate,
  ChecklistItem,
  SalesRecord,
  Settings,
} from "./index.js";

const settings: Settings = {
  businessName: "サンプル商店",
  filingType: "blue",
  deadline: "2027-03-15",
  enabledDeductions: ["pension", "life_insurance", "hometown_tax"],
  useAccountant: false,
};

const item = (
  id: string,
  status: ChecklistItem["status"],
): ChecklistItem => ({
  id,
  category: "income",
  name: `書類${id}`,
  status,
  note: "",
});

const cert = (
  id: string,
  kind: Certificate["kind"],
  status: Certificate["status"],
): Certificate => ({
  id,
  kind,
  issuer: `発行元${id}`,
  status,
  amount: 10000,
  note: "",
});

const record = (patch: Partial<SalesRecord>): SalesRecord => ({
  id: "r1",
  client: "サンプル商事",
  month: "2026-04",
  invoiceAmount: 110000,
  paidAmount: 100000,
  withholding: 10000,
  hasPaymentStatement: true,
  ...patch,
});

describe("daysRemaining（残り日数）", () => {
  it("未来の期限は正の数を返す", () => {
    expect(daysRemaining("2027-03-01", "2027-03-15")).toBe(14);
  });
  it("当日は0を返す", () => {
    expect(daysRemaining("2027-03-15", "2027-03-15")).toBe(0);
  });
  it("過ぎていたら負の数を返す", () => {
    expect(daysRemaining("2027-03-20", "2027-03-15")).toBe(-5);
  });
});

describe("progress（進み具合）", () => {
  it("不要の項目は数に入れない", () => {
    const p = progress([
      item("a", "done"),
      item("b", "missing"),
      item("c", "not_needed"),
    ]);
    expect(p).toEqual({ total: 2, done: 1, incomplete: 1 });
  });
});

describe("detectGaps（不足検出）", () => {
  it("不足のままのチェック項目を出す", () => {
    const gaps = detectGaps([item("a", "missing")], [], settings);
    expect(gaps.some((g) => g.kind === "checklist" && g.refId === "a")).toBe(
      true,
    );
  });
  it("再発行が必要な証明書を出す", () => {
    const gaps = detectGaps(
      [],
      [cert("c1", "pension", "reissue_needed")],
      settings,
    );
    expect(gaps.some((g) => g.refId === "c1")).toBe(true);
  });
  it("使う控除なのに証明書が無い種類を出す", () => {
    const gaps = detectGaps(
      [],
      [cert("c1", "pension", "received"), cert("c2", "life_insurance", "received")],
      settings,
    );
    expect(gaps.some((g) => g.refId === "kind:hometown_tax")).toBe(true);
  });
  it("使わない控除の証明書は不足にしない", () => {
    const gaps = detectGaps(
      [],
      [
        cert("c1", "pension", "received"),
        cert("c2", "life_insurance", "received"),
        cert("c3", "hometown_tax", "received"),
        cert("c4", "medical", "reissue_needed"),
      ],
      settings,
    );
    expect(gaps).toEqual([]);
  });
});

describe("detectSalesIssues（集計漏れの判定）", () => {
  it("請求額と入金額＋源泉が合えば問題なし", () => {
    expect(detectSalesIssues([record({})])).toEqual([]);
  });
  it("金額が合わない記録を要確認にする", () => {
    const issues = detectSalesIssues([record({ paidAmount: 90000 })]);
    expect(issues).toHaveLength(1);
    expect(issues[0].issue).toBe("amount_mismatch");
  });
  it("源泉があるのに支払調書が無い記録を要確認にする", () => {
    const issues = detectSalesIssues([
      record({ hasPaymentStatement: false }),
    ]);
    expect(issues).toHaveLength(1);
    expect(issues[0].issue).toBe("no_statement");
  });
  it("源泉が無ければ支払調書が無くても問題にしない", () => {
    const issues = detectSalesIssues([
      record({ withholding: 0, paidAmount: 110000, hasPaymentStatement: false }),
    ]);
    expect(issues).toEqual([]);
  });
});
