# プライバシーについて（Privacy）

「請求書・領収書まとめ」（invoice-tally）は、それ自体では情報を集めず、保存せず、どこにも送りません。

- **読むもの**: 利用者が指定したファイルとフォルダの中の書類（請求書・領収書・レシート）だけです。Google ドライブを勝手に検索しません。
  フォルダの中に下のフォルダがあるときは、読む前に聞きます。
- **作るもの**: 利用者の手元のフォルダ（Claude Code では今いるフォルダ、claude.ai と Cowork では出力のフォルダ）に、次のものを作ります。
  - `請求書まとめ/<日付>/` の中の記録（JSON）と表（CSV）
  - `請求書まとめ/改善の記録.md`（毎回の件数と検査の結果、利用者に直された読み取りの項目と読み違いの種類、次に気をつけること。
    取引先名・金額・ファイル名・登録番号など書類の中身は書きません）
  - `docs/drive/<ドライブ上のファイル名>/`（ドライブに作った・直したファイルと同じ中身の写しと、そのファイル名・ID・URL・目的・最後にそろえた日を書いた README.md）

  ドライブには、利用者が了承したときだけ、指定されたフォルダに表（と、望まれたときは改善の記録）を作ります。
  手元の写し（`docs/drive/`）にはドライブの表と同じ中身（取引先名・金額など）が入るので、手元のフォルダを人と共有するときは気をつけてください。
  ファイルの削除・移動・共有・上書きはしません。消し方は README の「データの保存と削除」に書いてあります。
- **Google ドライブ**: Google の公式の接続（`https://drivemcp.googleapis.com/mcp/v1`）を通して、利用者自身のアカウントで読み書きします。
  接続は、Claude の接続設定から利用者がサインインしたときだけ使われます。この接続には Google のプライバシーポリシーが適用されます:
  https://policies.google.com/privacy
- **計算**: 検算と集計は、同梱の Python スクリプトが利用者のパソコン（または Claude の作業環境）の中だけで行います。通信はしません。
- **Claude**: 書類の読み取りは、利用者が使っている Claude が行います。Anthropic のプライバシーポリシーが適用されます:
  https://www.anthropic.com/legal/privacy
- **国税庁の公表サイト**: 登録番号の登録状況を見るためのリンクを表示するだけです。自動では開きません。
  利用者がリンクを開いたときは、国税庁の個人情報保護方針が適用されます: https://www.invoice-kohyo.nta.go.jp/privacy-policy.html

In short: this plugin collects, stores, and sends no data by itself. It reads only the files and folders you name,
writes records, tables, an improvement log (`改善の記録.md`) and local copies of anything it puts on Drive (`docs/drive/`)
only in your working folder, creates files in the Google Drive folder you name only after you agree, and never deletes,
moves, shares, or overwrites files.
