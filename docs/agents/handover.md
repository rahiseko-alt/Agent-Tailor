# 引き継ぎメモ

セッションをまたいで作業を再開するための記録。**新しいものを一番上に足す。**

- 1件の区切りは行頭の `## `。書式は `.claude/rules/handover.md` に従う。
- 保存の上限は `.claude/hooks/handover-trim.sh` が持つ。残した分は AGENTS.md の公式の読み込み（@）で毎回すべて読まれる。
- 追記したら `sh .claude/hooks/handover-trim.sh` を実行して件数を整える。

---

## 2026-12-03 AGENTS.md を公式の推奨どおりに書き直した

**決めたこと**

- AGENTS.md の一番上に目的を置き、公式の推奨（https://code.claude.com/docs/en/memory ・ https://code.claude.com/docs/en/best-practices）に沿って、確認のコマンド・決まり・進め方・説明の書き方・注意点だけに絞った（利用者の指示）
- 進め方の早見表（flow-map.md）は廃止し、引き継ぎメモの書き方は、メモを触るときだけ読み込まれる `.claude/rules/handover.md` に移した
- 「工房」という呼び名を、Agent Tailor と agent-sprint の全ファイル・全履歴から消した（利用者の指示）

**次にやること**

- 利用者がスプリントエージェントの不満点を具体的に挙げたら、agent-sprint で直す

**未解決の問題**

- 過去の提出の記録（PR）が持つ古い版は GitHub の管理で、こちらからは消せない
- projection-mapping#1 を本番に入れるかは、まだ利用者に決めてもらっていない

## 2026-12-02 120分で作るエージェントの置き場所を作った（rahiseko-alt/agent-sprint）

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

