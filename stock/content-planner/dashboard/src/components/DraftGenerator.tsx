import { useState } from "react";
import type { Channel, Draft, TemplateType } from "@content-planner/shared";
import type { StateData } from "../lib/api";
import { api } from "../lib/api";

const inputCls = "w-full rounded border px-2 py-1";

export function DraftGenerator({ state, reload }: { state: StateData; reload: () => void }) {
  const [templateType, setTemplateType] = useState<TemplateType>("achievement");
  const [sourceId, setSourceId] = useState("");
  const [channel, setChannel] = useState<Channel>("sns");
  const [scheduledDate, setScheduledDate] = useState(state.today);
  const [announce, setAnnounce] = useState({ title: "", date: "", detail: "" });
  const [created, setCreated] = useState<Draft | null>(null);
  const [error, setError] = useState("");

  const sources =
    templateType === "achievement"
      ? state.achievements.map((a) => ({ id: a.id, label: a.title }))
      : templateType === "knowhow"
        ? state.knowhows.map((k) => ({ id: k.id, label: k.topic }))
        : templateType === "voice"
          ? state.voices.map((v) => ({ id: v.id, label: v.customerLabel }))
          : [];

  const generate = async () => {
    setError("");
    try {
      const draft = await api.generateDraft({
        templateType,
        channel,
        scheduledDate,
        sourceId: templateType === "announce" ? undefined : sourceId || undefined,
        announceTitle: templateType === "announce" ? announce.title : undefined,
        announceDate: templateType === "announce" && announce.date ? announce.date : undefined,
        announceDetail: templateType === "announce" ? announce.detail : undefined,
      });
      setCreated(draft);
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "作れませんでした");
    }
  };

  return (
    <section className="rounded border bg-white p-4">
      <h2 className="mb-3 font-bold">下書きを作る（型と材料の組み立て）</h2>
      <p className="mb-3 text-sm text-gray-600">
        投稿はしません。できた下書きはコピーして使ってください。
      </p>
      <div className="grid gap-3 text-sm md:grid-cols-2">
        <label>
          型
          <select
            className={inputCls}
            value={templateType}
            onChange={(e) => {
              setTemplateType(e.target.value as TemplateType);
              setSourceId("");
            }}
          >
            <option value="achievement">実績紹介</option>
            <option value="knowhow">ノウハウ</option>
            <option value="voice">お客様の声</option>
            <option value="announce">告知</option>
          </select>
        </label>
        <label>
          媒体
          <select
            className={inputCls}
            value={channel}
            onChange={(e) => setChannel(e.target.value as Channel)}
          >
            <option value="sns">SNS</option>
            <option value="blog">ブログ</option>
          </select>
        </label>
        {templateType !== "announce" ? (
          <label>
            材料のメモ
            <select
              className={inputCls}
              value={sourceId}
              onChange={(e) => setSourceId(e.target.value)}
            >
              <option value="">選んでください</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label>
              告知のタイトル
              <input
                className={inputCls}
                value={announce.title}
                onChange={(e) => setAnnounce({ ...announce, title: e.target.value })}
              />
            </label>
            <label>
              告知の日程
              <input
                className={inputCls}
                type="date"
                value={announce.date}
                onChange={(e) => setAnnounce({ ...announce, date: e.target.value })}
              />
            </label>
            <label className="md:col-span-2">
              告知の詳細
              <textarea
                className={inputCls}
                rows={2}
                value={announce.detail}
                onChange={(e) => setAnnounce({ ...announce, detail: e.target.value })}
              />
            </label>
          </>
        )}
        <label>
          投稿予定日
          <input
            className={inputCls}
            type="date"
            value={scheduledDate}
            onChange={(e) => setScheduledDate(e.target.value)}
          />
        </label>
      </div>
      <button
        type="button"
        className="mt-3 rounded bg-blue-600 px-4 py-1 text-white"
        onClick={generate}
      >
        下書きを作る
      </button>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      {created && (
        <div className="mt-4 rounded bg-gray-50 p-3">
          <p className="text-sm font-semibold">{created.title}</p>
          <pre className="mt-2 whitespace-pre-wrap text-sm">{created.body}</pre>
          <button
            type="button"
            className="mt-2 rounded border px-3 py-1 text-sm"
            onClick={() => navigator.clipboard?.writeText(created.body)}
          >
            本文をコピー
          </button>
        </div>
      )}
    </section>
  );
}
