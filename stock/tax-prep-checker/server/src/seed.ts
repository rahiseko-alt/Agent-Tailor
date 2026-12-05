import type { Store } from "@tax-prep-checker/shared";

// 初期データ（seed）。すべて架空の見本データで、本物の顧客名・個人名・金額は使わない。
// 実行時データは server/data/store.json（Git管理外）に保存され、
// store.json が無い初回起動時はこの seed から作られる。
export const seedStore: Store = {
  settings: {
    businessName: "サンプル商店",
    filingType: "blue",
    deadline: "2027-03-15",
    enabledDeductions: [
      "pension",
      "health_insurance",
      "life_insurance",
      "hometown_tax",
    ],
    useAccountant: false,
  },
  checklist: [
    { id: "inc-1", category: "income", name: "請求書の控え（1年分）", status: "done", note: "" },
    { id: "inc-2", category: "income", name: "入金記録（通帳・売上明細）", status: "done", note: "" },
    { id: "inc-3", category: "income", name: "売上台帳", status: "missing", note: "12月分が未入力" },
    { id: "exp-1", category: "expense", name: "領収書・レシート", status: "done", note: "" },
    { id: "exp-2", category: "expense", name: "クレジットカード明細", status: "done", note: "" },
    { id: "exp-3", category: "expense", name: "家事按分のメモ", status: "missing", note: "按分の割合を決める" },
    { id: "ded-1", category: "deductions", name: "控除証明書の一式（下の表）", status: "missing", note: "" },
    { id: "ded-2", category: "deductions", name: "医療費の領収書まとめ", status: "not_needed", note: "" },
    { id: "idn-1", category: "identity", name: "マイナンバーカード", status: "done", note: "" },
    { id: "idn-2", category: "identity", name: "本人確認書類のコピー", status: "done", note: "" },
    { id: "pri-1", category: "prior", name: "前年の申告書の控え", status: "done", note: "" },
    { id: "pri-2", category: "prior", name: "開業届の控え", status: "done", note: "" },
    { id: "pri-3", category: "prior", name: "青色申告承認申請書の控え", status: "missing", note: "税務署の受付印つき" },
  ],
  certificates: [
    { id: "cert-1", kind: "pension", issuer: "サンプル年金事務所", status: "received", amount: 198000, note: "" },
    { id: "cert-2", kind: "health_insurance", issuer: "サンプル市役所", status: "received", amount: 240000, note: "" },
    { id: "cert-3", kind: "life_insurance", issuer: "見本生命保険", status: "reissue_needed", amount: 96000, note: "郵送で再発行を依頼する" },
    { id: "cert-4", kind: "hometown_tax", issuer: "サンプル町（寄附金受領証明書）", status: "received", amount: 30000, note: "" },
  ],
  salesRecords: [
    { id: "sale-1", client: "サンプル商事", month: "2026-04", invoiceAmount: 110000, paidAmount: 98901, withholding: 11099, hasPaymentStatement: true },
    { id: "sale-2", client: "見本クライアント", month: "2026-05", invoiceAmount: 55000, paidAmount: 50000, withholding: 0, hasPaymentStatement: false },
    { id: "sale-3", client: "サンプル商事", month: "2026-06", invoiceAmount: 110000, paidAmount: 98901, withholding: 11099, hasPaymentStatement: false },
  ],
};
