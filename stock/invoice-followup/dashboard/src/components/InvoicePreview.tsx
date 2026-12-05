import type { FC } from 'react';
import type { EnrichedInvoice } from '../lib/api.js';
import { yen } from '../lib/api.js';

export interface InvoicePreviewProps { invoice: EnrichedInvoice; }

// Invoice-format (適格請求書) preview: issuer, registration number, per-rate totals.
export const InvoicePreview: FC<InvoicePreviewProps> = ({ invoice }) => (
  <section className="rounded-lg border bg-white p-4 shadow-sm">
    <h3 className="mb-2 text-lg font-bold">請求書プレビュー（適格請求書形式）</h3>
    <p>宛先: {invoice.clientName}</p>
    <p>発行者: {invoice.issuerName}</p>
    <p>登録番号: {invoice.issuerRegistrationNumber ?? '未設定'}</p>
    <p>発行日: {invoice.issueDate} / 支払期限: {invoice.dueDate ?? '未設定'}</p>
    <table className="mt-2 w-full text-sm">
      <thead><tr className="border-b text-left"><th>品目</th><th>数量</th><th>単価</th><th>税率</th></tr></thead>
      <tbody>{invoice.lines.map((l, i) => (
        <tr key={i} className="border-b"><td>{l.description}</td><td>{l.quantity}</td><td>{yen(l.unitPrice)}</td><td>{l.taxRate}%</td></tr>
      ))}</tbody>
    </table>
    <div className="mt-2 text-sm">
      {invoice.money.byRate.map((g) => (
        <p key={g.taxRate}>{g.taxRate}%対象: 小計 {yen(g.subtotal)} / 消費税 {yen(g.tax)}</p>
      ))}
      <p>税抜合計 {yen(invoice.money.subtotal)} / 消費税合計 {yen(invoice.money.taxTotal)}</p>
      <p className="text-base font-bold">請求金額（税込） {yen(invoice.money.total)}</p>
      <p className="text-xs text-gray-500">金額の端数は切り捨てで計算しています。</p>
      <p>振込先: {invoice.bankAccount ?? '未設定'}</p>
    </div>
  </section>
);
