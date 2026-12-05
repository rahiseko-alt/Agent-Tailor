#!/bin/sh
# 受注前の契約チェックのテストを1回で流す: sh check.sh（合格なら終了コード 0）
# 手元に何も入っていない状態からでも通るように、依存の導入とビルドから始める。
set -eu
cd "$(dirname "$0")"
npm ci --silent
npm run build
npm test
