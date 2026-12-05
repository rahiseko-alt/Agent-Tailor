import { describe, expect, it } from "vitest";
import type { Store } from "@content-planner/shared";
import { detectGaps } from "./gaps.js";
import { generateDraft } from "./pipeline.js";

const fullStore: Store = {
  profile: {
    businessName: "サンプルデザイン室",
    ownerName: "サンプル店主",
    services: [{ name: "ホームページ制作", description: "" }],
    tone: "polite",
    signature: "",
    hashtags: [],
  },
  achievements: [
    { id: "a1", title: "実績", detail: "詳細", serviceName: "ホームページ制作", noteDate: "2026-12-01" },
  ],
  knowhows: [{ id: "k1", topic: "トピック", points: "ポイント" }],
  voices: [{ id: "v1", customerLabel: "見本", comment: "声", serviceName: "" }],
  drafts: [],
};

describe("不足の検出", () => {
  it("空の保存では、プロフィールとメモの不足が出る", () => {
    const empty: Store = {
      profile: { businessName: "", ownerName: "", services: [], tone: "polite", signature: "", hashtags: [] },
      achievements: [],
      knowhows: [],
      voices: [],
      drafts: [],
    };
    const codes = detectGaps(empty, "2026-12-04").map((g) => g.code);
    expect(codes).toContain("PROFILE_NO_NAME");
    expect(codes).toContain("PROFILE_NO_SERVICES");
    expect(codes).toContain("NO_ACHIEVEMENTS");
    expect(codes).toContain("NO_KNOWHOWS");
    expect(codes).toContain("NO_VOICES");
    expect(codes).toContain("IDLE_WEEK");
  });

  it("過ぎた未使用の下書きは出し忘れとして出る", () => {
    const store: Store = {
      ...fullStore,
      drafts: [
        {
          id: "d1",
          templateType: "announce",
          channel: "sns",
          title: "題",
          body: "本文",
          scheduledDate: "2026-12-01",
          status: "draft",
          usedAt: null,
          reaction: null,
          createdAt: "2026-11-01T00:00:00.000Z",
        },
      ],
    };
    const codes = detectGaps(store, "2026-12-04").map((g) => g.code);
    expect(codes).toContain("OVERDUE_DRAFT");
  });
});

describe("下書き生成のパイプライン", () => {
  it("材料があれば下書きを作る", () => {
    const result = generateDraft(
      fullStore,
      { templateType: "achievement", channel: "sns", scheduledDate: "2026-12-10", sourceId: "a1" },
      new Date("2026-12-04T00:00:00Z"),
    );
    expect(result.draft).not.toBeNull();
    expect(result.draft?.body).toContain("詳細");
    expect(result.gaps).toEqual([]);
  });

  it("材料が無ければ作らず、要確認を返す", () => {
    const result = generateDraft(
      fullStore,
      { templateType: "achievement", channel: "sns", scheduledDate: "2026-12-10", sourceId: "missing" },
      new Date("2026-12-04T00:00:00Z"),
    );
    expect(result.draft).toBeNull();
    expect(result.gaps.map((g) => g.code)).toContain("SOURCE_NOT_FOUND");
  });

  it("告知はタイトルが無ければ作らない", () => {
    const result = generateDraft(
      fullStore,
      { templateType: "announce", channel: "sns", scheduledDate: "2026-12-10" },
      new Date("2026-12-04T00:00:00Z"),
    );
    expect(result.draft).toBeNull();
    expect(result.gaps.map((g) => g.code)).toContain("ANNOUNCE_NO_TITLE");
  });
});
