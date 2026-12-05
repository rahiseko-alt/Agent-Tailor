#!/bin/sh
# 入金消込・名寄せのテストを1回で流す: sh check.sh（合格なら終了コード 0）
# 手元に何も入っていない状態からでも通るように、依存の導入から行う。
set -u
cd "$(dirname "$0")" || exit 1
npm ci --silent && npm run build -w @payment-matching/shared && npm test
