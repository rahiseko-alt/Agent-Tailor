export interface Recipient {
  id: string;
  name: string;
  destination: string;
  fileName: string;
  fields: Record<string, string>;
  confirmed: boolean;
}

export interface Template {
  subject: string;
  body: string;
}

export interface StoreData {
  recipients: Recipient[];
  files: string[];
  template: Template;
}

export interface SkippedRow { row: number; reason: string }
export interface ImportResult { imported: number; skipped: SkippedRow[] }

export interface PlanRow {
  recipientId: string;
  name: string;
  destination: string;
  fileName: string;
  subject: string;
  body: string;
  issues: string[];
  ready: boolean;
  confirmed: boolean;
}

export interface PlanResult {
  rows: PlanRow[];
  summary: {
    total: number;
    readyCount: number;
    reviewCount: number;
    confirmedCount: number;
    preparationComplete: boolean;
  };
  placeholders: string[];
}

// --- App token handling -------------------------------------------------
// The server is local-only and every API call needs the app token. The token
// is printed on the server console at startup (never inside a URL), typed
// into the token form, kept in sessionStorage, and sent as a header.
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

// The checklist CSV is downloaded with the token in the header (never in
// the URL) and saved through a Blob, like any other API call.
async function downloadChecklistCsv(): Promise<void> {
  const token = getToken();
  const res = await fetch('/api/export/checklist.csv', {
    headers: { ...(token ? { 'x-app-token': token } : {}) },
  });
  if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'bulk-personal-send-checklist.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const api = {
  getData: () => request<StoreData>('/api/data'),
  reset: () => request<StoreData>('/api/data/reset', { method: 'POST', body: JSON.stringify({ confirm: true }) }),
  downloadChecklistCsv,
  importRecipients: (csv: string) => request<ImportResult>('/api/import/recipients', { method: 'POST', body: JSON.stringify({ csv }) }),
  importFiles: (csv: string) => request<ImportResult>('/api/import/files', { method: 'POST', body: JSON.stringify({ csv }) }),
  addRecipient: (input: Omit<Recipient, 'id' | 'confirmed'>) => request<Recipient>('/api/recipients', { method: 'POST', body: JSON.stringify(input) }),
  updateRecipient: (id: string, input: Partial<Omit<Recipient, 'id' | 'confirmed'>>) => request<Recipient>(`/api/recipients/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
  deleteRecipient: (id: string) => request<{ deleted: boolean }>(`/api/recipients/${id}`, { method: 'DELETE' }),
  setFiles: (files: string[]) => request<string[]>('/api/files', { method: 'PUT', body: JSON.stringify({ files }) }),
  setTemplate: (template: Template) => request<Template>('/api/template', { method: 'PUT', body: JSON.stringify(template) }),
  confirm: (id: string, confirmed: boolean) => request<Recipient>(`/api/recipients/${id}/confirm`, { method: 'POST', body: JSON.stringify({ confirmed }) }),
  plan: () => request<PlanResult>('/api/plan'),
};
