export interface BankEntry {
  id: string;
  date: string;
  name: string;
  amount: number;
}

export interface Receivable {
  id: string;
  clientName: string;
  amount: number;
  dueDate: string;
  invoiceNumber?: string;
  note?: string;
}

export interface NameMapping {
  id: string;
  bankName: string;
  clientName: string;
}

export interface StoreData {
  bankEntries: BankEntry[];
  receivables: Receivable[];
  mappings: NameMapping[];
}

export interface SkippedRow { row: number; reason: string }
export interface ImportResult { imported: number; skipped: SkippedRow[] }

export interface ReceivableMatch {
  receivableId: string;
  status: 'matched' | 'unpaid' | 'review';
  bankEntryIds: string[];
  reason?: string;
  difference?: number;
  viaMapping?: boolean;
}

export interface BankEntryMatch {
  bankEntryId: string;
  status: 'used' | 'unused' | 'review';
  receivableId?: string;
  reason?: string;
}

export interface MatchRunResult {
  receivables: ReceivableMatch[];
  bankEntries: BankEntryMatch[];
  summary: {
    receivableCount: number;
    matchedCount: number;
    unpaidCount: number;
    reviewCount: number;
    matchedAmount: number;
    unpaidAmount: number;
    reviewAmount: number;
    bankEntryCount: number;
    usedEntryCount: number;
    unusedEntryCount: number;
  };
}

export interface NormalizationRule {
  id: string;
  label: string;
  description: string;
  example: string;
}

// --- App token handling -------------------------------------------------
// The server is local-only and every API call needs the app token. The token
// is printed in the server startup log; the user types it into the token
// form (see App), and it is kept in sessionStorage and sent as the
// x-app-token header. Tokens are never passed in URLs.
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

// CSV downloads also need the token header, so they are fetched as a blob
// and saved through a temporary object URL instead of a plain link.
export async function downloadCsv(path: string, filename: string): Promise<void> {
  const token = getToken();
  const res = await fetch(path, {
    headers: { ...(token ? { 'x-app-token': token } : {}) },
  });
  if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const api = {
  getData: () => request<StoreData>('/api/data'),
  reset: () => request<StoreData>('/api/data/reset', { method: 'POST', body: JSON.stringify({ confirm: true }) }),
  importBank: (csv: string) => request<ImportResult>('/api/import/bank', { method: 'POST', body: JSON.stringify({ csv }) }),
  importReceivables: (csv: string) => request<ImportResult>('/api/import/receivables', { method: 'POST', body: JSON.stringify({ csv }) }),
  run: () => request<MatchRunResult>('/api/matching/run'),
  rules: () => request<NormalizationRule[]>('/api/matching/rules'),
  addMapping: (bankName: string, clientName: string) => request<NameMapping>('/api/mappings', { method: 'POST', body: JSON.stringify({ bankName, clientName }) }),
  deleteMapping: (id: string) => request<{ deleted: boolean }>(`/api/mappings/${id}`, { method: 'DELETE' }),
};

export const yen = (n: number): string => `${n.toLocaleString('ja-JP')}円`;
