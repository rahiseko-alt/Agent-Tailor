# プライバシーについて（Privacy）

議事録メーカー（minutes-maker）は、それ自身では情報を集めず、保存せず、どこにも送りません。

- **手元のファイル**: 渡された文字起こし・メモを読み、議事録と宿題一覧を作業フォルダの中に書き出します。途中の読み取り結果も同じフォルダの `議事録/作業用/` に残します（不要になったら、ご自身で消してください）。
- **計算のスクリプト**: 読み取り・期限の日付への直し・CSV の作成は、同梱の Python のスクリプトがお使いの環境の中だけで行います。外への通信はしません。
- **Google Drive**: Claude の接続設定でサインインしたときだけ、Google の公式の接続口（`https://drivemcp.googleapis.com/mcp/v1`）を通して、あなたが名前や URL で指定したファイル・フォルダを読み、保存を頼まれたときは指定のフォルダに新しいファイルを作ります。作る前に必ず確かめます。名前だけを言われたときは、その名前で探し、名前が合うものだけを見ます（いくつも合えば、場所を見せて選んでもらいます）。それ以外の Drive の中は探さず、共有・送信・移動・削除はしません。この接続には Google のプライバシーポリシーが適用されます: https://policies.google.com/privacy
- **Drive に作ったファイルの写し**: Drive にファイルを作ったときは、同じ中身を作業フォルダの `docs/drive/<Drive のファイル名>/` にも残します（Drive 上の名前・ID・URL・目的・最後にそろえた日を書いた README.md 付き）。この写しは手元にだけあり、どこにも送りません。不要になったら、ご自身で消してください。
- **Claude**: 議事録の文章は、お使いの Claude（あなたのアカウント）が作ります。Anthropic のプライバシーポリシーが適用されます: https://www.anthropic.com/legal/privacy

会議の内容には個人の名前や社外秘の情報が含まれることがあります。共有の範囲は、あなたの判断で決めてください。

---

minutes-maker itself collects, stores, and sends no data. It reads the transcripts and notes you provide and writes minutes into your working folder. Its bundled Python scripts run only in your environment and make no network calls. With your sign-in, it reads only the Google Drive files and folders you name through Google's official connector and, when you ask, creates new files in the folder you name after confirming with you. When you give only a name, it searches for that name and looks only at items whose name matches; if several match, it shows where each one is and lets you choose. It does not look at anything else in your Drive, and it never shares, moves, or deletes your Drive files. When it creates a file in Drive, it also keeps a copy of the same content in your working folder under `docs/drive/<Drive file name>/`, with a README.md that records the Drive file name, ID, URL, purpose, and the date it was last synced; this copy stays on your machine and is not sent anywhere. Google's privacy policy applies to that connection: https://policies.google.com/privacy
