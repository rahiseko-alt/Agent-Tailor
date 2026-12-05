import type {
AchievementNote,
Channel,
KnowhowNote,
Profile,
Tone,
VoiceNote,
} from "@content-planner/shared";

// 型（テンプレート）と登録内容を組み立てて下書きを作る。AI生成は使わない。
// 文体（口調）はプロフィールの tone で切り替える。

interface Endings {
serviceOffer: (serviceName: string) => string;
cta: string;
thanks: string;
announceLead: string;
}

const endings: Record<Tone, Endings> = {
polite: {
serviceOffer: (s) => `${s}のご相談も承っています。`,
cta: "詳しくはお気軽にお問い合わせください。",
thanks: "ありがとうございます。これからも丁寧な仕事を続けてまいります。",
announceLead: "お知らせです。",
},
friendly: {
serviceOffer: (s) => `${s}のご相談も、どうぞお気軽に。`,
cta: "気になる方はお気軽にメッセージくださいね。",
thanks: "うれしいお言葉をありがとうございます。これからもよろしくお願いします。",
announceLead: "お知らせです。",
},
casual: {
serviceOffer: (s) => `${s}の相談も受けている。`,
cta: "気軽に聞いてほしい。",
thanks: "ありがとうございます。これからも丁寧にやっていきます。",
announceLead: "お知らせ。",
},
};

export interface BuiltDraft {
title: string;
body: string;
}

function withSignature(profile: Profile, lines: string[]): string {
const body = lines.filter((l) => l!== "").join("\n");
return profile.signature? `${body}\n${profile.signature}`: body;
}

export function buildAchievementDraft(profile: Profile, note: AchievementNote): BuiltDraft {
const e = endings[profile.tone];
const lines = [
`${note.title}`,
note.detail,
note.serviceName? e.serviceOffer(note.serviceName): "",
e.cta,
];
return { title: `実績紹介｜${note.title}`, body: withSignature(profile, lines)};
}

export function buildKnowhowDraft(profile: Profile, note: KnowhowNote): BuiltDraft {
const e = endings[profile.tone];
const lines = [`${note.topic}`, note.points, e.cta];
return { title: `ノウハウ｜${note.topic}`, body: withSignature(profile, lines)};
}

export function buildVoiceDraft(profile: Profile, note: VoiceNote): BuiltDraft {
const e = endings[profile.tone];
const lines = [
"",
`「${note.comment}」`,
note.serviceName
? `― ${note.customerLabel}（${note.serviceName}をご利用）`
: `― ${note.customerLabel}`,
e.thanks,
];
return { title: `お客様の声｜${note.customerLabel}`, body: withSignature(profile, lines)};
}

export interface AnnounceInput {
title: string;
date?: string;
detail?: string;
}

export function buildAnnounceDraft(profile: Profile, input: AnnounceInput): BuiltDraft {
const e = endings[profile.tone];
const lines = [
`${input.title}`,
e.announceLead,
input.date? `日程: ${input.date}`: "",
input.detail?? "",
e.cta,
];
return { title: `お知らせ｜${input.title}`, body: withSignature(profile, lines)};
}

// 媒体に合わせて整形する。SNSはハッシュタグを付け、ブログは見出しを先頭に置く。
export function formatForChannel(profile: Profile, draft: BuiltDraft, channel: Channel): BuiltDraft {
if (channel === "blog") {
return { title: draft.title, body: `# ${draft.title}\n\n${draft.body}`};
}
const tags = profile.hashtags
.map((t) => (t.startsWith("#")? t: `#${t}`))
.join(" ");
return { title: draft.title, body: tags? `${draft.body}\n${tags}`: draft.body};
}
