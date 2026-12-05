import { useCallback, useEffect, useState } from "react";
import { api, ApiError, setAppToken, type StateData } from "./lib/api";
import { CalendarView } from "./components/CalendarView";
import { DraftGenerator } from "./components/DraftGenerator";
import { DraftList } from "./components/DraftList";
import { GapPanel } from "./components/GapPanel";
import { NotesManager } from "./components/NotesManager";
import { ProfileForm } from "./components/ProfileForm";

export function App() {
  const [state, setState] = useState<StateData | null>(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [needsToken, setNeedsToken] = useState(false);
  const [tokenInput, setTokenInput] = useState("");

  const reload = useCallback(() => {
    api
      .getState()
      .then((s) => {
        setState(s);
        setReloadKey((k) => k + 1);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) setNeedsToken(true);
        setError(e instanceof Error ? e.message : "読み込めませんでした");
      });
  }, []);

  useEffect(() => {
    reload();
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
              reload();
            }}
          >
            保存して開く
          </button>
        </div>
      </main>
    );
  }
  if (error) return <p className="p-6 text-red-700">{error}</p>;
  if (!state) return <p className="p-6">読み込み中…</p>;

  const usedCount = state.drafts.filter((d) => d.status === "used").length;

  return (
    <main className="mx-auto max-w-6xl space-y-6 bg-gray-50 p-6">
      <header>
        <h1 className="text-2xl font-bold">発信の下書き準備</h1>
        <p className="text-sm text-gray-600">
          登録した材料と型を組み立てて、SNSやブログの下書きを作ります。投稿はしません。下書きは{" "}
          {state.drafts.length} 件（使用済み {usedCount} 件）です。
        </p>
      </header>
      <GapPanel gaps={state.gaps} />
      <ProfileForm profile={state.profile} onSaved={reload} />
      <NotesManager state={state} reload={reload} />
      <DraftGenerator state={state} reload={reload} />
      <CalendarView state={state} reloadKey={reloadKey} />
      <DraftList drafts={state.drafts} reload={reload} />
    </main>
  );
}
