#!/bin/sh
# 確定申告の準備チェックのテストを1回で流す: sh check.sh（合格なら終了コード 0）
# 手元に何も入っていない状態からでも通るように、部品の導入から始める。
set -eu
cd "$(dirname "$0")"
npm ci --silent
npm run build
npm test
