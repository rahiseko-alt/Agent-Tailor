import { useState } from "react";
import type { StateData } from "../lib/api";
import { api } from "../lib/api";

const inputCls = "w-full rounded border px-2 py-1";

function DeleteButton({ onDelete, label }: { onDelete: () => void; label: string }) {
  return (
    <button
      type="button"
      className="rounded border border-red-300 px-2 py-0.5 text-xs text-red-700"
      onClick={() => {
        if (window.confirm(`${label}を削除します。よろしいですか？`)) onDelete();
      }}
    >
      削除
    </button>
  );
}

export function NotesManager({ state, reload }: { state: StateData; reload: () => void }) {
  const [ach, setAch] = useState({ title: "", detail: "", serviceName: "", noteDate: state.today });
  const [kno, setKno] = useState({ topic: "", points: "" });
  const [voi, setVoi] = useState({ customerLabel: "", comment: "", serviceName: "" });

  return (
    <section className="rounded border bg-white p-4">
      <h2 className="mb-3 font-bold">材料のメモ（実績・ノウハウ・お客様の声）</h2>

      <div className="grid gap-6 text-sm md:grid-cols-3">
        <div>
          <h3 className="mb-2 font-semibold">実績メモ</h3>
          <div className="grid gap-2">
            <input
              className={inputCls}
              placeholder="題（例: ○○を公開）"
              value={ach.title}
              onChange={(e) => setAch({ ...ach, title: e.target.value })}
            />
            <textarea
              className={inputCls}
              rows={3}
              placeholder="中身"
              value={ach.detail}
              onChange={(e) => setAch({ ...ach, detail: e.target.value })}
            />
            <input
              className={inputCls}
              placeholder="サービス名"
              value={ach.serviceName}
              onChange={(e) => setAch({ ...ach, serviceName: e.target.value })}
            />
            <input
              className={inputCls}
              type="date"
              value={ach.noteDate}
              onChange={(e) => setAch({ ...ach, noteDate: e.target.value })}
            />
            <button
              type="button"
              className="rounded bg-blue-600 px-3 py-1 text-white"
              onClick={async () => {
                await api.addAchievement(ach);
                setAch({ title: "", detail: "", serviceName: "", noteDate: state.today });
                reload();
              }}
            >
              実績メモを追加
            </button>
          </div>
          <ul className="mt-3 space-y-2">
            {state.achievements.map((a) => (
              <li key={a.id} className="rounded bg-gray-50 p-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">{a.title}</span>
                  <DeleteButton
                    label={`実績メモ「${a.title}」`}
                    onDelete={async () => {
                      await api.deleteAchievement(a.id);
                      reload();
                    }}
                  />
                </div>
                <p className="text-gray-600">{a.detail}</p>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="mb-2 font-semibold">ノウハウメモ</h3>
          <div className="grid gap-2">
            <input
              className={inputCls}
              placeholder="トピック"
              value={kno.topic}
              onChange={(e) => setKno({ ...kno, topic: e.target.value })}
            />
            <textarea
              className={inputCls}
              rows={3}
              placeholder="ポイント（そのまま文に入ります）"
              value={kno.points}
              onChange={(e) => setKno({ ...kno, points: e.target.value })}
            />
            <button
              type="button"
              className="rounded bg-blue-600 px-3 py-1 text-white"
              onClick={async () => {
                await api.addKnowhow(kno);
                setKno({ topic: "", points: "" });
                reload();
              }}
            >
              ノウハウメモを追加
            </button>
          </div>
          <ul className="mt-3 space-y-2">
            {state.knowhows.map((k) => (
              <li key={k.id} className="rounded bg-gray-50 p-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">{k.topic}</span>
                  <DeleteButton
                    label={`ノウハウメモ「${k.topic}」`}
                    onDelete={async () => {
                      await api.deleteKnowhow(k.id);
                      reload();
                    }}
                  />
                </div>
                <p className="whitespace-pre-wrap text-gray-600">{k.points}</p>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="mb-2 font-semibold">お客様の声</h3>
          <div className="grid gap-2">
            <input
              className={inputCls}
              placeholder="属性（例: 小売店オーナー）"
              value={voi.customerLabel}
              onChange={(e) => setVoi({ ...voi, customerLabel: e.target.value })}
            />
            <textarea
              className={inputCls}
              rows={3}
              placeholder="コメント"
              value={voi.comment}
              onChange={(e) => setVoi({ ...voi, comment: e.target.value })}
            />
            <input
              className={inputCls}
              placeholder="サービス名"
              value={voi.serviceName}
              onChange={(e) => setVoi({ ...voi, serviceName: e.target.value })}
            />
            <button
              type="button"
              className="rounded bg-blue-600 px-3 py-1 text-white"
              onClick={async () => {
                await api.addVoice(voi);
                setVoi({ customerLabel: "", comment: "", serviceName: "" });
                reload();
              }}
            >
              お客様の声を追加
            </button>
          </div>
          <ul className="mt-3 space-y-2">
            {state.voices.map((v) => (
              <li key={v.id} className="rounded bg-gray-50 p-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">{v.customerLabel}</span>
                  <DeleteButton
                    label={`お客様の声「${v.customerLabel}」`}
                    onDelete={async () => {
                      await api.deleteVoice(v.id);
                      reload();
                    }}
                  />
                </div>
                <p className="text-gray-600">「{v.comment}」</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
