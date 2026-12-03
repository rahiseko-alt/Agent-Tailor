# プライバシーについて（Privacy）

「請求書・領収書まとめ」（invoice-tally）は、それ自体では情報を集めず、保存せず、どこにも送りません。

- **読むもの**: 利用者が指定したファイルとフォルダの中の書類（請求書・領収書・レシート）だけです。Google ドライブを勝手に検索しません。
- **作るもの**: 利用者の作業フォルダの中の記録（JSON）と表（CSV）、それに利用者が了承したときだけ、指定された Google ドライブのフォルダに作る表です。
  ファイルの削除・移動・共有・上書きはしません。
- **Google ドライブ**: Google の公式の接続（`https://drivemcp.googleapis.com/mcp/v1`）を通して、利用者自身のアカウントで読み書きします。
  接続は、Claude の接続設定から利用者がサインインしたときだけ使われます。この接続には Google のプライバシーポリシーが適用されます:
  https://policies.google.com/privacy
- **計算**: 検算と集計は、同梱の Python スクリプトが利用者のパソコン（または Claude の作業環境）の中だけで行います。通信はしません。
- **Claude**: 書類の読み取りは、利用者が使っている Claude が行います。Anthropic のプライバシーポリシーが適用されます:
  https://www.anthropic.com/legal/privacy
- **国税庁の公表サイト**: 登録番号の登録状況を見るためのリンクを表示するだけです。自動では開きません。
  利用者がリンクを開いたときは、国税庁の個人情報保護方針が適用されます: https://www.invoice-kohyo.nta.go.jp/privacy-policy.html

In short: this plugin collects, stores, and sends no data by itself. It reads only the files and folders you name,
writes tables only in your working folder or, after you agree, in the Google Drive folder you name, and never deletes,
moves, shares, or overwrites files.
