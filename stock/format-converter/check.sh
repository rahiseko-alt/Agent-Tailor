#!/bin/sh
# 形式変換のテストを1回で流す: sh check.sh（合格なら終了コード 0）
# 手元に何も入っていない状態からでも通るように、依存の導入から行う。
set -u
cd "$(dirname "$0")" || exit 1
npm ci --silent && npm run build -w @format-converter/shared && npm test
