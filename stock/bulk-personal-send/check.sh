#!/bin/sh
# 個別一括送信の準備のテストを1回で流す: sh check.sh（合格なら終了コード 0）
# 手元に何も入っていない状態からでも通るように、依存の導入から行う。
set -u
cd "$(dirname "$0")" || exit 1
npm ci --silent && npm run build -w @bulk-personal-send/shared && npm test
