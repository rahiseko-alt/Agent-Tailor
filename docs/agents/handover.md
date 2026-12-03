# 引き継ぎメモ

セッションをまたいで作業を再開するための記録。**新しいものを一番上に足す。**

- 1件の区切りは行頭の `## `。書式は `.claude/rules/handover.md` に従う。
- 保存の上限は `.claude/hooks/handover-trim.sh` が持つ。残した分は AGENTS.md の公式の読み込み（@）で毎回すべて読まれる。
- 追記したら `sh .claude/hooks/handover-trim.sh` を実行して件数を整える。

---

## 2026-12-03 Claude Code の仕組みで足りないものを入れた

**決めたこと**

- 公式の一覧（https://code.claude.com/docs/en/features-overview ）で足りなかったものを入れた: 専用の作業者（researcher・agent-checker）、報告の型（plain-report）、並行して読み比べる流れ（/research-best-practice）、作業後と終了前に自動で動く仕組み、許可の設定（見回りの道具は毎回許可が要る）
- Web ページでの公開と別の会話への連絡は、設定不要のため AGENTS.md の「道具」に使い方だけを書いた
- コードの意味を読む仕組みは、対応する言語のコードがこの置き場所に無く、クラウドの会話では動かないため入れていない

**次にやること**

- なし

**未解決の問題**

- projection-mapping#1 を本番に入れるかは、まだ利用者に決めてもらっていない

## 2026-12-03 AGENTS.md を公式の推奨どおりに書き直した

**決めたこと**

- AGENTS.md の一番上に目的を置き、公式の推奨（https://code.claude.com/docs/en/memory ・ https://code.claude.com/docs/en/best-practices）に沿って、確認のコマンド・してよいこと／聞くこと／しないこと・進め方・保存と提出・説明の書き方（見本つき）・注意点だけに絞った。AGENTS.md の公式サイト・GitHub・OpenAI の推奨とも照らし合わせた（利用者の指示）
- 進め方の早見表（flow-map.md）は廃止し、引き継ぎメモの書き方は、メモを触るときだけ読み込まれる `.claude/rules/handover.md` に移した
- 避けると決めた呼び名を、全ファイル・全履歴から消した（利用者の指示）

**次にやること**

- なし

**未解決の問題**

- 過去の提出の記録（PR）が持つ古い版は GitHub の管理で、こちらからは消せない
- projection-mapping#1 を本番に入れるかは、まだ利用者に決めてもらっていない
