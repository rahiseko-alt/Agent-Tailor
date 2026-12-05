export type TermKey = 'amount' | 'paymentDue' | 'deliveryDue' | 'revisionScope' | 'rights' | 'nda' | 'cancellation';

export const TERM_LABELS: Record<TermKey, string> = {
  amount: '報酬額',
  paymentDue: '支払期日',
  deliveryDue: '納期',
  revisionScope: '修正の範囲',
  rights: '権利（著作権など）',
  nda: '秘密保持',
  cancellation: '解約条件',
};

export interface ExtractedTerm {
  key: TermKey;
  found: boolean;
  value: string | null;
  excerpt: string | null;
  metric: number | null;
  uncertain?: boolean;
}

export interface Mismatch {
  key: TermKey;
  contractValue: string;
  standardValue: string;
  note: string;
}

export interface CheckRecord {
  id: string;
  title: string;
  clientName: string;
  sourceText: string;
  terms: ExtractedTerm[];
  missingKeys: TermKey[];
  mismatches: Mismatch[];
  questions: { email: { subject: string; body: string }; short: string };
  status: 'checking' | 'decided';
  decisionNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface StandardTerms {
  businessName: string;
  paymentDueDays: number;
  maxRevisions: number;
  allowRightsTransfer: boolean;
  ndaRequired: boolean;
  cancellationRequiresProgressPayment: boolean;
}

// トークンはURLでは渡さない。起動ログに出るものを入力欄から受け取り、
// 以後は sessionStorage に保持してヘッダーで送る。
export function setAppToken(t: string): void {
  sessionStorage.setItem('appToken', t);
}

function appToken(): string {
  return sessionStorage.getItem('appToken') ?? '';
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', 'x-app-token': appToken(), ...(init?.headers ?? {}) },
  });
  const json = (await res.json()) as { data: T; error?: { message: string } };
  if (!res.ok) throw new ApiError(res.status, json.error?.message ?? `HTTP ${res.status}`);
  return json.data;
}

export const api = {
  list: () => request<CheckRecord[]>('/api/checks'),
  analyze: (body: { title: string; clientName: string; sourceText: string }) =>
    request<CheckRecord>('/api/checks/analyze', { method: 'POST', body: JSON.stringify(body) }),
  decide: (id: string, note: string) =>
    request<CheckRecord>(`/api/checks/${id}/decide`, { method: 'POST', body: JSON.stringify({ note }) }),
  recheck: (id: string) => request<CheckRecord>(`/api/checks/${id}/recheck`, { method: 'POST' }),
  remove: (id: string) => request<{ deleted: boolean }>(`/api/checks/${id}`, { method: 'DELETE' }),
  getStandards: () => request<StandardTerms>('/api/standards'),
  updateStandards: (body: StandardTerms) =>
    request<StandardTerms>('/api/standards', { method: 'PUT', body: JSON.stringify(body) }),
};

export const SAMPLE_FULL = '発注書：ホームページ制作一式。報酬額は330,000円（税込）とします。支払いは検収完了後30日以内に指定口座へ振り込むこと。納期は2027年1月31日までとし、成果物は検収合格をもって納品とする。修正は2回まで無償とし、それ以降は別途協議する。本業務で生じた著作権は制作者に帰属し、第三者へ譲渡しない。業務上知り得た情報は秘密保持の対象とし、第三者に開示しない。着手後に発注者の都合で解約する場合は、進捗分の報酬を支払う。';

export const SAMPLE_SHORT = '制作の件、報酬は20万円でお願いします。納品は来月末まで。支払いは検収後60日以内でお願いします。よろしくお願いいたします。';
