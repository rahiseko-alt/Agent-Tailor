# プライバシーについて（Privacy）

「名簿・表の整理」（roster-cleaner）は、それ自身では何も集めず、どこにも送りません。

- 名簿の整理・重複探し・突き合わせは、お使いのパソコン（または Claude が動いている場所）の中で、同梱の Python のスクリプトが行います。名簿の中身をこのプラグインの作り手や、ほかのサービスへ送ることはありません。
- 読むのは、あなたが名前や場所を指定したファイルだけです。書き出すのは新しいファイル（整理済みの表・変更記録・要確認の一覧・重複の候補・突き合わせの結果）だけで、元のファイルは書きかえません。
- Google Drive には、あなたが Claude の接続設定でサインインしたときだけ、Google の公式の接続口（`https://drivemcp.googleapis.com/mcp/v1`）でつながります。読むのは、あなたが指定したファイルだけです（Drive を検索しません）。Drive にファイルを作る前には必ず確かめ、ファイルの共有・移動・削除はしません。この接続には Google のプライバシーポリシーが当てはまります: https://policies.google.com/privacy
- 会話の中で Claude が名簿を読むときは、お使いの Claude のアカウントの決まり（Anthropic のプライバシーポリシー https://www.anthropic.com/legal/privacy ）が当てはまります。

English summary: This plugin collects and sends no data by itself. Its bundled Python scripts run locally on the files you name and only write new files. It reads only the Google Drive files you name through Google's official Drive connector after you sign in, asks before creating files in Drive, and never shares, moves, or deletes them.
