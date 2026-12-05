# agent-type-a

AI エージェントを作るための**ひな形**です。ここから複製して、新しいエージェントづくりを始めます。
入っているのは、エージェントの作り方（仕立て役 Agent Tailor）と「進め方の仕組み」です。

## 複製したら最初にすること

会話を開いて、そのまま話しかけてください。何も打たなくても、AI が
「前回の続き・いまの状態・最初の一手」を報告します。

そのうえで、次の1つだけ打てば始まります。

```
/grill-with-docs
```

AI が質問を重ねて、作りたいものの曖昧な部分を潰します。答えるだけで構いません。
決まった用語は `CONTEXT.md` に、重要な判断の理由は `docs/adr/` に書き残されるので、
次の会話にも引き継がれます。

相談が済んだら、次を打てば残りは任せられます。

```
/conduct
```

計画書づくりから実装・確認・修正までを、役割表（`.claude/router/roles.txt`）に従って
Claude・GPT（Codex）・Gemini に振り分けて進めます。あなたが関わるのは、途中確認と最終確認で
GO / NG を返すときだけです。3社の道具を使うには、先に一度だけ
[Windows での初回準備](docs/setup-windows.md) を済ませてください（済ませていなくても、Claude だけで進みます）。

複製した直後の最初の会話では、ひな型自身の作業日誌が自動で片づき、引き継ぎメモが白紙になります。

その後、この `README.md` の冒頭を、作るエージェントの説明に書き換えてください。

## 覚えるのはこの3つだけ

| 打つもの | 何が起きるか |
| --- | --- |
| `s` | 前回の続き・いまの状態・最初の一手を報告します（開始時は自動でも出ます） |
| `f` | 環境を破棄しても大丈夫な状態まで片づけ、終了して良いかを報告します |
| `/next-step` | いまどこにいて、次に何を打てばいいかを1つだけ提示します |

コマンドを覚える必要はありません。「〇〇を作りたい」と伝えるだけでも、実装前に自動で案内が入ります。

## ストック製品（すぐ渡せる業務効率化の道具）

`stock/` に、よくある業務効率化の道具を1つずつフォルダで持っています。どれも単独で入れられます。

| フォルダ | できること |
| --- | --- |
| `stock/minutes-maker/` | 会議の文字起こしやメモから、決定事項と宿題（担当・期限）つきの議事録を作る |
| `stock/invoice-tally/` | 請求書・領収書を読み取り、登録番号と税額を確かめて、月別・取引先別に集計する |
| `stock/roster-cleaner/` | 名簿や一覧表の表記ゆれを整え、重複を見つけ、2つの表を突き合わせる |
| `stock/roumu-crm/` | 社労士が顧問先の会社・社員・手続きの期限・相談・勤怠の集計・36協定・有給をまとめて管理する（Frappe HR の上に作った画面つきの仕組み。`sh setup.sh` で起動） |
| `stock/quote-maker/` | 見積を作り、送付・承諾・辞退を記録し、承諾分を請求用 CSV に出す |
| `stock/invoice-followup/` | 請求を作り、出し忘れと入金遅れを見張り、催促の文面を作って確認してからメールで送る |
| `stock/payment-matching/` | 銀行の入金明細 CSV と売掛一覧 CSV を突き合わせ、名義の表記ゆれを吸収して消し込む |
| `stock/pdf-ledger/` | 銀行明細・請求書の PDF から明細行を取り出し、勘定科目の候補を付けて表にする |
| `stock/expense-prep/` | 手入力・銀行明細・領収書の写真から経費を登録し、仕訳の下書きを作る |
| `stock/tax-prep-checker/` | 確定申告の準備で足りない書類・項目を一覧で確かめる |
| `stock/contract-checker/` | 発注書・契約メモの条件の抜けや自分の標準との違いを受注前に見つけ、確認の文を下書きする |
| `stock/document-filer/` | 受け取った書類ファイルの名前を規則どおりに付け直し、フォルダに分けて台帳に記録する |
| `stock/ec-inventory/` | 複数の EC モールの在庫と価格を1か所で管理する |
| `stock/schedule-coordinator/` | 空き枠の提示・仮押さえ・確定と、案内文・前日の念押し文の作成をまとめる |
| `stock/bulk-personal-send/` | 宛先ごとに違うファイルを送る作業の準備（誰に何を送るかの対応表と文面の下書き）をまとめる |
| `stock/format-converter/` | 取引先ごとに違う Excel・CSV を、保存した変換ルールで取り込み先の形式の CSV にする |
| `stock/content-planner/` | SNS・ブログの下書きを型から作り、投稿の予定を管理する |

`quote-maker` から下の13個は MUSE が作り、MUSE-garage から取り込んだものです（画面つき。各フォルダの `README.md` の1行で起動）。

入れ方の例: `/plugin marketplace add rahiseko-alt/Agent-Tailor` のあと `/plugin install minutes-maker@rahiseko-tailor`

新しい製品は、ひな形から始めます: `sh templates/new-stock.sh <製品名> <表示名>`（例: `sh templates/new-stock.sh expense-tally 経費まとめ`）。必ず入れるもの（説明書・操作フロー・実画面の画像・テストの手順）の枠ができます。テストを書くまでは検査に合格しません。

## 入っているもの

- `.claude/skills/` に [mattpocock/skills](https://github.com/mattpocock/skills) を 12 個インストール
  （`npx skills add mattpocock/skills`、`skills-lock.json` でバージョン固定）
  - ユーザー起動（このうち案内で使うもの）: `grill-with-docs` / `to-spec` / `to-tickets` / `implement` / `improve-codebase-architecture` / `setup-matt-pocock-skills`
  - モデル起動: `grilling` / `domain-modeling` / `codebase-design` / `tdd` / `code-review`
- `.claude/skills/s/`, `.claude/skills/f/`, `.claude/skills/next-step/`: この置き場所独自の案内役と儀式
- `.claude/skills/conduct/`: 指揮の案内役。相談の後の全段階を、役割表に従って3社の道具に振り分けて進める
- `.claude/router/`: 振り分け役（`route.sh`）と役割表（`roles.txt`）。モデルの乗り換えは役割表の書き換えだけで行う
- `.claude/hooks/template-cleanup.sh`: 片づけ役。複製先の最初の会話で、ひな型の作業日誌を片づける
- `.template/`: ひな型自身の記録（用語集・決めた理由など）。複製先では自動で消える
- `tests/`: 振り分け役・片づけ役・ストック製品の検査。直したときに `sh tests/route.test.sh`・`sh tests/template-cleanup.test.sh`・`sh tests/stock.test.sh` を流す
- `docs/plans/`: 計画書（作る前に必ず書く）
- `docs/setup-windows.md`: Windows での初回準備の手引き
- `.claude/rules/handover.md`: 引き継ぎメモの書き方（メモを触るときだけ読み込まれる）
- `docs/agents/handover.md`: 会話をまたぐ引き継ぎメモ。区切りごとに自動で追記されます
- `AGENTS.md`: 目的・決まり・進め方・道具（毎回読み込まれる）
- `.claude/output-styles/plain-report.md`: 報告の型（結論・理由・次）
- `.claude/agents/`: 専用の作業者（調査役 researcher・確認役 agent-checker）
- `.claude/workflows/research-best-practice.js`: 複数の情報源を並行して読み比べる流れ
- `docs/agents/issue-tracker.md`: 作業指示書の置き場所は GitHub Issues
- `docs/agents/domain.md`: 用語集は `CONTEXT.md`、判断の記録は `docs/adr/`

## フロー全体

- 新規開発・機能追加: `/grill-with-docs` → `/conduct`（あとは途中確認と最終確認で GO / NG を返すだけ）
- 手で1段ずつ進める場合: `/grill-with-docs` → 必要に応じて `/to-spec` → `/to-tickets` → `/implement`
- 設計改善: `/improve-codebase-architecture` → 候補を選択 → `/grill-with-docs` または `/codebase-design` → 以下同じ

`/implement` は `/tdd` で RED → GREEN を繰り返し、最後に `/code-review` を実行します。
詳細は [AGENTS.md](./AGENTS.md) の「進め方」を参照してください。

## スキルの更新

```bash
npx skills update
```

スキル本体は本家のまま使う方針のため、ローカルで書き換えないでください。
