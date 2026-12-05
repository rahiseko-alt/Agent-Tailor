#!/bin/sh
# EC在庫・価格の一元管理のテストを1回で流す: sh check.sh（合格なら終了コード 0）
set -eu
cd "$(dirname "$0")"
npm ci --silent
npm test
