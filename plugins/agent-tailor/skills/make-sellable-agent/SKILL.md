---
name: make-sellable-agent
description: Builds a Claude plugin (agent) tailored to one customer's job, from interview to a checked, packaged release, connected to the user's Google Drive by default, and improves it from real use afterwards. Use when the user asks to make, build, or sell an agent or plugin for a customer or a specific job (for example 「〇〇さん向けのエージェントを作って」「〇〇のサポートエージェントを作れ」), asks to resume building one, says something about a built agent is wrong (「ここが違う」), or asks to improve one (「改善して」).
---

# 顧客専用のエージェントを仕立てる

利用者は非エンジニア。専門用語を使わず、平易な日本語で短く話す。質問するのは段階1だけ。

## 作業フォルダと進捗記録

作るエージェントごとに、利用者の作業場所に `tailor/<顧客名>-<仕事名>/` を作る（英小文字・数字・ハイフン）。
中身は `spec.md`（仕様メモ）、`parts.md`（部品探しの記録）、`progress.md`（進捗記録）、`<プラグイン名>/`（作ったもの）。

顧客の資料が入るので、**作業フォルダを公開の置き場所に入れない**。作業場所が git の置き場所なら、
`.gitignore` に `tailor/` があるか確かめ、無ければ足す。

**最初に必ず** `tailor/*/progress.md` を探す。同じ顧客・仕事のものがあれば、その記録の「次にやること」から再開し、
済んだ段階はやり直さない。無ければ新しく作る。各段階が終わるたびに `progress.md` に次を追記する:

```
## 段階N 完了 <日付>
- 結果: <1〜3行>
- 次にやること: 段階N+1
```

## 進め方（この順で、1つずつ）

```
- [ ] 段階1 聞き取りと要件定義      → references/1-interview.md を読んで進める
- [ ] 段階2 部品探しと計画（往復）  → references/2-parts-and-plan.md を読んで進める（必須。省かない）
- [ ] 段階3 組み立てる              → references/3-assemble.md を読んで進める
- [ ] 段階4 磨く（レビューとデバッグ） → references/4-improve.md を読んで進める
- [ ] 段階5 合格確認と納品形（完成）  → references/5-check-and-package.md を読んで進める
```

**段階2がこのエージェントの肝**。コードを書くのではなく、既存の部品を組み立てる。段階3は、段階2の関所
（`sh ${CLAUDE_SKILL_DIR}/scripts/check-parts.sh <作業フォルダ>`）に合格するまで始めない。
作業フォルダのファイルを書こうとすると自動で動く仕組みがこの関所を確かめ、不合格なら止める。

納品した後は、**段階6 使いながら磨く**（references/6-improve-in-use.md）。利用者が作ったエージェントについて
「ここが違う」と言ったとき（A: 指摘を直せる粒度まで明確にして記録）と、「改善して」と頼んだとき（B: 直して測り直す）に行う。

利用者の言葉があいまいなときは、どの段階でも、自分が直せる・作れる粒度（どの仕事の、どの出力が、どうなってほしいか）まで
明確にしてから進める。推奨の答えを添えて1回2問までで聞く。

各段階の終わりに、利用者へ「何ができたか／次に何をするか」を2行で伝え、そのまま次の段階へ進む。
利用枠を使う操作（段階4の評価）の前だけは、一言知らせてから進める。

段階5で使う追加の検査は次のスクリプト（公式の検査が見ない項目と、Drive の接続を見る）:

```
sh ${CLAUDE_SKILL_DIR}/scripts/check-extra.sh <プラグインのフォルダ>
```

## 守ること

- 土台は Anthropic 公式のもの（plugin-dev の手順書、`claude plugin eval`、`claude plugin validate`、`claude plugin tag`）を使う。同じことを自作しない。
- **作る前に、使える既存の部品を必ず探してフル装備にする**（利用者の決まり。手順と記録の型は段階2）。公式のプラグインと接続口（Anthropic・各サービスの公式）を最初に探し、次に MIT ライセンスの OSS（GitHub・npm・PyPI）とプラグインを探す。ライセンスは LICENSE ファイルか置き場所の表示で確かめ、確かめられないものは使わない。Apache-2.0・BSD は印を付けて使ってよい。GPL・AGPL は同梱せず、外から呼ぶだけにする。見つけた部品と採否の理由は parts.md に書く。何も無い部分だけを自作し、その理由も書く。
- パスワード・鍵・トークンはどのファイルにも書かない。必要なら plugin.json の `userConfig` に `sensitive: true` で聞く形にする。
- 名前に `claude`・`anthropic`・`official`・`plugin`・`test` を単独で使わない。顧客や仕事に固有の名前にする。
- 最上位に `bin/` を作らない（claude.ai と Cowork で入らなくなる）。
- 作るエージェントは**すべて、標準で利用者の Google Drive につなぐ**（利用者の決まり）。Agent Tailor 自身は、利用者が指定したフォルダ・ファイルだけを読む。勝手に Drive を検索しない（利用者の決まり、2026-11-10）。
- 道具は**公式の接続口（MCP）を先に使い、無いときだけ画面操作**（Claude in Chrome、デスクトップの computer use）で行う（利用者の決まり。Anthropic の案内と同じ順番）。画面操作でも、送信・確定・削除・共有など取り消せない操作の前は、必ず利用者に確かめる。
- 作ったエージェントの置き場所（そのエージェント専用の非公開のリポジトリ）には、**必ず引き継ぎの仕組みを入れる**（利用者の決まり、2026-11-15）。
  `${CLAUDE_SKILL_DIR}/assets/agent-repo/` の中身（`CLAUDE.md`・`AGENTS.md`・`docs/agent/handover.md`・`.claude/hooks/handover-trim.sh`・`.claude/skills/s`・`.claude/skills/f`）を、
  そのリポジトリの最上位へ写し、〔エージェント名〕を書きかえる。既にある `AGENTS.md`・`CLAUDE.md` は上書きせず、足りない行だけを足す。
  会話の始めに引き継ぎメモを読む仕組みは公式の読み込み（`@docs/agent/handover.md`）で行い、自作のフックで読み込まない。
- 顧客の Drive の資料の本文は、作るプラグインに写さない。プラグインは使うたびに Drive から読む。評価の入力に要る分だけ抜き出し、個人名・連絡先は伏せる。
