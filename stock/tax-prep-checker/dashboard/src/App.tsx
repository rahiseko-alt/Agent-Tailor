import { useCallback, useEffect, useState } from "react";
import {
  categoryLabels,
  deductionKindLabels,
  type Category,
  type Certificate,
  type CertificateStatus,
  type DeductionKind,
  type ItemStatus,
  type SalesRecord,
  type Settings,
  type Store,
  type Summary,
} from "@tax-prep-checker/shared";

const categories: Category[] = [
  "income",
  "expense",
  "deductions",
  "identity",
  "prior",
];

const deductionKinds = Object.keys(deductionKindLabels) as DeductionKind[];


// トークンはURLでは渡さない。起動ログに出るものを入力欄から受け取り、
// 以後は sessionStorage に保持してヘッダーで送る。
export function setAppToken(t: string): void {
  sessionStorage.setItem("appToken", t);
}

function appToken(): string {
  return sessionStorage.getItem("appToken") ?? "";
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "x-app-token": appToken(),
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json();
  if (!res.ok)
    throw new ApiError(res.status, body?.error?.message ?? "エラーが発生しました");
  return body.data as T;
}

const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;

export function App() {
  const [store, setStore] = useState<Store | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [needsToken, setNeedsToken] = useState(false);
  const [tokenInput, setTokenInput] = useState("");

  const reload = useCallback(async () => {
    try {
      const [s, sum] = await Promise.all([
        api<Store>("/api/store"),
        api<Summary>("/api/summary"),
      ]);
      setStore(s);
      setSummary(sum);
      setError("");
      setNeedsToken(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setNeedsToken(true);
      setError(e instanceof Error ? e.message : "読み込みに失敗しました");
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  if (needsToken) {
    return (
      <main className="mx-auto max-w-md p-6">
        <h1 className="text-xl font-bold">トークンが必要です</h1>
        <p className="mt-2 text-sm text-gray-600">
          起動時に表示された「ログイン用トークン」を入力してください。
        </p>
        <div className="mt-4 flex gap-2">
          <input
            className="min-w-0 flex-1 rounded border border-gray-300 px-2 py-1"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="トークン"
          />
          <button
            type="button"
            className="rounded bg-blue-700 px-4 py-2 text-white"
            onClick={() => {
              setAppToken(tokenInput.trim());
              setNeedsToken(false);
              void reload();
            }}
          >
            保存して開く
          </button>
        </div>
      </main>
    );
  }

  if (!store || !summary) {
    return <p className="p-6 text-gray-600">{error || "読み込み中です…"}</p>;
  }

  const { settings } = store;

  const changeItemStatus = async (id: string, status: ItemStatus) => {
    await api(`/api/checklist/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    void reload();
  };

  const changeCertStatus = async (id: string, status: CertificateStatus) => {
    await api(`/api/certificates/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    void reload();
  };

  const deleteCert = async (cert: Certificate) => {
    if (!window.confirm(`証明書「${cert.issuer}」を削除しますか？`)) return;
    await api(`/api/certificates/${cert.id}`, { method: "DELETE" });
    void reload();
  };

  const deleteRecord = async (record: SalesRecord) => {
    if (
      !window.confirm(
        `売上記録「${record.client}（${record.month}）」を削除しますか？`,
      )
    )
      return;
    await api(`/api/sales-records/${record.id}`, { method: "DELETE" });
    void reload();
  };

  const saveSettings = async (patch: Partial<Settings>) => {
    await api("/api/settings", {
      method: "PUT",
      body: JSON.stringify(patch),
    });
    void reload();
  };

  const issueByRecord = new Map<string, string[]>();
  for (const issue of summary.salesIssues) {
    const list = issueByRecord.get(issue.recordId) ?? [];
    list.push(issue.detail);
    issueByRecord.set(issue.recordId, list);
  }

  return (
    <div className="mx-auto max-w-5xl p-6 font-sans text-gray-900">
      <header className="mb-6">
        <h1 className="text-2xl font-bold">確定申告の準備チェック</h1>
        <p className="text-sm text-gray-600">
          {settings.businessName}／
          {settings.filingType === "blue" ? "青色申告" : "白色申告"}／申告期限{" "}
          {summary.deadline}
          {settings.useAccountant ? "／税理士へ渡す" : ""}
        </p>
      </header>

      {error && (
        <p className="mb-4 rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>
      )}

      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded border bg-white p-4">
          <p className="text-sm text-gray-500">申告期限まで</p>
          <p className="text-3xl font-bold">
            {summary.daysRemaining >= 0
              ? `あと ${summary.daysRemaining} 日`
              : `${-summary.daysRemaining} 日 過ぎています`}
          </p>
        </div>
        <div className="rounded border bg-white p-4">
          <p className="text-sm text-gray-500">未完了の項目</p>
          <p className="text-3xl font-bold">{summary.incompleteTotal} 件</p>
        </div>
        <div className="rounded border bg-white p-4">
          <p className="text-sm text-gray-500">チェックリストの進み具合</p>
          <p className="text-3xl font-bold">
            {summary.progress.done} / {summary.progress.total} 件
          </p>
        </div>
      </section>

      {summary.gaps.length > 0 && (
        <section className="mb-6 rounded border border-amber-300 bg-amber-50 p-4">
          <h2 className="mb-2 font-bold text-amber-800">
            不足の警告（{summary.gaps.length}件）
          </h2>
          <ul className="list-disc pl-5 text-sm text-amber-900">
            {summary.gaps.map((g) => (
              <li key={`${g.kind}-${g.refId}`}>
                {g.label}: {g.detail}
              </li>
            ))}
          </ul>
        </section>
      )}

      {summary.salesIssues.length > 0 && (
        <section className="mb-6 rounded border border-red-300 bg-red-50 p-4">
          <h2 className="mb-2 font-bold text-red-800">
            要確認（売上の集計漏れの候補 {summary.salesIssues.length}件）
          </h2>
          <ul className="list-disc pl-5 text-sm text-red-900">
            {summary.salesIssues.map((i) => (
              <li key={`${i.recordId}-${i.issue}`}>
                {i.client}: {i.detail}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mb-8">
        <h2 className="mb-3 text-lg font-bold">書類チェックリスト</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {categories.map((cat) => (
            <div key={cat} className="rounded border bg-white p-4">
              <h3 className="mb-2 font-bold">{categoryLabels[cat]}</h3>
              <ul className="space-y-2">
                {store.checklist
                  .filter((i) => i.category === cat)
                  .map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 text-sm"
                    >
                      <span>
                        {item.name}
                        {item.note && (
                          <span className="block text-xs text-gray-500">
                            {item.note}
                          </span>
                        )}
                      </span>
                      <select
                        aria-label={`${item.name}の状態`}
                        className="rounded border px-2 py-1"
                        value={item.status}
                        onChange={(e) =>
                          void changeItemStatus(
                            item.id,
                            e.target.value as ItemStatus,
                          )
                        }
                      >
                        <option value="done">そろった</option>
                        <option value="missing">不足</option>
                        <option value="not_needed">不要</option>
                      </select>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-lg font-bold">控除証明書</h2>
        <table className="w-full rounded border bg-white text-sm">
          <thead>
            <tr className="border-b bg-gray-50 text-left">
              <th className="p-2">種類</th>
              <th className="p-2">発行元</th>
              <th className="p-2">金額</th>
              <th className="p-2">状態</th>
              <th className="p-2">操作</th>
            </tr>
          </thead>
          <tbody>
            {store.certificates.map((cert) => (
              <tr key={cert.id} className="border-b">
                <td className="p-2">{deductionKindLabels[cert.kind]}</td>
                <td className="p-2">
                  {cert.issuer}
                  {cert.note && (
                    <span className="block text-xs text-gray-500">
                      {cert.note}
                    </span>
                  )}
                </td>
                <td className="p-2">{yen(cert.amount)}</td>
                <td className="p-2">
                  <select
                    aria-label={`${cert.issuer}の状態`}
                    className="rounded border px-2 py-1"
                    value={cert.status}
                    onChange={(e) =>
                      void changeCertStatus(
                        cert.id,
                        e.target.value as CertificateStatus,
                      )
                    }
                  >
                    <option value="received">届いた</option>
                    <option value="reissue_needed">再発行が必要</option>
                    <option value="not_applicable">対象外</option>
                  </select>
                </td>
                <td className="p-2">
                  <button
                    className="rounded border px-2 py-1 text-red-600"
                    onClick={() => void deleteCert(cert)}
                  >
                    削除
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <CertificateForm onDone={reload} />
      </section>

      <section className="mb-8">
        <h2 className="mb-3 text-lg font-bold">売上と源泉徴収の記録</h2>
        <table className="w-full rounded border bg-white text-sm">
          <thead>
            <tr className="border-b bg-gray-50 text-left">
              <th className="p-2">取引先</th>
              <th className="p-2">月</th>
              <th className="p-2">請求額</th>
              <th className="p-2">入金額</th>
              <th className="p-2">源泉徴収額</th>
              <th className="p-2">支払調書</th>
              <th className="p-2">確認</th>
              <th className="p-2">操作</th>
            </tr>
          </thead>
          <tbody>
            {store.salesRecords.map((r) => (
              <tr key={r.id} className="border-b">
                <td className="p-2">{r.client}</td>
                <td className="p-2">{r.month}</td>
                <td className="p-2">{yen(r.invoiceAmount)}</td>
                <td className="p-2">{yen(r.paidAmount)}</td>
                <td className="p-2">{yen(r.withholding)}</td>
                <td className="p-2">{r.hasPaymentStatement ? "あり" : "なし"}</td>
                <td className="p-2">
                  {issueByRecord.has(r.id) ? (
                    <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">
                      要確認
                    </span>
                  ) : (
                    <span className="text-xs text-gray-500">問題なし</span>
                  )}
                </td>
                <td className="p-2">
                  <button
                    className="rounded border px-2 py-1 text-red-600"
                    onClick={() => void deleteRecord(r)}
                  >
                    削除
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <SalesRecordForm onDone={reload} />
      </section>

      <section className="rounded border bg-white p-4">
        <h2 className="mb-3 text-lg font-bold">設定（変える所はここだけ）</h2>
        <div className="grid grid-cols-1 gap-3 text-sm md:grid-cols-2">
          <label className="flex flex-col gap-1">
            事業者名
            <input
              className="rounded border px-2 py-1"
              defaultValue={settings.businessName}
              key={`name-${settings.businessName}`}
              onBlur={(e) => void saveSettings({ businessName: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1">
            申告区分
            <select
              className="rounded border px-2 py-1"
              value={settings.filingType}
              onChange={(e) =>
                void saveSettings({
                  filingType: e.target.value as Settings["filingType"],
                })
              }
            >
              <option value="blue">青色申告</option>
              <option value="white">白色申告</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            申告期限
            <input
              type="date"
              className="rounded border px-2 py-1"
              value={settings.deadline}
              onChange={(e) => void saveSettings({ deadline: e.target.value })}
            />
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={settings.useAccountant}
              onChange={(e) =>
                void saveSettings({ useAccountant: e.target.checked })
              }
            />
            税理士へ渡す
          </label>
        </div>
        <fieldset className="mt-3">
          <legend className="text-sm font-bold">使う控除の種類</legend>
          <div className="mt-1 flex flex-wrap gap-3 text-sm">
            {deductionKinds.map((kind) => (
              <label key={kind} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={settings.enabledDeductions.includes(kind)}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? [...settings.enabledDeductions, kind]
                      : settings.enabledDeductions.filter((k) => k !== kind);
                    void saveSettings({ enabledDeductions: next });
                  }}
                />
                {deductionKindLabels[kind]}
              </label>
            ))}
          </div>
        </fieldset>
      </section>
    </div>
  );
}

function CertificateForm({ onDone }: { onDone: () => Promise<void> }) {
  const [kind, setKind] = useState<DeductionKind>("pension");
  const [issuer, setIssuer] = useState("");
  const [amount, setAmount] = useState("");
  const [status, setStatus] = useState<CertificateStatus>("received");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await api("/api/certificates", {
      method: "POST",
      body: JSON.stringify({
        kind,
        issuer,
        amount: Number(amount) || 0,
        status,
        note: "",
      }),
    });
    setIssuer("");
    setAmount("");
    await onDone();
  };

  return (
    <form
      onSubmit={submit}
      className="mt-3 flex flex-wrap items-end gap-2 rounded border bg-white p-3 text-sm"
    >
      <label className="flex flex-col gap-1">
        種類
        <select
          className="rounded border px-2 py-1"
          value={kind}
          onChange={(e) => setKind(e.target.value as DeductionKind)}
        >
          {deductionKinds.map((k) => (
            <option key={k} value={k}>
              {deductionKindLabels[k]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        発行元
        <input
          required
          className="rounded border px-2 py-1"
          value={issuer}
          onChange={(e) => setIssuer(e.target.value)}
          placeholder="見本生命保険"
        />
      </label>
      <label className="flex flex-col gap-1">
        金額（円）
        <input
          type="number"
          min="0"
          className="rounded border px-2 py-1"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        状態
        <select
          className="rounded border px-2 py-1"
          value={status}
          onChange={(e) => setStatus(e.target.value as CertificateStatus)}
        >
          <option value="received">届いた</option>
          <option value="reissue_needed">再発行が必要</option>
          <option value="not_applicable">対象外</option>
        </select>
      </label>
      <button className="rounded bg-blue-600 px-3 py-1.5 text-white" type="submit">
        証明書を追加
      </button>
    </form>
  );
}

function SalesRecordForm({ onDone }: { onDone: () => Promise<void> }) {
  const [client, setClient] = useState("");
  const [month, setMonth] = useState("");
  const [invoiceAmount, setInvoiceAmount] = useState("");
  const [paidAmount, setPaidAmount] = useState("");
  const [withholding, setWithholding] = useState("");
  const [hasPaymentStatement, setHasPaymentStatement] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await api("/api/sales-records", {
      method: "POST",
      body: JSON.stringify({
        client,
        month,
        invoiceAmount: Number(invoiceAmount) || 0,
        paidAmount: Number(paidAmount) || 0,
        withholding: Number(withholding) || 0,
        hasPaymentStatement,
      }),
    });
    setClient("");
    await onDone();
  };

  return (
    <form
      onSubmit={submit}
      className="mt-3 flex flex-wrap items-end gap-2 rounded border bg-white p-3 text-sm"
    >
      <label className="flex flex-col gap-1">
        取引先
        <input
          required
          className="rounded border px-2 py-1"
          value={client}
          onChange={(e) => setClient(e.target.value)}
          placeholder="サンプル商事"
        />
      </label>
      <label className="flex flex-col gap-1">
        月
        <input
          required
          type="month"
          className="rounded border px-2 py-1"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        請求額（円）
        <input
          type="number"
          min="0"
          className="rounded border px-2 py-1"
          value={invoiceAmount}
          onChange={(e) => setInvoiceAmount(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        入金額（円）
        <input
          type="number"
          min="0"
          className="rounded border px-2 py-1"
          value={paidAmount}
          onChange={(e) => setPaidAmount(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1">
        源泉徴収額（円）
        <input
          type="number"
          min="0"
          className="rounded border px-2 py-1"
          value={withholding}
          onChange={(e) => setWithholding(e.target.value)}
        />
      </label>
      <label className="flex items-center gap-1">
        <input
          type="checkbox"
          checked={hasPaymentStatement}
          onChange={(e) => setHasPaymentStatement(e.target.checked)}
        />
        支払調書あり
      </label>
      <button className="rounded bg-blue-600 px-3 py-1.5 text-white" type="submit">
        売上記録を追加
      </button>
    </form>
  );
}
