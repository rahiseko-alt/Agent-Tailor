# 営業台帳のまとめ（eigyo-daicho-matome）

This plugin reads the sales ledger spreadsheet in Google Drive and summarizes weekly activity, overdue tasks and customer history, and measures misreadings for improvement. It never edits the ledger.

LINE で営業が送った報告がたまる Google スプレッドシート「営業台帳」を、Claude が読んでまとめるプラグインです。社長や管理する方が、スマホの Claude アプリから「今週の営業の動きは？」「田中様の経緯は？」「期限切れは？」と聞くと、台帳を読んで答えます。台帳は書きかえません。

## 使い方

スマホでも、パソコンでも、Claude のアプリで次のように話しかけます。
Claude は台帳を開き、取り消しの行を除いて数え、結果を短くまとめて返します。


- 「今週の営業の動きをまとめて」「期限切れは？」「田中様の経緯を教えて」「青木さんの担当分を引き継ぎ用にまとめて」「止まっている顧客は？」「今月の振り返りをして」（取り消しと要確認の割合、読み違いの例、直し方を1つ）

## Google Drive への接続

Claude の設定の「接続」で Google Drive にサインインしてください。読むのは、利用者が指定した「営業台帳」のファイルだけです。

## どんなデータをどこへ送るか

台帳の中身は Google Drive から Claude に読み込まれ、まとめに使われます。このプラグイン自身は何も集めず、どこにも送りません。

## 入れ方

```
/plugin install eigyo-daicho-matome --marketplace <納品先の目録>
```

## Privacy

[PRIVACY.md](PRIVACY.md) を見てください。
