# 保険代理店の LINE 営業記録: 丸ごと使える既存品の調査（2026-12-05）

## 結論

丸ごと採用できるものは無い。条件（個人の LINE、AI で4項目に分ける、「田中様は？」で経緯を返す、期限切れ一覧、登録者だけ・退職者を止める、10人で月1万円以内、健康の情報を残さない）を全部満たす OSS・公式サンプル・既製サービスは見つからなかった。

- いちばん近い OSS（タイの `mukcoop-linebot`、台湾の `line-oa-crm`）はライセンスが無く、使い回せない。
- 既製サービスは、LINE の連携が「お客様とのやり取り」向けで、社員の報告には使えない。社員の報告に使えるものは月1万円を超える。
- 組み立てるなら、公式・MIT の部品と、この置き場所に既にある MIT の部品（`stock/minutes-maker` の日付の読み取り、`stock/roster-cleaner` の敬称と社名の整え）で、ほぼ全部そろう。

結論（1行）: **丸ごと採用できるものは無い。LINE 公式の Cloudflare＋Hono のサンプルを土台にし、この置き場所の MIT 部品と Claude の構造化出力で組み立てるのが最短。**

---

## 1. 丸ごと: LINE bot ＋ LLM ＋ スプレッドシートの OSS

GitHub で次の語を検索した（`gh search repos`、2026-12-05）: line bot sales report / line bot crm / linebot gemini / line bot claude / line oa crm / LINE 日報 / 営業日報 LINE / line bot google sheets / gas linebot / line bot 記帳 / line bot report / line bot 客戶管理 など。星10以上で営業記録に当たるものは0件。

| 名前 | 星 | ライセンス | 最終更新 | 合う所 | 合わない所 |
|---|---|---|---|---|---|
| [hallowsman1976/mukcoop-linebot](https://github.com/hallowsman1976/mukcoop-linebot)（タイ） | 0 | **なし**（LICENSE が無い） | 2026-09-29 | Apps Script＋スプレッドシートを台帳にした LINE 公式アカウントの CRM。権限は「user < member (active) < staff < admin」の4段階。仕組みが一番近い | LLM を使わない。組合員の受付向け。ライセンスが無いので複製できない |
| [sales966/line-oa-crm](https://github.com/sales966/line-oa-crm)（台湾） | 1 | **なし** | 2026-07-11 | 「LLM 條列式總結」「大貨死線倒數」「帳號權限」がある | お客様との会話を集める仕組み（Chrome 拡張で chat.line.biz を読む）。社員の報告用ではない。Windows に置き続ける前提。ライセンスなし |
| [hideh1209/nippo-bot](https://github.com/hideh1209/nippo-bot) | 0 | なし | 2026-05-27 | 「LINE 日報自動集計 Bot」 | 中身は Excel への出力（ファイル名から推定）。LLM を使う形跡なし |
| [oniyanma1211-ai/line-excel-bot](https://github.com/oniyanma1211-ai/line-excel-bot) | 0 | なし | 2026-05-07 | 「LINE日報自動化システム」 | Excel への出力。中身は未確認【曖昧】 |
| [yakinorinori/line_bot_sales_report](https://github.com/yakinorinori/line_bot_sales_report) | 0 | なし | 2025-02-27 | 「売り上げ報告 LINEBot」 | 説明は1行だけ。LLM もスプレッドシートも書かれていない |
| [csawai/calorie-tracker](https://github.com/csawai/calorie-tracker) | 6 | README に MIT の札はあるが、LICENSE ファイルは無い【曖昧】 | 2026-07-16 | 普通の文を AI（Claude / OpenAI）で分け、Cloudflare Workers からサービスアカウントで Google Sheets に書く。仕組みがほぼ同じ | 食事の記録で、入口は Telegram。LINE ではない |
| [louis70109/linebot-gemini-summarize](https://github.com/louis70109/linebot-gemini-summarize) | 1 | MIT | 2024-05-03 | LINE のグループを Gemini で要約する | 台帳も検索もない |
| [kkdai/linebot-gemini-pro](https://github.com/kkdai/linebot-gemini-pro) | 38 | Apache-2.0 | 2024-01-05 | LINE＋Gemini の見本 | 会話だけ。Go で書かれている |

### n8n の公式テンプレート集（n8n.io）

| テンプレート | 作者 | 更新 | 合う所 | 合わない所 |
|---|---|---|---|---|
| [13531 LINE の文と手書きメモから注文を取り出し、Sheets に追記](https://n8n.io/workflows/13531) | Daisuke | 取得の5日前（日付は相対表示だけ） | 「extracts order details, and asks the user for confirmation」。書く前に確かめる流れが要件に近い | 署名の検証と利用者の制限は書かれていない。コミュニティの部品（`@aotoki/…`）が要る |
| [3600 LINE chatbot with Google Sheets memory and Gemini](https://n8n.io/workflows/3600-line-chatbot-with-google-sheets-memory-and-gemini-ai/) | Jakkrapat Ampring | 取得の4日前 | 署名を検証する（「Each delivery is authenticated against its original bytes.」）。履歴をスプレッドシートに残す | 会話の記録用。分ける処理も検索もない。利用者の制限もない |
| [12680 LINE のレシートを GPT-4o-mini で Sheets へ](https://n8n.io/workflows/12680-track-receipt-expenses-via-line-with-openai-gpt-4o-mini-and-google-sheets/) | 藤田隼人 | 「9 months ago」 | LINE → LLM → Sheets の一本道 | 経費用。署名と利用者の制限は書かれていない |

n8n 本体（[n8n-io/n8n](https://github.com/n8n-io/n8n)、★213,119、2026-12-05 更新）のライセンスは Sustainable Use License で、OSI の OSS ではない。[LICENSE.md](https://raw.githubusercontent.com/n8n-io/n8n/master/LICENSE.md) には「You may use or modify the software only for your own internal business purposes or for non-commercial or personal use. You may distribute the software or provide it to others only if you do so free of charge for non-commercial purposes.」とある。

- 代理店が自分で置くなら問題なし。
- 私たちが置いて有料で渡す形は、この条項に触れるおそれがある【曖昧】。
- クラウド版は [Starter 20€/mo（年払い）](https://n8n.io/pricing/)。月1万円には収まるが、テンプレートは全部手直しが要る。

---

## 2. 丸ごと: 自分で置く OSS の CRM

| 名前 | 星 | ライセンス（LICENSE で確認） | 最終更新 | LINE 連携 | 月1万円以内か |
|---|---|---|---|---|---|
| [Twenty](https://github.com/twentyhq/twenty) | 61,895 | 「mostly licensed under the GNU Affero General Public License v3.0 … Certain files are licensed under a commercial license」 | 2026-12-04 | 見つからない | 置き場所の費用しだい【曖昧】。LINE と AI の分類は自作になる |
| [EspoCRM](https://github.com/espocrm/espocrm) | 3,702 | AGPL-3.0 | 2026-12-04 | 見つからない | 同上 |
| [SuiteCRM](https://github.com/SuiteCRM/SuiteCRM) | 5,895 | AGPL-3.0 | 2026-12-01 | 見つからない | 同上 |
| [Krayin](https://github.com/krayin/laravel-crm) | 24,257 | MIT | 2026-12-03 | 見つからない | PHP＋MySQL のサーバーが要る【曖昧】 |
| [Frappe CRM](https://github.com/frappe/crm) | 4,076 | AGPL-3.0 | 2026-12-04 | 見つからない | 同上 |
| [Odoo](https://github.com/odoo/odoo) | 56,323 | 「Odoo is published under the GNU LESSER GENERAL PUBLIC LICENSE, Version 3」 | 2026-12-05 | 公式には無い | [料金表](https://www.odoo.com/ja_JP/pricing)では「シングルアプリ無料プラン $0 1つのアプリを無制限のユーザー数で」。ただし「外部API」が載っているのはカスタムプラン（$49/ユーザー/月）だけ。LINE からつなぐには外部 API が要るので、10人で月1万円を超える |
| [NocoDB](https://github.com/nocodb/nocodb) | 65,690 | Sustainable Use License（「Updated on: January 29, 2026」） | 2026-12-04 | なし | 社内で使うなら可。LINE と AI は自作 |
| [Baserow](https://github.com/baserow/baserow) | 6,434 | 本体は MIT Expat。premium と enterprise は別のライセンス | 2026-12-04 | なし | 同上 |
| [Dify](https://github.com/langgenius/dify) | 162,430 | Apache 2.0 を書き換えたもの（「you may not use the Dify source code to operate a multi-tenant environment」） | 2026-12-04 | コミュニティ製の [Line Bot プラグイン](https://marketplace.dify.ai/plugin/kevintsai/linebot)がある | 自分で置くと重い。台帳・権限・期限切れ一覧は自作【曖昧】 |

どの CRM も「LINE から社員が普通の文を送ると、AI が分けて記録する」機能を持っていない。置けばサーバー代と保守が増えるだけで、LINE と AI の部分は結局自分で作ることになる。

---

## 3. 丸ごと: 既製サービス

| 名前 | 10人の月額（公式の表から） | LINE | 合う所 | 合わない所 |
|---|---|---|---|---|
| [Zoho CRM](https://www.zoho.com/jp/crm/zohocrm-pricing.html) | 無料プランは「３ユーザーまで永久無料」。有料は「1,760円〜」/ユーザー → 10人で17,600円〜 | [LINE公式アカウントの連携](https://help.zoho.com/portal/ja/kb/crm-v2/connect-with-customers/business-messaging/articles/crm-v2-line%E5%85%AC%E5%BC%8F%E3%82%A2%E3%82%AB%E3%82%A6%E3%83%B3%E3%83%88%E3%81%AE%E9%80%A3%E6%90%BA)あり | 正式な LINE 連携 | 連携はお客様とのやり取り向け（「顧客からのメッセージによって開始」）。社員の報告を分ける機能ではない。予算を超える |
| [kintone](https://kintone.cybozu.co.jp/price/) | ライト「月額1,000円/1ユーザー」、最小「10ユーザー」 → 10,000円（税抜） | プラグインは別料金 | 台帳と一覧は得意 | ライトは「外部サービス連携、プラグインなどの拡張機能」が使えない（表の印は読み取れず、コースの説明からの推定【曖昧】）。スタンダードは1,800円×10＝18,000円で予算を超える |
| [eセールスマネージャー](https://www.e-sales.jp/price/) | ベーシック「3,500 円（税別）」/ユーザー（5名～30名）→ 35,000円 | 公式の料金ページに記載なし | SFA と AI のオプションがある | 予算を大きく超える |
| [LINE WORKS](https://line-works.com/pricing/) | フリー「会社が無料で30人まで利用できるプラン」 | 「LINEユーザーとのトーク」あり。「API利用」は「制限あり」 | 無料。ボットも作れる | 個人の LINE ではなく、別のアプリを入れる。日報の AI 分類は自作 |
| Mazrica Sales（旧 Senses） | 比較サイトでは Starter 6,500円/ユーザー、最低10ID（公式の料金ページは読めなかった【曖昧】） | 未確認 | 本格的な SFA | 予算を大きく超える |
| GENIEE SFA/CRM（旧ちきゅう） | 公式の料金ページは読めなかった（Vercel の確認で止まる） | 未確認 | [AI で入力する機能](https://chikyu.net/functions/artificial-intelligence/)の案内がある（検索の要約から） | 料金は【曖昧】 |

10人で月1万円以内に収まり、個人の LINE から社員の報告を AI で分けられるサービスは見つからなかった。

---

## 4. 機能ごとの部品（組み立てるとき）

### (a) Cloudflare Workers で LINE の受け口を作る（署名の検証つき）

- **公式の見本**: [Cloudflare＋HonoでMessaging APIのボットを動かしてみる](https://developers.line.biz/ja/tips/2026/10/01/messaging-api-bot-cloudflare-hono/)（LINE Developers、2026/10/01）。
  - 署名の検証まで入っている: `if (!signature || !validateSignature(body, c.env.CHANNEL_SECRET, signature)) { throw new HTTPException(401 …`
  - 「SDKの署名検証にはNode.jsのcryptoモジュールを使用するため…Node.jsの互換モードにします」（`nodejs_compat`）
  - 「Cloudflare Workersには無料枠があるため、今回の手順はすべて無料で試せます」
- **SDK**: [line/line-bot-sdk-nodejs](https://github.com/line/line-bot-sdk-nodejs)（★1,085、**Apache-2.0**、2026-12-04）。`validateSignature` は `createHmac` と `timingSafeEqual` で比べている（[validate-signature.ts](https://github.com/line/line-bot-sdk-nodejs/blob/master/lib/validate-signature.ts)）。
- **Hono**: [honojs/hono](https://github.com/honojs/hono)（★33,318、MIT、2026-12-04）。
- **Workers の無料枠**: [公式](https://developers.cloudflare.com/workers/platform/pricing/)に「Free 100,000 per day … 10 milliseconds of CPU time per invocation」。Claude の応答を待つ時間は CPU 時間に数えられない（「No charge for duration」）。
- **Apps Script を受け口にしない理由**: [Apps Script の Web アプリの説明](https://developers.google.com/apps-script/guides/web)にある `e` の中身は queryString / parameter / postData などで、ヘッダーが無い。`x-line-signature` を読めないため、署名の検証ができない。タイの mukcoop-linebot も代わりに「WEBHOOK_TOKEN」で守っている。
- **LINE の無料の通数**: [公式](https://developers.line.biz/ja/docs/messaging-api/pricing/)では、無料プランは「200通」。「メッセージ通数としてカウントされない送信方法 応答メッセージ」とある。
  - 返事（応答）は何通でも無料。
  - 期限切れ一覧を毎朝こちらから送る（プッシュ）と通数に数える。10人×20日＝200通で上限に届く。一覧は「期限切れ」と送られたときに返す形にする。

### (b) 日付の正規化と構造化出力

- **[wanasit/chrono](https://github.com/wanasit/chrono)**（★5,305、MIT、2026-11-03）。README に「Chrono supports the following languages: … `ja`」。
  - 手元で chrono-node 2.10.3 を試した（基準日 2026-12-05 土）。
  - 読めた: 「来週火曜」→12/8、「12/10」→12/10。
  - 読めなかった: 「あさって」「月末」「3日後」「来月頭」「今週中」。
  - 間違えた: 「再来週月曜」→12/7（正しくは12/14）。「金曜」→12/4（過去の日になった）。
  - **このままでは足りない**。
- **この置き場所の `stock/minutes-maker/skills/writing-minutes/scripts/normalize_deadline.py`**（MIT、Python）。同じ語で試した結果:
  - 来週火曜→12-08、再来週月曜→12-14、あさって→12-07、月末→12-31、3日後→12-08、金曜→12-11、明日15時→12-06 15:00。
  - 来月頭→「推定」（needs_check）、今週中→「過去の日付」（needs_check）。
  - **全部読めて、推定と要確認の印も付く**。Workers は JS なので、移植するか Python Workers で動かす必要がある【曖昧】。
- **Claude の構造化出力**: [公式](https://docs.claude.com/en/docs/build-with-claude/structured-outputs)に「Structured outputs guarantee schema-compliant responses through constrained decoding」「Always valid: No JSON parsing errors」。
  - 渡し方は `output_config.format`（`type: "json_schema"`）。
  - 顧客・やったこと・次の予定・日付の原文を LLM に取り出させ、日付は上の決まった計算で直すのが固い。
- **料金**: [公式](https://docs.claude.com/en/docs/about-claude/pricing)では Claude Haiku 5.5 が入力「$0.10 / MTok」、出力「$0.50 / MTok」。
  - 10人×1日5件×22日＝1,100件、1件あたり入力2千・出力3百トークンと見積もると、約 $0.39 ≒ 60円/月【見積もり】。

### (c) Google スプレッドシートを台帳にする

- **[theoephraim/node-google-spreadsheet](https://github.com/theoephraim/node-google-spreadsheet)**（★2,493、MIT、2026-09-04）。
  - 依存は `ky` と `es-toolkit` だけ。
  - 認証に「Other (self-managed token)」がある。Workers で動くかは試していない【曖昧】。
- **[panva/jose](https://github.com/panva/jose)**（★7,910、MIT、2026-12-04）。「for Node.js, Browser, Cloudflare Workers」とあり、サービスアカウントの JWT を Workers で作れる。Sheets の REST は `fetch` で呼べる。
- **[tsndr/cloudflare-worker-jwt](https://github.com/tsndr/cloudflare-worker-jwt)**（★875、MIT、2026-12-03）は軽い代わりの候補。
- **見本**: csawai/calorie-tracker（上の表）が「Workers＋サービスアカウント＋Sheets API」の手順を README に書いている。ライセンスは【曖昧】なので、コードは写さない。

### (d) 人名・会社名の表記ゆれ

- **この置き場所の `stock/roster-cleaner/skills/cleaning-rosters/scripts/roster_core/normalize.py`**（MIT）。
  - 敬称の除去: `_HONORIFIC = re.compile(r"\s*(様|殿|さん|御中|先生)$")`
  - 社名の略しの直し: `LEGAL_FORMS`（「株」→「株式会社」など）
  - `fuzzy.py` に似た名前の比べもある。
  - Python なので、Workers に移植が要る。
- **[ikegami-yukino/jaconv](https://github.com/ikegami-yukino/jaconv)**（★349、MIT、Python）、**[kazuhikoarase/jaconv](https://github.com/kazuhikoarase/jaconv)**（★87、MIT、JS）。かなと全角・半角をそろえる。
- **[mziyut/itaiji-node](https://github.com/mziyut/itaiji-node)**（★3、MIT、2026-04-14）。異体字（髙→高など）を正字体にする。
- 「田中様は？」に答えるには、名寄せ（同じ人の判定）は LLM に任せず、正規化した名前で台帳を引いて候補を出すのがよい【設計の判断】。

### (e) 健康・医療の情報を見つける

- **法令の定義**（[個人情報保護委員会 ガイドライン通則編](https://www.ppc.go.jp/personalinfo/legal/guidelines_tsusoku/)）: 「『要配慮個人情報』とは、本人の人種、信条、社会的身分、病歴、…」。ほかに、健康診断等の結果、医師等による指導・診療・調剤が行われたことも含まれる。
- **[Microsoft Presidio](https://github.com/data-privacy-stack/presidio)**（★12,196、MIT、2026-11-28）。
  - [言語の説明](https://github.com/data-privacy-stack/presidio/blob/main/docs/analyzer/languages.md)に「In its default configuration, it contains recognizers and models for English.」「Each recognizer can support one language.」。
  - [対応する項目](https://microsoft.github.io/presidio/supported_entities/)に日本の節は無い。医療の項目は「MedicalNERRecognizer … Uses the blaze999/Medical-NER model」（英語のモデル【曖昧】）。
  - **日本語の健康の情報は、そのままでは見つけられない**。
- **[megagonlabs/ginza](https://github.com/megagonlabs/ginza)**（★880、MIT、2026-11-13）。固有表現は関根の拡張固有表現（189種）。病名の分類が出るかは確かめていない【曖昧】。Python で重く、Workers では動かない。
- **[NagaYu/sumi](https://github.com/NagaYu/sumi)**（★3、Apache-2.0、2026-10-17）。日本語の PII で、Presidio に差し込める。
  - 項目は「PERSON, LOCATION, PHONE_NUMBER, EMAIL_ADDRESS, DATE_TIME, CREDIT_CARD, plus JP_BANK_ACCOUNT…」で、**健康の情報は対象外**。
  - 「All training and evaluation data is synthetic」。
- **[baneido/jp-pii-detector](https://github.com/baneido/jp-pii-detector)**（★5、MIT、2026-12-05）。マイナンバーや電話番号などを、コミットの前に見つける道具。**健康の情報は対象外**。
- **万病辞書（MANBYO、英語名 J-MeDic）**（[NAIST](https://sociocom.naist.jp/manbyou-dic/)）。
  - ライセンス: 「クリエイティブ・コモンズ 表示 4.0 国際 ライセンス」（CC BY 4.0。商用可、表示が要る）。
  - 最新版: 「MANBYO_202106 (updated: 2021/06/02)」
  - 同じページに「オープンソース（商用利用可能）な医療辞書として、『JMED-DICT mini』のご利用を検討ください」。ただし JMED-DICT mini のライセンス本文は見つからなかった【曖昧】。
- **使い方の案**: 健康の情報を見つける既製品は無い。
  - (1) 分ける LLM の出力に「健康の情報を含むか」の項目を入れ、含むときは記録せずに書き直しを頼む。
  - (2) 万病辞書の病名と、「入院・通院・手術・持病・服薬・診断」などの語の一覧で、もう一度確かめる。
  - 2つを重ねる【設計の判断】。

---

## 読んだ URL

- https://github.com/hallowsman1976/mukcoop-linebot（README を raw で）
- https://github.com/sales966/line-oa-crm（README を raw で）
- https://github.com/hideh1209/nippo-bot ／ https://github.com/oniyanma1211-ai/line-excel-bot ／ https://github.com/yakinorinori/line_bot_sales_report（ファイル一覧だけ）
- https://github.com/csawai/calorie-tracker（README を raw で。LICENSE は 404）
- https://n8n.io/workflows/13531 ／ https://n8n.io/workflows/3600-line-chatbot-with-google-sheets-memory-and-gemini-ai/ ／ https://n8n.io/workflows/12680-track-receipt-expenses-via-line-with-openai-gpt-4o-mini-and-google-sheets/
- https://n8n.io/pricing/ ／ https://raw.githubusercontent.com/n8n-io/n8n/master/LICENSE.md
- twenty・odoo・nocodb・baserow・dify の LICENSE（raw）
- https://www.odoo.com/ja_JP/pricing
- https://www.zoho.com/jp/crm/zohocrm-pricing.html ／ Zoho の LINE 連携ヘルプ
- https://kintone.cybozu.co.jp/price/ ／ https://line-works.com/pricing/ ／ https://www.e-sales.jp/price/
- https://developers.line.biz/ja/tips/2026/10/01/messaging-api-bot-cloudflare-hono/
- https://developers.line.biz/ja/docs/messaging-api/pricing/
- https://raw.githubusercontent.com/line/line-bot-sdk-nodejs/master/lib/validate-signature.ts
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.google.com/apps-script/guides/web
- https://docs.claude.com/en/docs/about-claude/pricing ／ https://docs.claude.com/en/docs/build-with-claude/structured-outputs
- chrono の README（raw）と、chrono-node 2.10.3 を手元で試した結果
- node-google-spreadsheet の README・package.json・認証の説明（raw）
- presidio の docs/analyzer/languages.md（raw）／ https://microsoft.github.io/presidio/supported_entities/
- ginza の README（raw）／ sumi・jp-pii-detector の README（raw）
- https://sociocom.naist.jp/manbyou-dic/
- https://www.ppc.go.jp/personalinfo/legal/guidelines_tsusoku/
- この置き場所の stock/minutes-maker（normalize_deadline.py を実行）、stock/roster-cleaner（normalize.py）

## 読めなかった URL

- https://chikyu.net/price/（Vercel のセキュリティ確認「コード 21」。Playwright でも、WebFetch でも 429）
- https://senses.mazrica.com/price ほか、Mazrica の料金ページ（同じ確認で止まる、または 404）。料金は比較サイトの要約だけ【曖昧】
- https://microsoft.github.io/presidio/analyzer/languages/（404。GitHub の元の文書で代わりに読んだ）
- https://sociocom.naist.jp/j-medic/（404。万病辞書のページが同じものと確認）
- `gh api repos/...`（このセッションでは GitHub API で個別のリポジトリを開けない。raw.githubusercontent.com と検索で代わりに読んだ）
- JMED-DICT mini のライセンス本文（見つからない）
