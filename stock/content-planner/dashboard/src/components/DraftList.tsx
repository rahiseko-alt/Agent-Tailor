import { useState } from "react";
import type { Draft } from "@content-planner/shared";
import { api } from "../lib/api";

const typeLabel: Record<Draft["templateType"], string> = {
  achievement: "実績紹介",
  knowhow: "ノウハウ",
  voice: "お客様の声",
  announce: "告知",
};

function DraftRow({ draft, reload }: { draft: Draft; reload: () => void }) {
  const [likes, setLikes] = useState(`${draft.reaction?.likes ?? 0}`);
  const [comments, setComments] = useState(`${draft.reaction?.comments ?? 0}`);
  const [memo, setMemo] = useState(draft.reaction?.memo ?? "");

  return (
    <li className="rounded border bg-white p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded bg-gray-100 px-2 py-0.5">{typeLabel[draft.templateType]}</span>
        <span className="rounded bg-gray-100 px-2 py-0.5">
          {draft.channel === "sns" ? "SNS" : "ブログ"}
        </span>
        <span>{draft.scheduledDate}</span>
        <span
          className={`rounded px-2 py-0.5 ${draft.status === "used" ? "bg-green-100" : "bg-blue-100"}`}
        >
          {draft.status === "used" ? "使用済み" : "下書き"}
        </span>
        <span className="font-semibold">{draft.title}</span>
      </div>
      <pre className="mt-2 whitespace-pre-wrap rounded bg-gray-50 p-2 text-sm">{draft.body}</pre>
      <div className="mt-2 flex flex-wrap gap-2 text-sm">
        <button
          type="button"
          className="rounded border px-3 py-1"
          onClick={() => navigator.clipboard?.writeText(draft.body)}
        >
          本文をコピー
        </button>
        {draft.status === "draft" ? (
          <button
            type="button"
            className="rounded border border-green-600 px-3 py-1 text-green-700"
            onClick={async () => {
              await api.patchDraft(draft.id, { status: "used" });
              reload();
            }}
          >
            使ったことにする
          </button>
        ) : (
          <button
            type="button"
            className="rounded border px-3 py-1"
            onClick={async () => {
              await api.patchDraft(draft.id, { status: "draft" });
              reload();
            }}
          >
            下書きに戻す
          </button>
        )}
        <button
          type="button"
          className="rounded border border-red-300 px-3 py-1 text-red-700"
          onClick={async () => {
            if (window.confirm(`下書き「${draft.title}」を削除します。よろしいですか？`)) {
              await api.deleteDraft(draft.id);
              reload();
            }
          }}
        >
          削除
        </button>
      </div>
      <div className="mt-3 grid gap-2 text-sm md:grid-cols-4">
        <label>
          いいね数
          <input
            className="w-full rounded border px-2 py-1"
            type="number"
            min={0}
            value={likes}
            onChange={(e) => setLikes(e.target.value)}
          />
        </label>
        <label>
          コメント数
          <input
            className="w-full rounded border px-2 py-1"
            type="number"
            min={0}
            value={comments}
            onChange={(e) => setComments(e.target.value)}
          />
        </label>
        <label className="md:col-span-2">
          反応のメモ
          <input
            className="w-full rounded border px-2 py-1"
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
          />
        </label>
      </div>
      <button
        type="button"
        className="mt-2 rounded border px-3 py-1 text-sm"
        onClick={async () => {
          await api.patchDraft(draft.id, {
            reaction: {
              likes: Number(likes) || 0,
              comments: Number(comments) || 0,
              memo,
            },
          });
          reload();
        }}
      >
        反応を保存
      </button>
    </li>
  );
}

export function DraftList({ drafts, reload }: { drafts: Draft[]; reload: () => void }) {
  const sorted = [...drafts].sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate));
  return (
    <section>
      <h2 className="mb-3 font-bold">下書きの一覧（使った記録と反応）</h2>
      {sorted.length === 0 && <p className="text-sm text-gray-600">下書きはまだありません。</p>}
      <ul className="space-y-3">
        {sorted.map((d) => (
          <DraftRow key={d.id} draft={d} reload={reload} />
        ))}
      </ul>
    </section>
  );
}
