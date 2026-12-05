import type { BusinessProfile, Gap, Quote } from '@quote-maker/shared';

// gaps: detect what is missing before a quote can be handed over as a proper
// 見積書. Issuer-side gaps come from the business profile (the single
// customization point); quote-side gaps come from the quote itself.
export function detectGaps(quote: Quote, profile: BusinessProfile | null): Gap[] {
  const gaps: Gap[] = [];
  if (!profile?.businessName) gaps.push({ code: 'NO_ISSUER_NAME', message: '発行者の名前（事業者プロフィール）が未設定です' });
  if (!profile?.registrationNumber) gaps.push({ code: 'NO_REGISTRATION_NUMBER', message: '適格請求書の登録番号が未設定です（事業者プロフィール）' });
  if (!profile?.bankAccount) gaps.push({ code: 'NO_BANK_ACCOUNT', message: '振込先が未設定です（事業者プロフィール）' });
  if (!quote.validUntil) gaps.push({ code: 'NO_VALID_UNTIL', message: '有効期限が未設定です' });
  if (!quote.lines || quote.lines.length === 0) gaps.push({ code: 'NO_LINES', message: '明細がありません' });
  if (!quote.clientContact) gaps.push({ code: 'NO_CLIENT_CONTACT', message: '取引先の連絡先がありません' });
  return gaps;
}
