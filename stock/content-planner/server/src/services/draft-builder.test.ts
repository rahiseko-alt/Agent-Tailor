import { describe, expect, it } from "vitest";
import type { Profile } from "@content-planner/shared";
import {
  buildAchievementDraft,
  buildAnnounceDraft,
  buildKnowhowDraft,
  buildVoiceDraft,
  formatForChannel,
} from "./draft-builder.js";

const profile: Profile = {
  businessName: "サンプルデザイン室",
  ownerName: "サンプル店主",
  services: [{ name: "ホームページ制作", description: "小規模事業者向け" }],
  tone: "polite",
  signature: "サンプルデザイン室",
  hashtags: ["個人事業主"],
};

describe("型からの下書き組み立て", () => {
  it("実績紹介は、メモの題と中身とサービス案内を含む", () => {
    const draft = buildAchievementDraft(profile, {
      id: "a1",
      title: "見本の実績",
      detail: "見本の詳細です。",
      serviceName: "ホームページ制作",
      noteDate: "2026-12-01",
    });
    expect(draft.title).toContain("見本の実績");
    expect(draft.body).toContain("見本の詳細です。");
    expect(draft.body).toContain("ホームページ制作のご相談も承っています。");
    expect(draft.body).toContain("サンプルデザイン室");
  });

  it("ノウハウは、トピックとポイントを含む", () => {
    const draft = buildKnowhowDraft(profile, {
      id: "k1",
      topic: "続けるコツ",
      points: "1. 週2回と決める",
    });
    expect(draft.body).toContain("続けるコツ");
    expect(draft.body).toContain("週2回と決める");
  });

  it("お客様の声は、コメントと属性を含む", () => {
    const draft = buildVoiceDraft(profile, {
      id: "v1",
      customerLabel: "小売店オーナー（見本）",
      comment: "助かりました。",
      serviceName: "ホームページ制作",
    });
    expect(draft.body).toContain("「助かりました。」");
    expect(draft.body).toContain("小売店オーナー（見本）");
  });

  it("告知は、タイトルと日程と詳細を含む", () => {
    const draft = buildAnnounceDraft(profile, {
      title: "見本の相談会",
      date: "2026-12-20",
      detail: "オンラインで開きます。",
    });
    expect(draft.body).toContain("見本の相談会");
    expect(draft.body).toContain("2026-12-20");
    expect(draft.body).toContain("オンラインで開きます。");
  });

  it("文体（口調）で文末が変わる", () => {
    const note = {
      id: "a1",
      title: "見本",
      detail: "詳細。",
      serviceName: "ホームページ制作",
      noteDate: "2026-12-01",
    };
    const polite = buildAchievementDraft(profile, note).body;
    const casual = buildAchievementDraft({ ...profile, tone: "casual" }, note).body;
    expect(polite).not.toBe(casual);
    expect(polite).toContain("承っています");
    expect(casual).toContain("受けている");
  });

  it("SNS形式はハッシュタグを付け、ブログ形式は見出しを付ける", () => {
    const built = { title: "題", body: "本文" };
    const sns = formatForChannel(profile, built, "sns");
    expect(sns.body).toContain("#個人事業主");
    const blog = formatForChannel(profile, built, "blog");
    expect(blog.body.startsWith("# 題")).toBe(true);
  });
});
