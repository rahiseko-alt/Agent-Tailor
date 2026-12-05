import type { FC } from 'react';
import type { BusinessProfile, EnrichedQuote } from '../lib/api.js';
import { yen } from '../lib/api.js';

export interface QuotePreviewProps {
  quote: EnrichedQuote;
  profile: BusinessProfile | null;
}

// The 見積書 preview: what the customer receives, rendered from the quote and
// the business profile only.
export const QuotePreview: FC<QuotePreviewProps> = ({ quote, profile }) => (
  <section className="rounded-lg border bg-white p-6 shadow-sm">
    <h2 className="mb-4 text-center text-xl font-bold">見積書</h2>
    <div className="mb-4 flex flex-wrap justify-between gap-4">
      <div>
        <p className="text-lg font-semibold">{quote.clientName} 御中</p>
        <p className="mt-1 font-semibold">{quote.title}</p>
        <p className="mt-2 text-2xl font-bold">合計（税込）: {yen(quote.money.total)}</p>
      </div>
      <div className="text-sm">
        <p>発行日: {quote.issueDate}</p>
        <p>有効期限: {quote.validUntil ?? '未設定（要確認）'}</p>
        <p className="mt-2 font-semibold">{profile?.businessName ?? '（事業者名 未設定）'}</p>
        <p>登録番号: {profile?.registrationNumber ?? '未設定（要確認）'}</p>
        <p>振込先: {profile?.bankAccount ?? '未設定（要確認）'}</p>
      </div>
    </div>
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr className="border-b bg-gray-50">
          <th className="p-2 text-left">品目</th>
          <th className="p-2 text-right">数量</th>
          <th className="p-2 text-right">単価</th>
          <th className="p-2 text-right">税率</th>
          <th className="p-2 text-right">金額</th>
        </tr>
      </thead>
      <tbody>
        {quote.lines.map((l, i) => (
          <tr key={i} className="border-b">
            <td className="p-2">{l.description}</td>
            <td className="p-2 text-right">{l.quantity}</td>
            <td className="p-2 text-right">{yen(l.unitPrice)}</td>
            <td className="p-2 text-right">{l.taxRate}%</td>
            <td className="p-2 text-right">{yen(Math.floor(l.quantity * l.unitPrice))}</td>
          </tr>
        ))}
      </tbody>
    </table>
    <div className="mt-4 space-y-1 text-right text-sm">
      {quote.money.byRate.map((g) => (
        <p key={g.taxRate}>{g.taxRate}%対象 小計 {yen(g.subtotal)} / 消費税 {yen(g.tax)}</p>
      ))}
      <p>税抜合計 {yen(quote.money.subtotal)}</p>
      <p>消費税計 {yen(quote.money.taxTotal)}</p>
      <p className="text-base font-bold">税込合計 {yen(quote.money.total)}</p>
    </div>
    {(quote.note || profile?.termsNote) && (
      <div className="mt-4 rounded bg-gray-50 p-3 text-sm">
        {quote.note && <p>備考: {quote.note}</p>}
        {profile?.termsNote && <p>取引条件: {profile.termsNote}</p>}
      </div>
    )}
  </section>
);
