# 仕様メモ: 名簿・表の整理（roster-cleaner）

2026-12-03。計画書 `docs/plans/2026-12-03-stock-first-three.md` のストック製品の1つ。

## 目的

小さな会社の非エンジニアが、顧客名簿・取引先一覧・会員名簿などの表を、頼むだけで整えられるようにする。

- 表記ゆれ（全角半角・空白・電話番号・郵便番号・社名の (株)・メール・住所・フリガナ）を1つの書き方にそろえる
- 重複の候補を、理由と確からしさを付けて見つける（消すかは利用者が決める）
- 2つの表を突き合わせ、両方にある／Aだけ／Bだけ／値が違う を出す

## 入力

- CSV（UTF-8・BOM付き UTF-8・Shift_JIS/CP932・UTF-16・EUC-JP を自動で見分ける。コンマ区切りとタブ区切り）
- Excel・Google スプレッドシートは、利用者が名前を挙げたものを、Claude が1シートずつ CSV にしてから使う
- Google Drive は、利用者が名前や URL で指定したファイルだけを読む（検索しない）
- 列の種類（氏名・社名・電話・郵便番号・メール・住所・カナ・番号・文字・そのまま）は、見出しから推し量り、利用者に確かめる

## 出力

すべて新しいファイル（BOM 付き UTF-8。頼まれれば Shift_JIS）。同じ名前があれば `(2)` を付け、上書きしない。

| すること | ファイル |
| --- | --- |
| 整える | `〇〇_整理済み.csv`（元と同じ列・行数）、`〇〇_変更記録.csv`（直したマスすべての変更前・変更後・直した内容）、`〇〇_要確認.csv` |
| 重複を探す | `〇〇_重複候補.csv`（グループ・確からしさ・行番号・理由・判断の空欄＋元の列） |
| 突き合わせる | `〇〇_と_〇〇_突合結果.csv`（状態・両方の行番号・違う項目・備考・両方の値） |
| 決めた行を除く | `〇〇_行を除いた版.csv`、`〇〇_除いた行.csv`（控え） |

## 守ること

- 元のファイルを書きかえない。直したマスはすべて変更記録に残す。
- 行を自動で消さない。重複は候補として出し、利用者が決めた行だけを除いた新しい版を作る。
- 自信を持って直せない値（内線つきの電話、7桁でない郵便番号、形の崩れたメール、海外の番号など）は元のまま残し、要確認に載せる。
- Drive は指定されたファイルだけを読む。検索しない。Drive にファイルを作る前に一度聞く。共有・移動・削除はしない。
- 名簿の中身を外へ送らない（住所の照合などの外部サービスを使わない）。
- 確実に同じ結果になるよう、計算・整形は Python 標準ライブラリだけのスクリプトで行う。Claude は手で値を書き換えない。

## 使う部品

確かめた日: 2026-12-03。ライセンスは各置き場所の LICENSE ファイルの中身を直接読んで確かめた（GitHub の API はこの環境から使えなかったため、raw.githubusercontent.com と PyPI の情報で確認）。

### 公式（Anthropic・Google）

| 機能 | 名前／URL | ライセンス | どうつなぐか | 採否と理由 |
| --- | --- | --- | --- | --- |
| Drive のファイルを読む・作る | Google Drive 公式 MCP `https://drivemcp.googleapis.com/mcp/v1` | Google の利用規約 | `.mcp.json`（Agent Tailor と同じ書き方） | 採用。作り方の決まり（標準で Drive につなぐ） |
| Excel の読み書き | anthropics/skills の xlsx https://github.com/anthropics/skills/tree/main/skills/xlsx | Apache-2.0（`skills/xlsx/LICENSE.txt`） | 同梱しない。Claude の環境にあれば、Excel → CSV の変換に使う（openpyxl） | 採用（つなぐだけ）。表計算の汎用の手順で、名簿の整え方は持たないため、本体は自作 |
| 突き合わせの分け方 | anthropics/knowledge-work-plugins の finance「reconciliation」 https://github.com/anthropics/knowledge-work-plugins/blob/main/finance/skills/reconciliation/SKILL.md | Apache-2.0（`LICENSE`） | 同梱しない | 不採用。会計の残高照合用で、名簿の突き合わせではない。「一致／片方だけ／差額を分類する」考え方だけ参考にした |
| データの確認 | 同 data プラグイン https://github.com/anthropics/knowledge-work-plugins/tree/main/data | Apache-2.0 | 同梱しない | 不採用。SQL・分析・可視化が中心で、表記ゆれ・重複の機能は無い |
| 作り方 | plugin-dev（skill-development・plugin-structure） https://github.com/anthropics/claude-plugins-official/tree/main/plugins/plugin-dev | — | 手順書として読んだ | 採用（作り方の土台） |

### OSS

| 機能 | 名前／URL | ライセンス | 採否と理由 |
| --- | --- | --- | --- |
| 電話番号の区切り方 | Google libphonenumber https://github.com/google/libphonenumber 、Python 版 python-phonenumbers https://github.com/daviddrysdale/python-phonenumbers | Apache-2.0（両方の `LICENSE`） | **一部を採用（印を付けて同梱）。** 日本の国内向けの書式8件（2.4KB）だけを `scripts/roster_core/jp_phone_formats.json` に抜き出し、Apache-2.0 の全文を `LICENSE-libphonenumber.txt` に置いた。パッケージ全体は入れない（地域データで 256KiB を超えるファイルがあり、入れる手間も増えるため）。python-phonenumbers 9.0.21 と30万件の番号で比べ、区切り方は全件一致（010 で始まる番号だけ、国際電話の頭の番号なので元のままにする） |
| 日本語の文字の正規化 | neologdn https://github.com/ikegami-yukino/neologdn | Apache-2.0（`LICENSE`） | 不採用（同梱しない）。C++/Cython の拡張で、入れるのに組み立てが要る。ハイフンの種類の統一・半角カナの全角化などの規則は参考にし、標準ライブラリの NFKC と小さな規則で同じことをした |
| 全角半角の変換 | mojimoji https://github.com/studio-ousia/mojimoji | Apache-2.0（`LICENSE`） | 不採用。Cython の拡張。NFKC で足りる |
| ひらがな・カタカナ・全角半角 | jaconv https://github.com/ikegami-yukino/jaconv | MIT（`LICENSE`） | 不採用。純 Python で同梱もできるが、使うのはひらがな↔カタカナだけで、文字コードの差（0x60）の20行で足りる。部品を増やさない方が保守しやすい |
| 住所の正規化 | normalize-japanese-addresses https://github.com/geolonia/normalize-japanese-addresses | MIT（`LICENSE.txt`） | 不採用。JavaScript（Node.js）で、住所の辞書をインターネットの API（geoloniamaps.com）から読む。名簿の住所を外へ送ることになり、「外へ送らない」に反する。今回は位置の確認をしない軽い正規化（数字・丁目・ハイフン・都道府県を除いた比べ方）にとどめた |
| あいまいな一致 | RapidFuzz https://github.com/rapidfuzz/RapidFuzz | MIT（`LICENSE`） | 不採用。C++ の拡張。標準の difflib と2文字の並びの索引で、5,000行の重複探しが約5秒で終わり足りる |
| 重複の判定（学習） | dedupe https://github.com/dedupeio/dedupe | MIT（`LICENSE`） | 不採用。機械学習で、学習のための対話と多くの依存が要る。小さな名簿には重い |
| 名寄せ | recordlinkage https://github.com/J535D165/recordlinkage | BSD-3-Clause（`LICENSE`） | 不採用。pandas などの依存が要る |
| CSV の道具 | csvkit https://github.com/wireservice/csvkit | MIT（`COPYING`） | 不採用。日本語の表記ゆれの機能が無く、標準の csv で足りる |
| 文字コードの判定 | chardet https://github.com/chardet/chardet | `LICENSE` は「Permission to use, copy, modify, and/or distribute…」の許諾文（0BSD 相当） | 不採用。日本の名簿で出る文字コードは限られ、厳密な読み込みを順に試す方法で足りる |
| 重複の見つけ方の考え方 | OpenRefine の clustering https://openrefine.org/docs/technical-reference/clustering-in-depth | — | 考え方だけ参考にした（「比べる形（キー）が同じ」と「似ている（距離が近い）」の2通り、比べる組を絞る blocking）。プログラムは使っていない |
| 文字・CSV・似ている度合い | Python 標準ライブラリ（unicodedata の NFKC、csv、difflib.SequenceMatcher） | PSF（Python に含まれる） | 採用。入れる手間が無く、どこでも同じ結果になる |

### 自作した部分と理由

- 列の種類ごとの直し方（社名の (株)→株式会社 と前株・後株の位置を守る、住所の「三丁目」→「3丁目」と地名の漢数字を守る、郵便番号、メール、異体字を同じに見る比べ方）: 外へ送らず・組み立て不要で、これらをまとめて行う MIT の純 Python の部品が見つからなかったため。
- 重複探し・突き合わせ・変更記録: 「行を消さない」「直したマスをすべて記録する」「元を書きかえない」を確実に守るため、標準ライブラリだけで書いた。

## 完成の条件

- `python3 -m unittest discover -s tests -v` がすべて合格（文字コード・各種類の直し方・重複・突き合わせ・空のファイル・列が無いとき・コマンドの終了コードと日本語の文）
- `claude plugin validate --profile directory --strict` に合格
- `check-extra.sh` に合格（bin/ 無し、256KiB 以下、文字のファイルだけ、Drive の接続あり）
- 見本の名簿（`tests/fixtures/`、架空の内容）で、整える→重複を探す→決めた行を除く→突き合わせる が通り、元のファイルが変わっていない
- 別の作業者のレビューで「不合格」が残っていない
