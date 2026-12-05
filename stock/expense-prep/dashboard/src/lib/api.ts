export interface ExpenseDto {
  amount: number | null;
  category: string;
  date: string | null;
  description: string;
  hasReceipt: boolean;
  id: string;
  matchedRule: string | null;
  ocrMissingFields?: string[];
  ocrText?: string | null;
  payee: string;
  paymentMethod: 'bank' | 'cash' | 'owner' | 'unset';
  receiptImage?: string | null;
}

export interface PhotoUploadDto {
  expense: ExpenseDto;
  extraction: { amount: number | null; date: string | null; description: string; missingFields: string[]; payee: string };
  gaps: GapDto[];
}

export interface GapDto {
  expenseId: string;
  message: string;
  type: string;
}

export interface MonthlySummaryDto {
  byCategory: { category: string; total: number }[];
  byPaymentMethod: { paymentMethod: string; total: number }[];
  count: number;
  month: string;
  noReceiptCount: number;
  topCategories: { category: string; total: number }[];
  total: number;
  unclassifiedCount: number;
}

export interface JournalViewDto {
  creditAccount: string;
  creditAmount: number;
  date: string;
  debitAccount: string;
  debitAmount: number;
  description: string;
  expenseId: string;
  hasReceipt: boolean;
  payee: string;
}

export interface CsvImportResultDto {
  duplicateCount: number;
  imported: ExpenseDto[];
  skipped: { line: number; reason: string }[];
  warnings: string[];
}

const TOKEN_KEY = 'appToken';

/** 保存済みのトークンを返す。トークンはURLでは渡さず、起動ログに出るものを入力欄から入れる。以後のAPI呼び出しはヘッダーで送る。 */
export function loadStoredToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function hasToken(): boolean {
  return Boolean(getToken());
}

export function setToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export class AuthRequiredError extends Error {
  constructor() {
    super('認証が必要です');
    this.name = 'AuthRequiredError';
  }
}

function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { 'x-app-token': token } : {};
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...authHeaders(), ...(options?.headers ?? {}) },
  });
  const body = await res.json() as { data?: T; error?: { message: string } };
  if (res.status === 401) throw new AuthRequiredError();
  if (!res.ok || body.error) throw new Error(body.error?.message ?? '通信に失敗しました');
  return body.data as T;
}

export const api = {
  createExpense: (input: unknown) => request<ExpenseDto>('/api/expenses', { body: JSON.stringify(input), method: 'POST' }),
  deleteExpense: (id: string) => request<{ deleted: boolean }>(`/api/expenses/${id}`, { method: 'DELETE' }),
  getExpenses: () => request<ExpenseDto[]>('/api/expenses'),
  getGaps: () => request<GapDto[]>('/api/expenses/gaps'),
  getJournal: (month?: string) => request<JournalViewDto[]>(`/api/expenses/journal${month ? `?month=${month}` : ''}`),
  getSummary: (month: string) => request<MonthlySummaryDto>(`/api/expenses/summary/monthly?month=${month}`),
  importCsv: (csvText: string) => request<CsvImportResultDto>('/api/expenses/import-csv', { body: JSON.stringify({ csvText }), method: 'POST' }),
  uploadPhoto: async (file: File): Promise<PhotoUploadDto> => {
    const form = new FormData();
    form.append('photo', file);
    const res = await fetch('/api/expenses/from-photo', { body: form, headers: authHeaders(), method: 'POST' });
    const body = await res.json() as { data?: PhotoUploadDto; error?: { message: string } };
    if (res.status === 401) throw new AuthRequiredError();
    if (!res.ok || body.error) throw new Error(body.error?.message ?? '写真の読み取りに失敗しました');
    return body.data as PhotoUploadDto;
  },
};

/** CSVなどのファイルを、トークンをヘッダーに付けて取得してダウンロードする。 */
export async function downloadFile(path: string, filename: string): Promise<void> {
  const res = await fetch(path, { headers: authHeaders() });
  if (res.status === 401) throw new AuthRequiredError();
  if (!res.ok) throw new Error('ダウンロードに失敗しました');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
