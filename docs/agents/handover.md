# 引き継ぎメモ

セッションをまたいで作業を再開するための記録。**新しいものを一番上に足す。**

- 1件の区切りは行頭の `## `。書式は `docs/agents/flow-map.md` の「引き継ぎメモ」に従う。
- 保存の上限は `.claude/hooks/handover-trim.sh` が持つ。残した分は AGENTS.md の公式の読み込み（@）で毎回すべて読まれる。
- 追記したら `sh .claude/hooks/handover-trim.sh` を実行して件数を整える。

---

## 2026-12-02 120分エージェントスプリントの置き場所を作った（rahiseko-alt/agent-sprint）

**決めたこと**

- 聞き取りから納品までを120分で行うエージェントを、非公開の rahiseko-alt/agent-sprint に新しく作る（デモ兼用。利用者の決定）
- 見せる相手は将来のお客さん（中小企業の担当者）。お題はその場で観客から受ける。納品はその場で触れる動くものと短い使い方の説明

**次にやること**

- 聞き取りの残り（想定するお題3件・デモの場所と機材）を確かめる。作業フォルダ tailor/self-agent-sprint/（手元だけ）に仕様メモがある

**未解決の問題**

- projection-mapping#1 を本番に入れるかは、まだ利用者に決めてもらっていない

## 2026-11-27 マネキンアイドルの置き場所を作った（rahiseko-alt/mannequin-idol）

**決めたこと**

- 新しいエージェント「マネキンアイドル」（マネキンに投影した AI アイドルが動く・歌う・来場者に答える）を、非公開の rahiseko-alt/mannequin-idol に作る。引き継ぎの仕組みを入れて送った。Agent Tailor には作り方だけを置き、作品は各自の置き場所へ（利用者の決定）
- 意思を持つ光は利用者の Windows で動いた（カクつきの解消・カメラの映りの小窓まで projection-mapping#1 に送った）

**次にやること**

- マネキンアイドルの聞き取りの残り（見た目・歌・マネキンの形）を確かめる。続きはマネキンアイドルの置き場所の引き継ぎメモにある
- 作業フォルダ tailor/self-mannequin-idol/（手元だけ・.gitignore 済み）に仕様メモと進捗がある

**未解決の問題**

- projection-mapping#1 を本番に入れるかは、まだ利用者に決めてもらっていない

## 2026-11-26 プロジェクションマッピングのエージェントを作った（rahiseko-alt/projection-mapping）

**決めたこと**

- 利用者の個人制作「意思を持つ光」を rahiseko-alt/projection-mapping に作った（公開・利用者の指定）。Windows・CPU だけで動く。Ollama・クラウド GPU は使わない（クラウド GPU は手元で確実に動いてから上乗せを検討）
- エージェントは Claude Agent SDK で3つ（展示中の頭脳・振り返り役・場面づくり役）。API の鍵ではなく、利用者の Claude Code のログインで動く
- 音・背景の動画や画像・自動運転・周りの音への反応・スマホ参加・人の形・面の分割と黒塗りまで入れ、提出中（projection-mapping#1）

**次にやること**

- 続きは projection-mapping の会話で行う（その置き場所の引き継ぎメモに詳細）。利用者が帰宅後に Windows で `start.bat` から実機を試す
- 振り返りを Google Drive に残すなら、置き場所のフォルダを利用者に確かめる

**未解決の問題**

- 個人で使う範囲でログインを使ってよいかの規約上の確証は無い
- 作業フォルダ tailor/self-projection-mapping/ は手元にしか無い（.gitignore 済み）。仕様メモの要点は projection-mapping の README に入っている

