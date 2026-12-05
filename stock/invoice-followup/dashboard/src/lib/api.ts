export interface EnrichedInvoice {
  id: string;
  clientName: string;
  clientContact?: string;
  issuerName: string;
  issuerRegistrationNumber?: string;
  bankAccount?: string;
  issueDate: string;
  dueDate?: string;
  sentAt?: string | null;
  lines: { description: string; quantity: number; unitPrice: number; taxRate: 10 | 8 }[];
  payments: { id: string; amount: number; paidAt: string; note?: string }[];
  sendHistory: SendHistoryEntry[];
  money: { byRate: { taxRate: number; subtotal: number; tax: number }[]; subtotal: number; taxTotal: number; total: number };
  analysis: { status: string; overdueDays: number; total: number; paid: number; unpaid: number };
  gaps: { code: string; message: string }[];
}

export interface MonthlySummary { month: string; count: number; issuedTotal: number; paidTotal: number; unpaidTotal: number; taxTotal: number; }
export interface FollowUp { stage: string; format: string; subject?: string; body: string; }
export interface SendHistoryEntry {
  id: string; sentAt: string; stage: string; format: 'email'; to: string; subject: string;
  status?: 'sending' | 'sent';
  messageId?: string; previewUrl?: string;
}
export interface SmtpSettingsStatus {
  configured: boolean; host?: string; port?: number; user?: string;
  fromName?: string; fromAddress?: string; hasPassword: boolean;
}
export interface SmtpSettingsInput {
  host: string; port: number; user: string; password?: string; fromName: string; fromAddress: string;
}

// --- App token handling -------------------------------------------------
// The server is local-only and every API call needs the app token. The
// token is printed at server start; the user pastes it into the token form
// once, it is kept in sessionStorage, and it is sent only as the
// x-app-token header. It is never put in a URL.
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

// CSV export goes through fetch with the token header (not a token URL),
// then saves the returned blob as a file download.
async function downloadCsv(): Promise<void> {
  const token = getToken();
  const res = await fetch('/api/invoices/export/csv', {
    headers: { ...(token ? { 'x-app-token': token } : {}) },
  });
  if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'invoices.csv';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export const api = {
  exportCsv: () => downloadCsv(),
  list: () => request<EnrichedInvoice[]>('/api/invoices'),
  summary: () => request<MonthlySummary>('/api/invoices/summary/monthly'),
  create: (body: unknown) => request<EnrichedInvoice>('/api/invoices', { method: 'POST', body: JSON.stringify(body) }),
  pay: (id: string, amount: number) => request<EnrichedInvoice>(`/api/invoices/${id}/payments`, { method: 'POST', body: JSON.stringify({ amount }) }),
  send: (id: string) => request<EnrichedInvoice>(`/api/invoices/${id}/send`, { method: 'POST' }),
  followUp: (id: string, format: string, stage: string) => request<FollowUp>(`/api/invoices/${id}/follow-up?format=${format}&stage=${stage}`),
  sendFollowUp: (id: string, stage: string) => request<EnrichedInvoice>(`/api/invoices/${id}/follow-up/send`, { method: 'POST', body: JSON.stringify({ format: 'email', stage }) }),
  getSmtp: () => request<SmtpSettingsStatus>('/api/settings/smtp'),
  updateSmtp: (body: SmtpSettingsInput) => request<SmtpSettingsStatus>('/api/settings/smtp', { method: 'PUT', body: JSON.stringify(body) }),
};
export const yen = (n: number): string => `${n.toLocaleString('ja-JP')}円`;
