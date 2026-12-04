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
  messageId?: string; previewUrl?: string;
}
export interface SmtpSettingsStatus {
  configured: boolean; host?: string; port?: number; user?: string;
  fromName?: string; fromAddress?: string; hasPassword: boolean;
}
export interface SmtpSettingsInput {
  host: string; port: number; user: string; password?: string; fromName: string; fromAddress: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...init });
  const json = (await res.json()) as { data: T; error?: { message: string } };
  if (!res.ok) throw new Error(json.error?.message ?? `HTTP ${res.status}`);
  return json.data;
}

export const api = {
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
