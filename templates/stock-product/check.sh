#!/bin/sh
# {{表示名}}のテストを1回で流す: sh check.sh（合格なら終了コード 0）
# ひな形のままでは必ず落ちる。テストを書いたら、下の2行を消して、テストを流す命令に書き換える。
# 例（Python）: PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests
# 例（Node）:   npm ci --silent && npm test
set -u
cd "$(dirname "$0")" || exit 1
echo "まだテストがありません。tests/ にテストを書き、check.sh をテストを流す命令に書き換えてください。" >&2
exit 1
