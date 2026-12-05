# 段階3 組み立てる

目的: 段階2で選んだ部品（parts.md）をつないで、顧客に渡せる形にする。利用者には質問しない。

**コードを書くのではなく、組み立てる**（利用者の決まり、2026-12-05）。土台は parts.md で「採用」にした既存品・部品で、
自分で書くのは部品どうしのつなぎと、parts.md の「自作する部分」に理由つきで載せたものだけ。
組み立てる途中で、載っていない部分を自作したくなったら、書く前に段階2に戻って探し、parts.md に足してから書く。

## 関所（始める前に必ず）

```
sh /home/user/Agent-Tailor/.claude/skills/make-sellable-agent/scripts/check-parts.sh tailor/<顧客名>-<仕事名>
```

合格するまで組み立てを始めない。作業フォルダのファイルを書こうとすると、自動で動く仕組みがこの関所を確かめ、不合格なら止める。

形がプラグインでないとき（LINE の受け口・画面つきの仕組みなど）も、関所と「組み立てる」の決まりは同じ。下の手順のうちプラグインの部分は、社長などが Claude から使う部分を作るときに使う。

## 手順

1. 公式の作り方を読み込む: `plugin-dev:plugin-structure` と `plugin-dev:skill-development` の2つのスキルを呼ぶ。
   Google Drive は必ずつなぐので、`plugin-dev:mcp-integration` も呼ぶ。
   `/plugin-dev:create-plugin` は呼ばない（質問が二重になり、後半の段階と重なるため）。
   plugin-dev が入っていない（クラウド上の会話など）ときは、止まらずに公式の置き場所から同じ手順書を読む:
   `https://raw.githubusercontent.com/anthropics/claude-plugins-official/main/plugins/plugin-dev/skills/<plugin-structure|skill-development|mcp-integration>/SKILL.md`
   （利用者のパソコンでは `/plugin install plugin-dev@claude-plugins-official` で入れておくと速い）
2. parts.md の「組み立て図」のとおりに、採用した部品を入れてつなぐ。部品の使い方は、その部品の公式の説明（README・API の説明）に合わせる。手で書き写さず、パッケージとして入れる（npm・PyPI・公式の接続口）。
3. `tailor/<…>/<プラグイン名>/` に次を作る:
   - `.claude-plugin/plugin.json`: `name`・`displayName`・`version`（`0.1.0`）・`description`・`author`・`license`（`MIT`）・`privacyPolicyUrl`（spec.md の「プライバシーポリシーの URL」）・`repository`
   - `.mcp.json`: **必ず** Google Drive の公式の接続を入れる（Anthropic 公式プラグインと同じ書き方）。ほかの道具も `https://` URL だけを書く。鍵は書かない。
     `.mcp.json` の書き込みを止められた場合は、同じ中身を plugin.json の `mcpServers` に書いてよい
     ```json
     { "mcpServers": { "google-drive": { "type": "http", "url": "https://drivemcp.googleapis.com/mcp/v1" } } }
     ```
   - `skills/<動詞-ing などの名前>/SKILL.md`: 1つで始める。`description` は三人称で「何をするか」と「どんな場面で使うか」を、顧客が実際に言いそうな言葉で書く。本文は短く（500行未満）、手順は番号付き、確認して直す工程を入れる。spec.md の「良い結果の基準」を本文に入れる。
     本文の最初の手順に「Google Drive で、仕事に関係する資料（spec.md の『Drive で使う資料』）を探して読む。つながっていなければ貼り付けた資料で進める」を入れる。Drive のファイルを共有・移動・削除する操作は、利用者に確かめてからにする
   - 公式の接続口が無い道具（例: Google フォーム、NotebookLM）を使う仕事は、SKILL.md の本文に「Claude in Chrome（無ければデスクトップの computer use）で画面を操作する」と書き、操作する画面と手順を番号付きで書く。README には「Claude in Chrome を入れておくこと」を書く。送信・確定・削除・共有の前は利用者に確かめる手順を入れる
   - 詳しい手順・書き方の見本は同じスキルの `references/` に分け、本文から直接たどれるようにする（1段まで）。顧客の Drive の資料の本文は写さない（使うたびに Drive から読む）
   - `README.md`: 40語以上。何をするか・使い方・Google Drive への接続のしかた（Claude の接続設定でサインイン）・どんなデータをどこへ送るか・入れ方の1行 `/plugin install <プラグイン名> --marketplace <spec.md の納品先の目録>`・Privacy の項（PRIVACY.md へのリンク）
   - `PRIVACY.md`: 自分では何も集めず送らないこと、Google Drive を読むこと（Google のプライバシーポリシー https://policies.google.com/privacy ）を書く
   - `LICENSE`: MIT の全文
   - `assets/icon.svg`: 簡単な図形の SVG
4. `claude plugin validate <プラグインのフォルダ>` を流し、エラーが無くなるまで直す。
5. progress.md に段階3の完了を書く。自作した行数が parts.md の見積もりより大きくずれたら、その理由も書く。
