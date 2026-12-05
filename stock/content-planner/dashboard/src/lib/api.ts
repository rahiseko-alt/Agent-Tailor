import type {
  AchievementNote,
  Draft,
  Gap,
  KnowhowNote,
  Profile,
  VoiceNote,
} from "@content-planner/shared";

export interface CalendarWeekData {
  start: string;
  end: string;
  idle: boolean;
  days: { date: string; inMonth: boolean; drafts: Draft[] }[];
}

export interface StateData {
  profile: Profile;
  achievements: AchievementNote[];
  knowhows: KnowhowNote[];
  voices: VoiceNote[];
  drafts: Draft[];
  gaps: Gap[];
  calendar: CalendarWeekData[];
  month: string;
  today: string;
}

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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "x-app-token": appToken(),
      ...(init?.headers ?? {}),
    },
  });
  const json = (await res.json()) as { data?: T; error?: { message: string } };
  if (!res.ok) throw new ApiError(res.status, json.error?.message ?? `HTTP ${res.status}`);
  return json.data as T;
}

export const api = {
  getState: () => request<StateData>("/api/state"),
  getCalendar: (month: string) =>
    request<{ month: string; weeks: CalendarWeekData[] }>(`/api/calendar?month=${month}`),
  saveProfile: (profile: Profile) =>
    request<Profile>("/api/profile", { method: "PUT", body: JSON.stringify(profile) }),
  addAchievement: (body: unknown) =>
    request<AchievementNote>("/api/achievements", { method: "POST", body: JSON.stringify(body) }),
  deleteAchievement: (id: string) =>
    request(`/api/achievements/${id}`, { method: "DELETE" }),
  addKnowhow: (body: unknown) =>
    request<KnowhowNote>("/api/knowhows", { method: "POST", body: JSON.stringify(body) }),
  deleteKnowhow: (id: string) => request(`/api/knowhows/${id}`, { method: "DELETE" }),
  addVoice: (body: unknown) =>
    request<VoiceNote>("/api/voices", { method: "POST", body: JSON.stringify(body) }),
  deleteVoice: (id: string) => request(`/api/voices/${id}`, { method: "DELETE" }),
  generateDraft: (body: unknown) =>
    request<Draft>("/api/drafts/generate", { method: "POST", body: JSON.stringify(body) }),
  patchDraft: (id: string, body: unknown) =>
    request<Draft>(`/api/drafts/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteDraft: (id: string) => request(`/api/drafts/${id}`, { method: "DELETE" }),
};
