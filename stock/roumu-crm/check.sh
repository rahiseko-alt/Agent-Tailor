#!/bin/sh
# 労務管理CRMの計算のテストを1回で流す: sh check.sh（合格なら終了コード 0）
# 画面まで動かす確認は sh integration-test.sh（Docker が要る。数十分かかる）
set -u
cd "$(dirname "$0")" || exit 1
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests
