#!/bin/sh
# この製品のテストを1回で流す。合格なら終了コード 0。
set -e
cd "$(dirname "$0")"
cleanup() {
  rm -rf node_modules shared/node_modules server/node_modules dashboard/node_modules
  rm -rf shared/dist server/dist dashboard/dist
}
trap cleanup 0
npm install --no-audit --no-fund
npm run build -w @expense-tailor/shared
npm run test
