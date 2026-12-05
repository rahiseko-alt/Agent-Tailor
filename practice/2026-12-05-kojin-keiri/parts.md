# 部品探し: 個人事業主（コンサル）の経理と確定申告

調べた日: 2026-12-05。調べ役の全文（引用つき）は会話の記録にある。料金は税抜。

## 丸ごと使える既存品
| 名前 | URL | 料金・ライセンス | 合う所 | 合わない所 | 採否 |
| --- | --- | --- | --- | --- | --- |
| freee会計 スタンダード | https://www.freee.co.jp/personal-business/accounting/pricing/ | 年23,760円 | 三菱UFJの口座とデビットの両方の自動取り込みを公式の一覧で確かめられた。Gmail の転送・公式アドオン、レシート撮影、科目の学習、スマホで e-Tax | PayPay は自動で取れない。期限を知らせるメールは確かめられず | 採用（土台） |
| freee会計 スターター | https://support.freee.co.jp/hc/ja/articles/213726523 | 年11,760円 | 同上 | レシートとメール転送が合わせて月5枚まで。放置せず全部入れるには足りない | 不採用 |
| マネーフォワード クラウド確定申告 パーソナルミニ | https://biz.moneyforward.com/tax_return/price/ | 年10,800円 | 最安。Gmail からの転送の取り込みを明記。API が追加料金なし | 三菱UFJのデビットに対応するか確かめられず。レシート月15件まで | 参考（安くしたいときの代案。契約前にデビットを問い合わせる） |
| やよいの青色申告 オンライン セルフ | https://www.yayoi-kk.co.jp/shinkoku/aoiroshinkoku/price/ | 初年度0円、以後年11,800円 | 初年度が無料 | デビットが対応の一覧に無い。本人からのメール転送が弱い。サポートなし | 不採用 |
| タックスナップ | https://apps.apple.com/jp/app/id6446676243 | わからない | QR 決済のスクショ読み取り、リマインド通知 | 公式サイトが読めず料金不明。解約の苦情が複数 | 不採用 |
| 税理士に記帳と申告を依頼 | https://www.freee.co.jp/kb/kb-kakuteishinkoku/cost | 年10万〜15万円（記帳と申告） | 本人は本当に何もしない | 費用がソフトの4〜6倍 | 参考（費用対効果の比べ先） |

## 機能ごとの部品
| 機能 | 名前 | URL | ライセンス | 最終更新 | 採否と理由 |
| --- | --- | --- | --- | --- | --- |
| 銀行とデビットの明細を取る | freee の口座・カードの同期 | https://support.freee.co.jp/hc/ja/articles/23682111519385 | freee の公式機能 | 2026-10 | 採用（三菱UFJ-VISAデビットが一覧にある） |
| メールの領収書を取る | Gmail の自動転送＋freee のファイルボックス | https://support.freee.co.jp/hc/ja/articles/203524410 | Google・freee の公式機能 | 2026 | 採用（設定だけで動く） |
| 現金のレシート | freee アプリのレシート撮影 | https://www.freee.co.jp/personal-business/accounting/pricing/ | freee の公式機能 | 2026 | 採用 |
| 科目を決める | freee の自動の推測と学習 | https://support.freee.co.jp/hc/ja/articles/202848350 | freee の公式機能 | 2026 | 採用 |
| PayPay の履歴を取る | PayPay アプリの CSV 書き出し | https://paypay.ne.jp/help/c0447/ | PayPay の公式機能 | 2026 | 採用（自動の手段は無い。月1回の書き出しが残る） |
| PayPay の CSV を取り込む | freee の明細ファイルのアップロード | https://support.freee.co.jp/hc/ja/articles/202847810 | freee の公式機能 | 2026 | 採用（PayPay の形のままで読めるかは試して確かめる） |
| 期限と月1回の催促のメール | Google Apps Script（GmailApp・時間のきっかけ） | https://developers.google.com/apps-script/reference/gmail/gmail-app | Google の無料枠 | 2026 | 採用（無料。1日100通まで） |
| 申告書と提出 | freee の申告書作成と電子申告アプリ | https://support.freee.co.jp/hc/ja/articles/15111535603865 | freee の公式機能 | 2026 | 採用（提出は本人がマイナンバーカードで） |
| 会計ソフトを外からつなぐ | freee API | https://developer.freee.co.jp/ | freee の公式 | 2026 | 不採用（今は要らない。PayPay を自動で入れたくなったら使う） |

## 組み立て図
```
三菱UFJの口座・Visa デビット → freee の同期（自動）
Gmail の領収書・請求書 → Gmail のフィルタで自動転送 → freee のファイルボックス
現金 → freee アプリでレシート撮影（本人）
PayPay → 月1回 アプリで CSV 書き出し → freee にアップロード（本人。催促メールで知らせる）
freee → 科目を推測。迷う支払いだけ本人が「仕事用か」を選ぶ
Apps Script → 月初に「今月やること」、2027-02〜03 に申告の期限を Gmail で知らせる
申告 → freee で作成 → 本人がスマホとマイナンバーカードで e-Tax
```

## 自作する部分
- 知らせのメール（Apps Script 約60行の見込み）。理由: 3社とも、期限と未処理を知らせるメールを公式で確かめられなかった。Google の無料の部品でつなぐ
- 設定の手順書（Gmail のフィルタ、freee の同期、アプリの入れ方）。理由: 本人が経理を知らないので、押す場所まで書いた手順が要る。処理ではない

## 計画との往復
- 丸ごとの既存品（freee スタンダード）でほぼ足りる。自作は知らせのメールだけにした
- 「本人は何もしない」は、PayPay だけ月1回の書き出しが残る。業務の支払いをデビットに寄せれば、この手間も減る（本人に提案する）
- 税理士でない者が本人の代わりに申告書を作る・具体的な税の相談に答えることは、無償でも禁止（国税庁 Q&A 問6-1）。道具を作って渡すのは問題ない（問6-3）。仕組みは本人が使う道具として作り、税の判断は freee と本人に任せる
- 2026年分を青色で出せるかは、事業を始めた日と届けを出したかで決まる。本人に確かめる
