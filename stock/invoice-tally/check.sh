#!/bin/sh
# 請求書・領収書まとめのテストを1回で流す: sh check.sh（合格なら終了コード 0）
set -u
cd "$(dirname "$0")" || exit 1
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests
