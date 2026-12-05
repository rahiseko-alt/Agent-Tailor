export interface ParsedLine {
  id: string;
  rawText: string;
  date: string | null;
  description: string;
  withdrawal: number | null;
  deposit: number | null;
  account: string | null;
  matchedKeyword: string | null;
  needsCheck: boolean;
  checkReasons: string[];
}

export interface LedgerDocument {
  id: string;
  fileName: string;
  uploadedAt: string;
  pageCount: number;
  status: 'parsed' | 'no-text';
  formatName: string | null;
  lines: ParsedLine[];
}

export interface DocumentSummary {
  id: string;
  fileName: string;
  uploadedAt: string;
  pageCount: number;
  status: 'parsed' | 'no-text';
  formatName: string | null;
  lineCount: number;
  needsCheckCount: number;
}

export interface AccountRule {
  keyword: string;
  account: string;
  side: 'withdrawal' | 'deposit' | 'both';
}

export interface StatementFormat {
  name: string;
  dateMaxX: number;
  withdrawalMinX: number;
  withdrawalMaxX: number;
  depositMinX: number;
  depositMaxX: number;
  balanceMinX: number;
}

export interface Settings {
  bankAccountName: string;
  accountRules: AccountRule[];
  formats: StatementFormat[];
}

// --- App token handling -------------------------------------------------
// The server is local-only and every API call needs the app token. The user
// types the token printed in the server startup log into the form in App;
// it is kept in sessionStorage and sent as the x-app-token header. Tokens
// are never passed through the URL (URLs leak into history and logs).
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
  list: () => request<DocumentSummary[]>('/api/documents'),
  get: (id: string) => request<LedgerDocument>(`/api/documents/${id}`),
  upload: async (file: File): Promise<LedgerDocument> => {
    const token = getToken();
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/documents', {
      method: 'POST',
      headers: { ...(token ? { 'x-app-token': token } : {}) },
      body: form,
    });
    const json = (await res.json()) as { data: LedgerDocument; error?: { message: string } };
    if (!res.ok) throw new ApiError(json.error?.message ?? `HTTP ${res.status}`, res.status);
    return json.data;
  },
  updateLine: (docId: string, lineId: string, body: unknown) =>
    request<LedgerDocument>(`/api/documents/${docId}/lines/${lineId}`, { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (id: string) => request<{ ok: boolean }>(`/api/documents/${id}`, { method: 'DELETE' }),
  getSettings: () => request<Settings>('/api/settings'),
  updateSettings: (body: Settings) => request<Settings>('/api/settings', { method: 'PUT', body: JSON.stringify(body) }),
  // The CSV download also sends the token in the header, never in the URL:
  // fetch the content and save it through a temporary Blob link.
  downloadJournalCsv: async (id: string): Promise<void> => {
    const token = getToken();
    const res = await fetch(`/api/documents/${id}/journal.csv`, {
      headers: { ...(token ? { 'x-app-token': token } : {}) },
    });
    if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `journal-${id}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  },
};

export const yen = (n: number | null): string => (n === null ? '―' : `${n.toLocaleString('ja-JP')}円`);
