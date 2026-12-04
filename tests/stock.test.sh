#!/bin/sh
# ストック製品（stock/<製品名>/）をまとめて検査する。手で流す: sh tests/stock.test.sh
# すべての製品で、必ず入れるもの（AGENTS.md「目的」）とその製品のテスト（check.sh）を確かめる。
# Claude の拡張機能の形の製品（.claude-plugin/plugin.json がある）は、追加の検査・公式の検査・目録も確かめる。
set -u
root=$(cd "$(dirname "$0")/.." && pwd)
checker="$root/plugins/agent-tailor/skills/make-sellable-agent/scripts/check-extra.sh"
fail=0
found=0
ok() { echo "ok   $1"; }
ng() { echo "FAIL $1"; fail=1; }
for d in "$root"/stock/*/; do
  [ -d "$d" ] || continue
  found=1
  d=${d%/}
  name=$(basename "$d")
  printf '%s' "$name" | grep -Eq '^[a-z0-9]+(-[a-z0-9]+)*$' && ok "$name: フォルダ名" \
    || ng "$name: フォルダ名は英小文字・数字・ハイフンだけにしてください"
  for f in README.md 操作フロー.md check.sh; do
    [ -s "$d/$f" ] && ok "$name: $f がある" || ng "$name: $f がありません"
  done
  if find "$d/evidence" -maxdepth 1 -type f \( -iname '*.png' -o -iname '*.jpg' -o -iname '*.jpeg' \) 2>/dev/null | grep -q .; then
    ok "$name: 実画面の証拠画像がある"
  else
    ng "$name: evidence/ に実画面の証拠画像（PNG か JPEG）がありません"
  fi
  if [ -n "$(find "$d" \( -name node_modules -o -name dist -o -name .env -o -name '.env.*' \) -print -quit)" ]; then
    ng "$name: 入れてはいけないもの（node_modules・dist・.env）があります"
  else
    ok "$name: 入れてはいけないものは無い"
  fi
  if [ -s "$d/check.sh" ]; then
    if (cd "$d" && PYTHONDONTWRITEBYTECODE=1 sh check.sh >/dev/null 2>&1); then ok "$name: その製品のテスト"
    else ng "$name: その製品のテスト（cd stock/$name && sh check.sh）"; fi
  fi
  find "$d" -name __pycache__ -prune -exec rm -rf {} + 2>/dev/null
  [ -f "$d/.claude-plugin/plugin.json" ] || continue
  sh "$checker" "$d" >/dev/null 2>&1 && ok "$name: 追加の検査" || ng "$name: 追加の検査（sh $checker stock/$name）"
  if command -v claude >/dev/null 2>&1; then
    claude plugin validate --profile directory --strict "$d" >/dev/null 2>&1 && ok "$name: 公式の検査" \
      || ng "$name: 公式の検査（claude plugin validate --profile directory --strict stock/$name）"
  fi
  grep -q "\"source\": *\"./stock/$name\"" "$root/.claude-plugin/marketplace.json" && ok "$name: 目録に載っている" \
    || ng "$name: 目録（.claude-plugin/marketplace.json）に載っていません"
done
[ $found = 1 ] || ng "ストック製品がありません"
[ $fail = 0 ] && echo "すべて合格"
exit $fail
