#!/bin/sh
# 発信の下書き準備のテストを1回で流す: sh check.sh（合格なら終了コード 0）
# 手元に何も入っていない状態からでも通るように、依存の導入から始める。
set -e
cd "$(dirname "$0")"
cleanup() {
  rm -rf node_modules shared/node_modules server/node_modules dashboard/node_modules
  rm -rf shared/dist server/dist dashboard/dist
}
trap cleanup 0
npm install --no-audit --no-fund
npm run build -w @content-planner/shared
npm test
