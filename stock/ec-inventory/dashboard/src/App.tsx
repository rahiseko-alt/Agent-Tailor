import { useCallback, useEffect, useState } from "react";
import type {
  CsvColumn,
  CsvField,
  MallSetting,
  Product,
  StockHistoryEntry,
  StockWarning,
} from "@ec-inventory/shared";
import { ApiError, api, downloadCsv, saveToken } from "./lib/api.js";

interface PreviewRow {
  productId: string;
  sku: string;
  name: string;
  stock: number;
  price: number | null;
}

const inputCls = "border rounded px-2 py-1 text-sm w-full";
const btnCls = "bg-slate-800 text-white rounded px-3 py-1.5 text-sm hover:bg-slate-700";
const btnSubCls = "border rounded px-3 py-1.5 text-sm hover:bg-slate-100";

export default function App() {
  const [needsToken, setNeedsToken] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [malls, setMalls] = useState<MallSetting[]>([]);
  const [warnings, setWarnings] = useState<StockWarning[]>([]);
  const [history, setHistory] = useState<StockHistoryEntry[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Product | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [adjustId, setAdjustId] = useState<string | null>(null);
  const [previewMallId, setPreviewMallId] = useState<string>("");
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);

  const load = useCallback(async () => {
    try {
      const [p, m, w, h] = await Promise.all([
        api<Product[]>("/api/products"),
        api<MallSetting[]>("/api/malls"),
        api<StockWarning[]>("/api/warnings"),
        api<StockHistoryEntry[]>("/api/history"),
      ]);
      setProducts(p);
      setMalls(m);
      setWarnings(w);
      setHistory(h);
      setNeedsToken(false);
      setError("");
      setPreviewMallId((prev) => prev || (m[0]?.id ?? ""));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setNeedsToken(true);
      } else {
        setError(e instanceof Error ? e.message : "読み込みに失敗しました");
      }
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!previewMallId) return;
    api<{ rows: PreviewRow[] }>(`/api/preview/${previewMallId}`)
      .then((r) => setPreviewRows(r.rows))
      .catch(() => setPreviewRows([]));
  }, [previewMallId, products, malls]);

  if (needsToken) {
    return (
      <div className="mx-auto max-w-md p-8">
        <h1 className="text-xl font-bold mb-4">EC在庫・価格の一元管理</h1>
        <p className="text-sm text-slate-600 mb-4">
          トークンが必要です。サーバー起動時にコンソールへ表示された「ログイン用トークン」を、下に貼ってください。
        </p>
        <div className="flex gap-2">
          <input className={inputCls} value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} placeholder="トークン" />
          <button
            className={btnCls}
            onClick={() => {
              saveToken(tokenInput.trim());
              void load();
            }}
          >
            開く
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl p-6 space-y-8">
      <header>
        <h1 className="text-2xl font-bold">EC在庫・価格の一元管理</h1>
        <p className="text-sm text-slate-600">
          商品台帳で在庫と基本価格を管理し、モールごとの換算で更新用CSVを作ります。各モールへの反映はCSVを取り込んで行います。
        </p>
      </header>

      {error && <div className="bg-red-50 border border-red-300 text-red-800 rounded p-3 text-sm">{error}</div>}

      <section>
        <h2 className="text-lg font-semibold mb-2">要確認（{warnings.length}件）</h2>
        {warnings.length === 0 ? (
          <p className="text-sm text-slate-500">警告はありません。</p>
        ) : (
          <ul className="space-y-1">
            {warnings.map((w, i) => (
              <li key={i} className="bg-amber-50 border border-amber-300 rounded p-2 text-sm">
                <span className="font-mono">{w.sku}</span> {w.name}: {w.message}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-lg font-semibold">商品台帳</h2>
          <button
            className={btnCls}
            onClick={() => {
              setEditing(null);
              setShowForm(true);
            }}
          >
            商品を登録
          </button>
        </div>
        {showForm && (
          <ProductForm
            initial={editing}
            onClose={() => setShowForm(false)}
            onSaved={() => {
              setShowForm(false);
              void load();
            }}
          />
        )}
        <table className="w-full text-sm border">
          <thead className="bg-slate-100">
            <tr>
              <th className="border px-2 py-1 text-left">SKU</th>
              <th className="border px-2 py-1 text-left">商品名</th>
              <th className="border px-2 py-1 text-right">在庫</th>
              <th className="border px-2 py-1 text-right">基本価格</th>
              <th className="border px-2 py-1 text-right">しきい値</th>
              <th className="border px-2 py-1">操作</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td className="border px-2 py-1 font-mono">{p.sku}</td>
                <td className="border px-2 py-1">{p.name}</td>
                <td className="border px-2 py-1 text-right">{p.stock}</td>
                <td className="border px-2 py-1 text-right">{p.basePrice === null ? "未設定" : `${p.basePrice}円`}</td>
                <td className="border px-2 py-1 text-right">{p.lowStockThreshold}</td>
                <td className="border px-2 py-1 whitespace-nowrap">
                  <button className="text-blue-700 underline mr-2" onClick={() => setAdjustId(adjustId === p.id ? null : p.id)}>
                    在庫調整
                  </button>
                  <button
                    className="text-blue-700 underline mr-2"
                    onClick={() => {
                      setEditing(p);
                      setShowForm(true);
                    }}
                  >
                    編集
                  </button>
                  <button
                    className="text-red-700 underline"
                    onClick={async () => {
                      if (!window.confirm(`「${p.name}」を削除しますか？この操作は取り消せません。`)) return;
                      await api(`/api/products/${p.id}`, { method: "DELETE" });
                      void load();
                    }}
                  >
                    削除
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {adjustId && (
          <StockAdjust
            product={products.find((p) => p.id === adjustId) as Product}
            onClose={() => setAdjustId(null)}
            onSaved={() => {
              setAdjustId(null);
              void load();
            }}
          />
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-2">モール設定と更新用CSV</h2>
        <div className="space-y-4">
          {malls.map((mall) => (
            <MallEditor key={mall.id} mall={mall} onSaved={() => void load()} />
          ))}
        </div>
        <button
          className={`${btnSubCls} mt-3`}
          onClick={async () => {
            await api("/api/malls", {
              method: "POST",
              body: JSON.stringify({
                name: "新しいモール",
                priceMarkupRate: 0,
                rounding: "floor1",
                allocationMode: "same",
                allocationRatio: 100,
                columns: [
                  { header: "SKU", field: "sku" },
                  { header: "商品名", field: "name" },
                  { header: "在庫数", field: "stock" },
                  { header: "販売価格", field: "price" },
                ],
              }),
            });
            void load();
          }}
        >
          モール設定を追加
        </button>

        <div className="mt-6 border rounded p-4">
          <div className="flex items-center gap-2 mb-3">
            <label className="text-sm font-medium">換算プレビュー / CSV出力</label>
            <select className="border rounded px-2 py-1 text-sm" value={previewMallId} onChange={(e) => setPreviewMallId(e.target.value)}>
              {malls.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <button className={btnCls} onClick={() => void downloadCsv(previewMallId)}>
              このモールのCSVをダウンロード
            </button>
          </div>
          <table className="w-full text-sm border">
            <thead className="bg-slate-100">
              <tr>
                <th className="border px-2 py-1 text-left">SKU</th>
                <th className="border px-2 py-1 text-left">商品名</th>
                <th className="border px-2 py-1 text-right">モール在庫</th>
                <th className="border px-2 py-1 text-right">モール価格</th>
              </tr>
            </thead>
            <tbody>
              {previewRows.map((r) => (
                <tr key={r.productId}>
                  <td className="border px-2 py-1 font-mono">{r.sku}</td>
                  <td className="border px-2 py-1">{r.name}</td>
                  <td className="border px-2 py-1 text-right">{r.stock}</td>
                  <td className="border px-2 py-1 text-right">{r.price === null ? "未設定（空欄）" : `${r.price}円`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-2">在庫の履歴</h2>
        <table className="w-full text-sm border">
          <thead className="bg-slate-100">
            <tr>
              <th className="border px-2 py-1 text-left">日時</th>
              <th className="border px-2 py-1 text-left">SKU</th>
              <th className="border px-2 py-1 text-left">商品名</th>
              <th className="border px-2 py-1 text-right">増減</th>
              <th className="border px-2 py-1 text-right">前 → 後</th>
              <th className="border px-2 py-1 text-left">理由</th>
            </tr>
          </thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id}>
                <td className="border px-2 py-1">{new Date(h.at).toLocaleString("ja-JP")}</td>
                <td className="border px-2 py-1 font-mono">{h.sku}</td>
                <td className="border px-2 py-1">{h.name}</td>
                <td className="border px-2 py-1 text-right">{h.delta > 0 ? `+${h.delta}` : h.delta}</td>
                <td className="border px-2 py-1 text-right">
                  {h.before} → {h.after}
                </td>
                <td className="border px-2 py-1">{h.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function ProductForm({
  initial,
  onClose,
  onSaved,
}: {
  initial: Product | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [sku, setSku] = useState(initial?.sku ?? "");
  const [stock, setStock] = useState(String(initial?.stock ?? 0));
  const [price, setPrice] = useState(initial?.basePrice === null || initial?.basePrice === undefined ? "" : String(initial.basePrice));
  const [threshold, setThreshold] = useState(String(initial?.lowStockThreshold ?? 5));
  const [error, setError] = useState("");

  async function save() {
    const basePrice = price.trim() === "" ? null : Number(price);
    try {
      if (initial) {
        await api(`/api/products/${initial.id}`, {
          method: "PUT",
          body: JSON.stringify({ name, sku, basePrice, lowStockThreshold: Number(threshold) }),
        });
      } else {
        await api("/api/products", {
          method: "POST",
          body: JSON.stringify({ name, sku, stock: Number(stock), basePrice, lowStockThreshold: Number(threshold) }),
        });
      }
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存に失敗しました");
    }
  }

  return (
    <div className="border rounded p-4 mb-4 bg-slate-50">
      <h3 className="font-semibold mb-3">{initial ? "商品を編集" : "商品を登録"}</h3>
      {error && <p className="text-sm text-red-700 mb-2">{error}</p>}
      <div className="grid grid-cols-2 gap-3 max-w-xl">
        <label className="text-sm">
          商品名
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="text-sm">
          SKU
          <input className={inputCls} value={sku} onChange={(e) => setSku(e.target.value)} />
        </label>
        {!initial && (
          <label className="text-sm">
            初期在庫
            <input className={inputCls} type="number" value={stock} onChange={(e) => setStock(e.target.value)} />
          </label>
        )}
        <label className="text-sm">
          基本価格（円、空欄は未設定）
          <input className={inputCls} type="number" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label className="text-sm">
          在庫のしきい値（これ以下で警告）
          <input className={inputCls} type="number" value={threshold} onChange={(e) => setThreshold(e.target.value)} />
        </label>
      </div>
      <div className="flex gap-2 mt-3">
        <button className={btnCls} onClick={() => void save()}>
          保存
        </button>
        <button className={btnSubCls} onClick={onClose}>
          閉じる
        </button>
      </div>
    </div>
  );
}

function StockAdjust({ product, onClose, onSaved }: { product: Product; onClose: () => void; onSaved: () => void }) {
  const [delta, setDelta] = useState("0");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  async function save() {
    try {
      await api(`/api/products/${product.id}/stock`, {
        method: "POST",
        body: JSON.stringify({ delta: Number(delta), reason }),
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存に失敗しました");
    }
  }

  return (
    <div className="border rounded p-4 mt-4 bg-slate-50">
      <h3 className="font-semibold mb-3">
        在庫調整: {product.name}（現在 {product.stock}）
      </h3>
      {error && <p className="text-sm text-red-700 mb-2">{error}</p>}
      <div className="flex gap-3 items-end max-w-xl">
        <label className="text-sm flex-1">
          増減（例: 入荷 +10 / 販売 -3）
          <input className={inputCls} type="number" value={delta} onChange={(e) => setDelta(e.target.value)} />
        </label>
        <label className="text-sm flex-1">
          理由
          <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="入荷、販売分を反映 など" />
        </label>
        <button className={btnCls} onClick={() => void save()}>
          反映
        </button>
        <button className={btnSubCls} onClick={onClose}>
          閉じる
        </button>
      </div>
    </div>
  );
}

const FIELD_LABELS: Record<CsvField, string> = {
  sku: "SKU",
  name: "商品名",
  stock: "在庫数",
  price: "価格",
};

function MallEditor({ mall, onSaved }: { mall: MallSetting; onSaved: () => void }) {
  const [draft, setDraft] = useState<MallSetting>(mall);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => setDraft(mall), [mall]);

  function set<K extends keyof MallSetting>(key: K, value: MallSetting[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    setSaved(false);
  }

  function setColumn(idx: number, column: CsvColumn) {
    setDraft((d) => ({ ...d, columns: d.columns.map((c, i) => (i === idx ? column : c)) }));
    setSaved(false);
  }

  async function save() {
    try {
      const { id, ...body } = draft;
      await api(`/api/malls/${id}`, { method: "PUT", body: JSON.stringify(body) });
      setSaved(true);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存に失敗しました");
    }
  }

  return (
    <div className="border rounded p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold">{mall.name}</h3>
        <button
          className="text-red-700 underline text-sm"
          onClick={async () => {
            if (!window.confirm(`モール設定「${mall.name}」を削除しますか？この操作は取り消せません。`)) return;
            await api(`/api/malls/${mall.id}`, { method: "DELETE" });
            onSaved();
          }}
        >
          このモール設定を削除
        </button>
      </div>
      {error && <p className="text-sm text-red-700 mb-2">{error}</p>}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 max-w-4xl">
        <label className="text-sm">
          モール名
          <input className={inputCls} value={draft.name} onChange={(e) => set("name", e.target.value)} />
        </label>
        <label className="text-sm">
          価格の上乗せ率（%）
          <input className={inputCls} type="number" value={draft.priceMarkupRate} onChange={(e) => set("priceMarkupRate", Number(e.target.value))} />
        </label>
        <label className="text-sm">
          端数処理
          <select className={inputCls} value={draft.rounding} onChange={(e) => set("rounding", e.target.value as MallSetting["rounding"])}>
            <option value="none">四捨五入</option>
            <option value="floor1">1円単位で切り捨て</option>
            <option value="floor10">10円単位で切り捨て</option>
            <option value="floor100">100円単位で切り捨て</option>
            <option value="ceil10">10円単位で切り上げ</option>
          </select>
        </label>
        <label className="text-sm">
          在庫の配分
          <select className={inputCls} value={draft.allocationMode} onChange={(e) => set("allocationMode", e.target.value as MallSetting["allocationMode"])}>
            <option value="same">全モール同数</option>
            <option value="ratio">割合で配分</option>
          </select>
        </label>
        <label className="text-sm">
          配分率（%）
          <input
            className={inputCls}
            type="number"
            value={draft.allocationRatio}
            disabled={draft.allocationMode !== "ratio"}
            onChange={(e) => set("allocationRatio", Number(e.target.value))}
          />
        </label>
      </div>
      <div className="mt-3">
        <p className="text-sm font-medium mb-1">CSVの列（左から順に出力されます）</p>
        <div className="space-y-1 max-w-2xl">
          {draft.columns.map((col, idx) => (
            <div key={idx} className="flex gap-2 items-center">
              <input className={inputCls} value={col.header} onChange={(e) => setColumn(idx, { ...col, header: e.target.value })} placeholder="列名" />
              <select className="border rounded px-2 py-1 text-sm" value={col.field} onChange={(e) => setColumn(idx, { ...col, field: e.target.value as CsvField })}>
                {(Object.keys(FIELD_LABELS) as CsvField[]).map((f) => (
                  <option key={f} value={f}>
                    {FIELD_LABELS[f]}
                  </option>
                ))}
              </select>
              <button
                className="text-sm text-slate-600 underline"
                onClick={() => setDraft((d) => ({ ...d, columns: d.columns.filter((_, i) => i !== idx) }))}
              >
                消す
              </button>
            </div>
          ))}
        </div>
        <button
          className="text-sm text-blue-700 underline mt-1"
          onClick={() => setDraft((d) => ({ ...d, columns: [...d.columns, { header: "列名", field: "sku" as CsvField }] }))}
        >
          列を足す
        </button>
      </div>
      <div className="flex items-center gap-3 mt-3">
        <button className={btnCls} onClick={() => void save()}>
          このモール設定を保存
        </button>
        {saved && <span className="text-sm text-green-700">保存しました</span>}
      </div>
    </div>
  );
}
