# ストックの振り分けと、OSS へ載せ替える候補（2026-12-05）

前提（利用者の言葉を言い直したもの）: 私の仕事は判断。聞き取って要件を決め、ストックをそのまま使う／手を入れて使う／一から作るのどれかを選ぶ。作るときも直すときも、MIT などの OSS を組み立てるのが基本で、自分で書くのは OSS で足りない部品だけ。ストックはこの判断を速く確かにするためにある。

決めたこと: **載せ替えは顧客の案件で必要になったときだけ行う。** いまは候補を記録するだけ。審査で直した結果（自動テスト・境目の扱い・業務の決まり）は、土台を替えても持っていける。

ライセンスの確認は 2026-12-05 に researcher が LICENSE 本文と ecosyste.ms で行った。github.com の画面は開けず、一部は表示の確認だけ【曖昧】。

## 振り分け

| 製品 | 振り分け | 載せ替え・差し替えの候補（ライセンス） | 自作が妥当な部分 |
| --- | --- | --- | --- |
| roumu-crm | そのまま使える（すでに OSS の上） | Frappe HR・ERPNext（GPL-3.0）、Frappe Framework（MIT） | 日本の労務の決まり |
| schedule-coordinator | 載せ替えの候補（効果大） | Cal.diy（MIT）が候補日・予約・カレンダー連携のほぼ全部を持つ | 日本語の案内文 |
| roster-cleaner | 部品の差し替え候補 | Splink（MIT）で重複候補と突き合わせ、neologdn（Apache-2.0）・jaconv（MIT）で正規化 | 社名の（株）などの日本の決まり |
| minutes-maker | 部品の追加候補 | faster-whisper（MIT）で音声からの文字起こし、pyannote-audio（MIT、学習済みモデルの条件は要確認）で話者の分け | 議事録の型 |
| pdf-ledger | 部品の差し替え候補 | pdfplumber・Camelot（MIT、Python）。いまは pdfjs-dist（Apache-2.0）で読んでいる | 勘定科目の決め方 |
| format-converter | 部品の差し替え候補 | PapaParse（MIT）・encoding.js（MIT）で CSV と Shift_JIS、ExcelJS（MIT、2025-01 で更新が止まり気味）で .xlsx を直接読む | 変換ルールの保存 |
| invoice-tally | 部品の追加候補 | Docling（MIT）・pdfplumber（MIT）で PDF の読み取り | 登録番号・税額の検算 |
| expense-prep | **要対応**（ライセンス） | 読み取りに使う YomiToku は CC BY-NC-SA 4.0（非商用）。商用は許諾を受けるか PaddleOCR（Apache-2.0）に替える。README に注意を書いた | 勘定科目の提案 |
| quote-maker | そのまま使える＋部品の追加候補 | pdfmake（MIT）で見積書の PDF 出力（いまは画面のみ）。完成品の InvoiceShelf は AGPL-3.0 で方針に合わない | 状態の判定・不足の警告 |
| invoice-followup | そのまま使える | 送信はすでに Nodemailer（MIT-0） | 催促の段階と文面 |
| payment-matching | そのまま使える | 銀行コードに zengin-code（MIT） | 消込の照合（日本の明細に合う OSS が無い） |
| bulk-personal-send | そのまま使える | 送信を足すなら Nodemailer。listmonk は AGPL-3.0 | 対応表づくり |
| document-filer | そのまま使える（小さい事務所向け） | 大きくするなら Paperless-ngx（GPL-3.0）。PDF の前処理に Stirling-PDF（MIT、一部は別ライセンス） | 名前の付け直しの規則 |
| ec-inventory | そのまま使える（小規模向け） | 大きくするなら InvenTree・Medusa（MIT） | 楽天・Yahoo!・Amazon との連携 |
| content-planner | そのまま使える | 予約投稿を足すなら Mixpost Lite（MIT）。Postiz は AGPL-3.0 | 型による下書き |
| contract-checker | そのまま使える | AI に渡す前の伏せ字に Presidio（MIT） | 日本の契約の観点表 |
| tax-prep-checker | そのまま使える | 無し | 毎年の制度の変更 |

捨てるものは無い。重なりは2組ある: 「invoice-tally と expense-prep（書類の読み取り）」と「roster-cleaner と payment-matching（名前の表記ゆれ）」。案件で片方を直すときに、もう片方へ寄せるかを決める。

## 見積・請求の完成品 OSS について

見積・請求・一斉配信・SNS 予約の完成品の OSS は、ほとんどが AGPL・GPL・Elastic・BSL だった（Invoice Ninja は Elastic 2.0、Akaunting は BSL、InvoiceShelf と Crater は AGPL-3.0）。方針に沿うのは、MIT の部品を組んで業務の流れを自作する、いまの形。

## 根拠

- https://github.com/calcom/cal.diy/blob/main/LICENSE
- https://github.com/moj-analytical-services/splink
- https://github.com/SYSTRAN/faster-whisper
- https://github.com/jsvine/pdfplumber
- https://github.com/kotaro-kinoshita/yomitoku/blob/main/README.md
- https://github.com/PaddlePaddle/PaddleOCR
- https://github.com/bpampuch/pdfmake/blob/master/LICENSE
- https://github.com/nodemailer/nodemailer/blob/master/LICENSE
- https://github.com/invoiceninja/invoiceninja/blob/v5-stable/LICENSE
- https://github.com/akaunting/akaunting/blob/master/LICENSE.txt
- https://github.com/frappe/frappe/blob/develop/LICENSE
- https://github.com/frappe/hrms/blob/develop/license.txt
