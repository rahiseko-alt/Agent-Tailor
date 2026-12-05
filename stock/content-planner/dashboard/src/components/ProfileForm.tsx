import { useEffect, useState } from "react";
import type { Profile, Tone } from "@content-planner/shared";
import { api } from "../lib/api";

// 顧客に合わせて変える所は、このプロフィール画面の1か所だけ。
export function ProfileForm({
  profile,
  onSaved,
}: {
  profile: Profile;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<Profile>(profile);
  const [servicesText, setServicesText] = useState("");
  const [hashtagsText, setHashtagsText] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    setForm(profile);
    setServicesText(profile.services.map((s) => `${s.name}｜${s.description}`).join("\n"));
    setHashtagsText(profile.hashtags.join("、"));
  }, [profile]);

  const save = async () => {
    const services = servicesText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [name, ...rest] = l.split("｜");
        return { name: name.trim(), description: rest.join("｜").trim() };
      });
    const hashtags = hashtagsText
      .split(/[、,]/)
      .map((t) => t.trim().replace(/^#/, ""))
      .filter(Boolean);
    await api.saveProfile({ ...form, services, hashtags });
    setMessage("プロフィールを保存しました");
    onSaved();
  };

  const inputCls = "w-full rounded border px-2 py-1";
  return (
    <section className="rounded border bg-white p-4">
      <h2 className="mb-3 font-bold">プロフィール（変える所はここだけ）</h2>
      <div className="grid gap-3 text-sm">
        <label>
          屋号
          <input
            className={inputCls}
            value={form.businessName}
            onChange={(e) => setForm({ ...form, businessName: e.target.value })}
          />
        </label>
        <label>
          名前
          <input
            className={inputCls}
            value={form.ownerName}
            onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
          />
        </label>
        <label>
          サービス内容（1行に1つ。「サービス名｜説明」の形）
          <textarea
            className={inputCls}
            rows={3}
            value={servicesText}
            onChange={(e) => setServicesText(e.target.value)}
          />
        </label>
        <label>
          文体（口調）
          <select
            className={inputCls}
            value={form.tone}
            onChange={(e) => setForm({ ...form, tone: e.target.value as Tone })}
          >
            <option value="polite">丁寧（です・ます）</option>
            <option value="friendly">親しみやすく</option>
            <option value="casual">くだけた調子</option>
          </select>
        </label>
        <label>
          署名（文末に入る一文）
          <input
            className={inputCls}
            value={form.signature}
            onChange={(e) => setForm({ ...form, signature: e.target.value })}
          />
        </label>
        <label>
          ハッシュタグ（SNS用、「、」区切り）
          <input
            className={inputCls}
            value={hashtagsText}
            onChange={(e) => setHashtagsText(e.target.value)}
          />
        </label>
      </div>
      <button
        className="mt-3 rounded bg-blue-600 px-4 py-1 text-white"
        onClick={save}
        type="button"
      >
        保存する
      </button>
      {message && <p className="mt-2 text-sm text-green-700">{message}</p>}
    </section>
  );
}
