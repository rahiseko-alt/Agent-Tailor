# 部品探し: 保険代理店 向け 営業記録の共有

調べた日: 2026-12-05。調べ役の全文（引用つき）は作業の控え `parts-research.md`。

## 丸ごと使える既存品
| 名前 | URL | 料金・ライセンス | 合う所 | 合わない所 | 採否 |
| --- | --- | --- | --- | --- | --- |
| n8n の公式テンプレート 13531（LINE→GPT→Sheets） | https://n8n.io/workflows/13531 | Sustainable Use License（自社内の利用に限る）＋置き場所の費用 | LINE の文を AI で分けて表に足す流れがそのまま | 署名の確かめ・使える人の制限が無い。私たちが置いて渡すと条文に触れるおそれ【曖昧】。置き場所に月額がかかる | 参考（流れの組み方） |
| mukcoop-linebot（タイ） | https://github.com/hallowsman1976/mukcoop-linebot | LICENSE なし | Apps Script＋表を台帳にした LINE の顧客管理。4段階の権限 | AI を使わない。ライセンスが無く複製できない | 不採用 |
| line-oa-crm（台湾） | https://github.com/sales966/line-oa-crm | LICENSE なし | AI の要約・締め切りの数え下げ | お客様との会話を集める仕組みで、社員の報告用ではない。複製できない | 不採用 |
| Odoo（CRM） | https://www.odoo.com/ja_JP/pricing | LGPLv3／外部の API はカスタムプラン $49/人 | 顧客管理の完成品 | LINE からつなぐと10人で予算の約5倍。LINE 連携が標準に無い | 不採用 |
| Twenty・EspoCRM・SuiteCRM・Krayin（自分で置く CRM） | https://github.com/twentyhq/twenty | AGPL-3.0 ほか（Krayin は MIT） | 顧客管理の完成品 | LINE 連携が標準に無い。置き場所の費用と保守がかかり、営業は別の画面を覚える | 不採用 |
| Zoho CRM | https://www.zoho.com/jp/crm/zohocrm-pricing.html | 無料は3人まで、有料 1,760円〜/人 | 顧客管理の完成品 | 10人で予算超え。LINE 連携はお客様向け | 不採用 |
| kintone | https://kintone.cybozu.co.jp/price/ | 1,000円×最少10人（税別） | 台帳と権限 | 税込で予算超え。拡張はスタンダード（1,800円/人）から【曖昧】 | 不採用 |
| eセールスマネージャー | https://www.e-sales.jp/price/ | 3,500円/人 | 営業日報の完成品 | 予算の3倍以上 | 不採用 |
| Enterprise-LINE-AI-Sales-Copilot（台湾） | https://github.com/Json105/Enterprise-LINE-AI-Sales-Copilot | MIT | LINE の営業報告を AI でまとめ、Google スプレッドシートの台帳に書く。社員の LINE 番号で使える人を絞る。1日の使用量の上限で止める | Apps Script の公開の受け口で、LINE の署名を確かめる設定が無い。AI は Gemini／OpenAI。B2B の商談の型（BANT）向けで、顧客名で引く・期限切れの一覧・取り消し・健康の情報の扱いが無い。直す量が組み立てより多い | 参考（使える人の絞り方と、使いすぎを止める考え方） |
| LINE WORKS | https://line-works.com/pricing/ | 30人まで無料 | 社内の連絡と日報 | 個人の LINE から別のアプリへ乗り換え（要件に反する）。AI で分ける部分は結局自作 | 不採用 |

## 機能ごとの部品
| 機能 | 名前 | URL | ライセンス | 最終更新 | 採否と理由 |
| --- | --- | --- | --- | --- | --- |
| 受け口の土台 | LINE 公式の Cloudflare＋Hono の見本 | https://developers.line.biz/ja/tips/2026/10/01/messaging-api-bot-cloudflare-hono/ | LINE 公式（中の SDK は Apache-2.0） | 2026-10 | 採用（公式。署名の確かめ込み、無料で動く） |
| 受け口の道筋 | Hono | https://github.com/honojs/hono | MIT | 2026-12（4.13.23） | 採用（公式の見本と同じ） |
| 署名の確かめ・返事 | @line/bot-sdk | https://github.com/line/line-bot-sdk-nodejs | Apache-2.0 | 2026（11.5.0） | 採用（公式） |
| 文を顧客ごとに分ける・日付に直す・健康の判定 | @anthropic-ai/sdk（Haiku 5.5 の構造化出力） | https://github.com/anthropics/anthropic-sdk-typescript | MIT | 2026（1.17.0） | 採用（公式。出力の形が必ず守られる） |
| 台帳の読み書き | google-spreadsheet | https://github.com/theoephraim/node-google-spreadsheet | MIT | 2026（5.3.0） | 採用（fetch で動き、Cloudflare 向けに組み立てられることを確かめた。実物の表ではまだ試していない） |
| Google の認証の鍵を作る | jose | https://github.com/panva/jose | MIT | 2026（6.2.19） | 採用（Cloudflare で動くと明記） |
| 台帳の書き手（前の案） | Google Apps Script のウェブアプリ | https://developers.google.com/apps-script/guides/web | Google の無料枠 | — | 不採用（自作151行と、合言葉で守る公開の受け口が要る。google-spreadsheet で要らなくなる） |
| 日付の読み取り | chrono | https://github.com/wanasit/chrono | MIT | 2026 | 不採用（日本語の「あさって・月末」が読めず、「再来週月曜」が1週ずれた） |
| 日付の読み取り | minutes-maker の normalize_deadline.py（自社ストック） | https://github.com/rahiseko-alt/Agent-Tailor/tree/main/stock/minutes-maker | MIT | 2026-12 | 参考（全部正しく読めたが Python。移植は自作と同じ量。日付は AI に任せ、形と遠さだけ確かめる） |
| 名前の表記ゆれ | roster-cleaner の normalize.py（自社ストック） | https://github.com/rahiseko-alt/Agent-Tailor/tree/main/stock/roster-cleaner | MIT | 2026-12 | 参考（敬称と社名の略しの一覧を写して使う。処理は JS の NFKC で足りる） |
| 健康の言葉の辞書 | 万病辞書 | https://sociocom.naist.jp/manbyou-dic/ | CC BY 4.0 | 2021-06 | 不採用（ふつうの言葉も多く止めすぎる。大きく、更新も止まっている。AI の判定を二重の守りにする） |
| 日本語の個人情報の検出 | Microsoft Presidio | https://github.com/microsoft/presidio | MIT | 2026 | 不採用（標準は英語。健康の情報の日本語の検出は無い） |
| 社長のまとめ | Claude アプリ＋Google Drive の公式の接続口 | https://support.claude.com/en/articles/10166901-use-google-workspace-connectors | 公式（既存の有料プラン） | — | 採用（公式。追加の費用なし） |
| 見本で本物の AI を試す | Claude Code の `claude -p --json-schema` | https://code.claude.com/docs/en/cli-reference | 公式 | — | 採用（見本と検査だけ。本番では使わない） |

## 組み立て図
```
営業の個人 LINE → LINE公式アカウント（無料）
  → Cloudflare Workers（LINE 公式の Hono の見本が土台）
      ① @line/bot-sdk で署名を確かめる
      ② google-spreadsheet＋jose で台帳の「営業名簿」を読み、登録された人か確かめる
      ③ 健康の言葉の一覧（自作の短い一覧）に当たれば止める
      ④ @anthropic-ai/sdk（Haiku 5.5 の構造化出力）で 顧客・やったこと・次・日付・健康の印 に分ける
      ⑤ google-spreadsheet で台帳の「記録」に足す／引く／状態を変える
      ⑥ @line/bot-sdk で返事（Reply は無料の通数に数えない）
社長 → Claude アプリ＋Google Drive の公式の接続口 → 台帳を読んでまとめる（プラグインは手順書だけ）
```

## 自作する部分
組み立てたあとの実際の行数（説明の行と空行を除く）。見積もりとのずれは理由に書く。

- つなぎ: 受け口の流れ（index.ts 70行。LINE 公式の Hono の見本を土台に、①〜⑥の順番と失敗したときの返事を足した）。理由: 部品どうしの受け渡しは部品に無い
- 台帳のつなぎと台帳の決まり（ledger-sheets.ts 102行・ledger.ts 25行）。理由: google-spreadsheet の行の読み書きを、この顧客の決まり（自分の前の予定を「済」にする、取り消し、二重記録を防ぐ、名簿の「有効」）に合わせる部品は無い。見積もり（約80行）より多いのは、行と台帳の項目の変換と、社長が手で直した日付をそろえる処理を含むため
- 見本・テスト用のメモリの表（sheet-memory.ts 32行）。理由: 本番と同じ台帳の決まり（SheetsLedger）を見本とテストでも通すため。書くたびに RAW かを記録し、数式が動く書き方を検査で見つける
- Google の認証の鍵から入場券を作るつなぎ（google-auth.ts 27行）。理由: google-spreadsheet は入場券を受け取る形で、Cloudflare では Google 公式の認証部品が動かないため jose で作る
- 頼みの見分け（報告／「〇〇は？」／期限切れ／取り消し）と返事の文（logic.ts 146行）。理由: この仕事の決まりで、合う部品が無い
- AI への指示文・出力の形・結果の確かめ（parse.ts 117行）。理由: AI を呼ぶのは公式の部品だが、何をどう分けるかの指示と手本、出力の形、日付や健康の印を信じすぎないための確かめはこの仕事に固有。見積もりに入れ忘れていた
- 名前をそろえる・健康の言葉の一覧・日付の形の確かめ・日本時間の記録日時（text.ts 44行・dates.ts 30行）。理由: 敬称の一覧は roster-cleaner から写したが、処理は JS の数行で足り、Python の部品を移植するより短い
- 顧客に合わせて変える所の一覧（config.ts 49行）。理由: 設定値で、処理ではない
- 見本の確認画面と、本物の AI を流す検査（demo/ 約200行）。理由: 納品前に実画面と本物の AI で確かめるため（本番では使わない）

## 計画との往復
- 丸ごと採用できる既存品は無かった。既製サービスはどれも予算（10人で月1万円）を超えるか、LINE から乗り換えになる。要件（LINE は変えない・月1万円以内）は変えず、組み立てる方針のまま
- 台帳の書き手を Apps Script（自作151行＋合言葉つきの公開の受け口）から、MIT の google-spreadsheet に替える。自作が減り、外から書き込める入口も無くなる。代わりに、導入のときに Google Cloud で「サービスアカウント」（無料）を作り、台帳をその宛先に共有する手順が要る。費用は変わらない
- 受け口を LINE 公式の Hono の見本の形に合わせた（公式の作りに寄せ、直しやすくする）。組み立てたあと、自作の量を実際の行数に直した（合計 約640行。前の自作の版の約870行から、Apps Script の151行などが減った）
- 朝の自動の一覧は送らない（10人×毎日で無料の月200通に届くため）。「期限切れ」と送って引く形のまま
- 確認役の指摘で Enterprise-LINE-AI-Sales-Copilot（MIT）を足して比べた。署名の確かめが無く、引く・期限切れ・健康の情報の扱いも無いため参考に留めた。手本にした所: 使える人を LINE 番号で絞る（名簿の「有効」で同じことをしている）。使いすぎの止め方は、自作せず Anthropic の管理画面の月の上限で代える（README の導入手順に書く）
- 台帳の決まりを本番の SheetsLedger の1か所にまとめ、見本とテストもそれを通すようにした（前は見本用の台帳に同じ決まりを別に書いていた）
- n8n の流れ（文を AI で分ける→確かめる→表に足す）は手本にしたが、ライセンスと置き場所の費用のため本体は使わない
