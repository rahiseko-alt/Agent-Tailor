export interface QuoteLine {
  description: string;
  quantity: number;
  unitPrice: number;
  taxRate: 10 | 8;
}

export interface EnrichedQuote {
  id: string;
  clientName: string;
  clientContact?: string;
  title: string;
  issueDate: string;
  validUntil?: string;
  sentAt?: string | null;
  status: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'DECLINED';
  lines: QuoteLine[];
  note?: string;
  money: { byRate: { taxRate: number; subtotal: number; tax: number }[]; subtotal: number; taxTotal: number; total: number };
  analysis: { status: string; daysLeft: number | null; total: number };
  gaps: { code: string; message: string }[];
}

export interface MonthlySummary {
  month: string;
  count: number;
  totalAmount: number;
  acceptedCount: number;
  acceptedAmount: number;
  decidedCount: number;
  acceptanceRate: number;
}

export interface BusinessProfile {
  businessName: string;
  registrationNumber?: string;
  bankAccount?: string;
  defaultValidDays: number;
  termsNote?: string;
}

// --- App token handling -------------------------------------------------
// The server is local-only and every API call needs the app token. The token
// is printed at server start; the user pastes it into the form in App, and it
// is kept in sessionStorage and sent as the x-app-token header. Tokens are
// never passed in a URL.
const TOKEN_KEY = 'appToken';

export function getToken(): string {
  try { return sessionStorage.getItem(TOKEN_KEY) ?? ''; } catch { return ''; }
}

export function setToken(token: string): void {
  try { sessionStorage.setItem(TOKEN_KEY, token); } catch { /* ignore */ }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const res = await fetch(path, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'x-app-token': token } : {}),
    },
    ...init,
  });
  const json = (await res.json()) as { data: T; error?: { message: string } };
  if (!res.ok) throw new ApiError(json.error?.message ?? `HTTP ${res.status}`, res.status);
  return json.data;
}

export const api = {
  list: () => request<EnrichedQuote[]>('/api/quotes'),
  summary: () => request<MonthlySummary>('/api/quotes/summary/monthly'),
  create: (body: unknown) => request<EnrichedQuote>('/api/quotes', { method: 'POST', body: JSON.stringify(body) }),
  remove: (id: string) => request<{ id: string; deleted: boolean }>(`/api/quotes/${id}`, { method: 'DELETE' }),
  send: (id: string) => request<EnrichedQuote>(`/api/quotes/${id}/send`, { method: 'POST' }),
  respond: (id: string, decision: 'ACCEPTED' | 'DECLINED') =>
    request<EnrichedQuote>(`/api/quotes/${id}/respond`, { method: 'POST', body: JSON.stringify({ decision }) }),
  getProfile: () => request<BusinessProfile | null>('/api/profile'),
  updateProfile: (body: BusinessProfile) => request<BusinessProfile>('/api/profile', { method: 'PUT', body: JSON.stringify(body) }),
};
// Downloads a file with the token in the header (never in the URL) and saves
// it through a Blob, so no credential ever appears in a link.
export async function downloadFile(path: string, filename: string): Promise<void> {
  const token = getToken();
  const res = await fetch(path, { headers: { ...(token ? { 'x-app-token': token } : {}) } });
  if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const yen = (n: number): string => `${n.toLocaleString('ja-JP')}円`;
