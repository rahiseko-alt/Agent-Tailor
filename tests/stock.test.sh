#!/bin/sh
# ストック製品（stock/<製品名>/）をまとめて検査する。手で流す: sh tests/stock.test.sh
# 製品ごとに、スクリプトの検査・追加の検査・公式の検査（claude があるときだけ）を流す。
set -u
root=$(cd "$(dirname "$0")/.." && pwd)
checker="$root/plugins/agent-tailor/skills/make-sellable-agent/scripts/check-extra.sh"
fail=0
found=0
for d in "$root"/stock/*/; do
  [ -f "$d.claude-plugin/plugin.json" ] || continue
  found=1
  name=$(basename "$d")
  if [ -d "$d/tests" ]; then
    if (cd "$d" && python3 -m unittest discover -s tests >/dev/null 2>&1); then echo "ok   $name: スクリプトの検査"
    else echo "FAIL $name: スクリプトの検査（cd stock/$name && python3 -m unittest discover -s tests -v）"; fail=1; fi
  else
    echo "FAIL $name: tests/ がありません"; fail=1
  fi
  if sh "$checker" "$d" >/dev/null 2>&1; then echo "ok   $name: 追加の検査"
  else echo "FAIL $name: 追加の検査（sh $checker stock/$name）"; fail=1; fi
  if command -v claude >/dev/null 2>&1; then
    if claude plugin validate --profile directory --strict "$d" >/dev/null 2>&1; then echo "ok   $name: 公式の検査"
    else echo "FAIL $name: 公式の検査（claude plugin validate --profile directory --strict stock/$name）"; fail=1; fi
  fi
  if grep -q "\"source\": *\"./stock/$name\"" "$root/.claude-plugin/marketplace.json"; then echo "ok   $name: 目録に載っている"
  else echo "FAIL $name: 目録（.claude-plugin/marketplace.json）に載っていません"; fail=1; fi
done
[ $found = 1 ] || { echo "FAIL ストック製品がありません"; fail=1; }
[ $fail = 0 ] && echo "すべて合格"
exit $fail
