export interface ExpenseDto {
  amount: number;
  category: string;
  date: string;
  description: string;
  hasReceipt: boolean;
  id: string;
  matchedRule: string | null;
  ocrMissingFields?: string[];
  ocrText?: string | null;
  payee: string;
  paymentMethod: 'bank' | 'cash' | 'owner';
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

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options });
  const body = await res.json() as { data?: T; error?: { message: string } };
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
  importCsv: (csvText: string) => request<{ imported: ExpenseDto[]; skipped: { line: number; reason: string }[] }>('/api/expenses/import-csv', { body: JSON.stringify({ csvText }), method: 'POST' }),
  uploadPhoto: async (file: File): Promise<PhotoUploadDto> => {
    const form = new FormData();
    form.append('photo', file);
    const res = await fetch('/api/expenses/from-photo', { body: form, method: 'POST' });
    const body = await res.json() as { data?: PhotoUploadDto; error?: { message: string } };
    if (!res.ok || body.error) throw new Error(body.error?.message ?? '写真の読み取りに失敗しました');
    return body.data as PhotoUploadDto;
  },
};
