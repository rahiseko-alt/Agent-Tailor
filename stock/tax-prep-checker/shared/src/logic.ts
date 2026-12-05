import type {
  Certificate,
  ChecklistItem,
  SalesRecord,
  Settings,
} from "./index.js";

// analyze: 期限までの残り日数を出す（過ぎていたら負の数）
export function daysRemaining(today: string, deadline: string): number {
  const start = Date.parse(`${today}T00:00:00Z`);
  const end = Date.parse(`${deadline}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

// retrieve: チェックリストの進み具合
export function progress(items: ChecklistItem[]): {
  total: number;
  done: number;
  incomplete: number;
} {
  const targets = items.filter((i) => i.status !== "not_needed");
  const done = targets.filter((i) => i.status === "done").length;
  return { total: targets.length, done, incomplete: targets.length - done };
}

export interface Gap {
  kind: "checklist" | "certificate";
  refId: string;
  label: string;
  detail: string;
}

// gaps: そろっていない所を出す
// - チェックリストで「不足」のままの項目
// - 使う控除のうち、証明書が「再発行が必要」のもの
// - 使う控除なのに証明書が1件も登録されていない種類
export function detectGaps(
  items: ChecklistItem[],
  certificates: Certificate[],
  settings: Settings,
): Gap[] {
  const gaps: Gap[] = [];
  for (const item of items) {
    if (item.status === "missing") {
      gaps.push({
        kind: "checklist",
        refId: item.id,
        label: item.name,
        detail: "書類がそろっていません",
      });
    }
  }
  for (const cert of certificates) {
    if (!settings.enabledDeductions.includes(cert.kind)) continue;
    if (cert.status === "reissue_needed") {
      gaps.push({
        kind: "certificate",
        refId: cert.id,
        label: cert.issuer,
        detail: "証明書の再発行が必要です",
      });
    }
  }
  for (const kind of settings.enabledDeductions) {
    const related = certificates.filter((c) => c.kind === kind);
    if (related.length === 0) {
      gaps.push({
        kind: "certificate",
        refId: `kind:${kind}`,
        label: kind,
        detail: "使う控除なのに証明書が登録されていません",
      });
    }
  }
  return gaps;
}

export interface SalesIssue {
  recordId: string;
  client: string;
  issue: "amount_mismatch" | "no_statement";
  detail: string;
}

// gaps: 売上と源泉徴収の集計漏れの候補を「要確認」として出す
// - 請求額と（入金額＋源泉徴収額）が合わない記録
// - 源泉徴収があるのに支払調書が無い記録
export function detectSalesIssues(records: SalesRecord[]): SalesIssue[] {
  const issues: SalesIssue[] = [];
  for (const r of records) {
    const accounted = r.paidAmount + r.withholding;
    if (accounted !== r.invoiceAmount) {
      issues.push({
        recordId: r.id,
        client: r.client,
        issue: "amount_mismatch",
        detail: `請求額 ${r.invoiceAmount} 円と、入金額＋源泉徴収額 ${accounted} 円が合いません（差額 ${r.invoiceAmount - accounted} 円）。未入金か、記録漏れの可能性があります`,
      });
    }
    if (r.withholding > 0 && !r.hasPaymentStatement) {
      issues.push({
        recordId: r.id,
        client: r.client,
        issue: "no_statement",
        detail: "源泉徴収があるのに支払調書がありません",
      });
    }
  }
  return issues;
}

// synthesize: 画面先頭に出すまとめ
export interface Summary {
  daysRemaining: number;
  deadline: string;
  progress: { total: number; done: number; incomplete: number };
  gaps: Gap[];
  salesIssues: SalesIssue[];
  incompleteTotal: number;
}

export function summarize(
  store: {
    settings: Settings;
    checklist: ChecklistItem[];
    certificates: Certificate[];
    salesRecords: SalesRecord[];
  },
  today: string,
): Summary {
  const p = progress(store.checklist);
  const gaps = detectGaps(store.checklist, store.certificates, store.settings);
  const salesIssues = detectSalesIssues(store.salesRecords);
  return {
    daysRemaining: daysRemaining(today, store.settings.deadline),
    deadline: store.settings.deadline,
    progress: p,
    gaps,
    salesIssues,
    incompleteTotal: p.incomplete + gaps.filter((g) => g.kind === "certificate").length,
  };
}
