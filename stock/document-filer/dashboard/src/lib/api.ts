export interface FilingRule {
  id: string;
  name: string;
  keywords: string[];
  docType: string;
  folderPattern: string;
}

export interface LedgerEntry {
  id: string;
  originalName: string;
  newName: string;
  destination: string;
  executedAt: string;
}

export interface RecoveryNotice {
  fileName: string;
  message: string;
}

export interface StoreData {
  rules: FilingRule[];
  ledger: LedgerEntry[];
  inboxFiles: string[];
  // 起動時の復旧で「要確認」になった分（前回の中断した仕分けの分）。
  recoveryNotices?: RecoveryNotice[];
}

export interface PlanItem {
  fileName: string;
  status: 'ready' | 'review';
  newName?: string;
  destinationFolder?: string;
  reason?: string;
}

export interface ExecuteResultItem {
  fileName: string;
  moved: boolean;
  newName?: string;
  destination?: string;
  reason?: string;
}

export interface ExecuteResult {
  results: ExecuteResultItem[];
  movedCount: number;
  skippedCount: number;
}

// --- アプリトークンの扱い ---------------------------------------------------
// サーバーはローカル専用で、API にはトークンが要る。トークンは起動ログに
// 表示されるものを、画面の入力欄から入れる。入力されたトークンは
// sessionStorage に保持し、以後 x-app-token ヘッダーで送る。
// URLでの受け渡しは、履歴やログに残るため行わない。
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

export interface RuleInput {
  name: string;
  keywords: string[];
  docType: string;
  folderPattern: string;
}

export const api = {
  getData: () => request<StoreData>('/api/data'),
  reset: () => request<StoreData>('/api/data/reset', { method: 'POST' }),
  preview: () => request<PlanItem[]>('/api/preview'),
  execute: (files: string[]) => request<ExecuteResult>('/api/execute', { method: 'POST', body: JSON.stringify({ files }) }),
  addRule: (input: RuleInput) => request<FilingRule>('/api/rules', { method: 'POST', body: JSON.stringify(input) }),
  updateRule: (id: string, input: RuleInput) => request<FilingRule>(`/api/rules/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
  deleteRule: (id: string) => request<{ deleted: boolean }>(`/api/rules/${id}`, { method: 'DELETE' }),
  // CSVのダウンロードもトークンはヘッダーで送る（URLには含めない）。
  // 受け取った内容を Blob にして、一時的なリンクで保存させる。
  downloadLedgerCsv: async (): Promise<void> => {
    const token = getToken();
    const res = await fetch('/api/ledger/csv', {
      headers: { ...(token ? { 'x-app-token': token } : {}) },
    });
    if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'ledger.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  },
};
