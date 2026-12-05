#!/bin/sh
# ストック製品（stock/<製品名>/）をまとめて検査する。手で流す: sh tests/stock.test.sh
# すべての製品で、必ず入れるもの（AGENTS.md「目的」）とその製品のテスト（check.sh）を確かめる。
# Claude の拡張機能の形の製品（.claude-plugin/plugin.json がある）は、追加の検査・公式の検査・目録も確かめる。
set -u
root=$(cd "$(dirname "$0")/.." && pwd)
checker="$root/plugins/agent-tailor/skills/make-sellable-agent/scripts/check-extra.sh"
fail=0
found=0
cache="$root/.cache/stock-pass"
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
  if grep -lE '【書く】|\{\{' "$d/README.md" "$d/操作フロー.md" 2>/dev/null | grep -q .; then
    ng "$name: ひな形の書きかけ（【書く】か {{ }}）が残っています"
  else
    ok "$name: ひな形の書きかけが無い"
  fi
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
    # 前回合格したときと中身が同じ製品は、テストを流し直さない（全部で10分を超えるため）。
    # 全部を流し直すときは STOCK_NO_CACHE=1。
    sum=$(cd "$d" && find . -type f -not -path '*/node_modules/*' -not -path '*/dist/*' -not -path '*/__pycache__/*' \
      -not -path './server/data/*' | LC_ALL=C sort | xargs -d '\n' sha256sum | sha256sum | cut -c1-64)
    stamp="$cache/$name"
    if [ "${STOCK_NO_CACHE:-0}" != 1 ] && [ -f "$stamp" ] && [ "$(cat "$stamp")" = "$sum" ]; then
      ok "$name: その製品のテスト（前回の合格から変わっていない）"
    elif (cd "$d" && PYTHONDONTWRITEBYTECODE=1 sh check.sh >/dev/null 2>&1); then
      ok "$name: その製品のテスト"; mkdir -p "$cache"; echo "$sum" > "$stamp"
    else
      rm -f "$stamp"; ng "$name: その製品のテスト（cd stock/$name && sh check.sh）"
    fi
  fi
  # テストが作った一時物（依存・ビルドの成果物）を片づける。残すと次の検査で「入れてはいけないもの」に当たる
  find "$d" \( -name __pycache__ -o -name node_modules -o -name dist \) -prune -exec rm -rf {} + 2>/dev/null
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
# ひな形（templates/）から始めた製品が、必ず入れるものをそろえ、テストを書くまで合格しないこと
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT INT TERM
if STOCK_DIR="$tmp" sh "$root/templates/new-stock.sh" sample-tool 見本 >/dev/null 2>&1; then
  t="$tmp/sample-tool"
  for f in README.md 操作フロー.md check.sh evidence/README.md; do
    [ -s "$t/$f" ] && ok "ひな形: $f がある" || ng "ひな形: $f がありません"
  done
  grep -q '【書く】' "$t/README.md" && ok "ひな形: 書きかけの印がある" || ng "ひな形: 書きかけの印がありません"
  grep -rq '{{' "$t" && ng "ひな形: 名前が入っていない所があります" || ok "ひな形: 名前が入る"
  grep -q 'sample-tool@rahiseko-tailor' "$t/README.md" && ok "ひな形: 入れ方に製品名が入る" || ng "ひな形: 入れ方に製品名が入りません"
  (cd "$t" && sh check.sh >/dev/null 2>&1) && ng "ひな形: テストが無いのに check.sh が合格します" || ok "ひな形: テストを書くまで check.sh は落ちる"
  STOCK_DIR="$tmp" sh "$root/templates/new-stock.sh" sample-tool >/dev/null 2>&1 && ng "ひな形: すでにある名前を断りません" || ok "ひな形: すでにある名前を断る"
else
  ng "ひな形: sh templates/new-stock.sh で作れません"
fi
for bad in Bad_Name -x x- a--b "a
b"; do
  STOCK_DIR="$tmp" sh "$root/templates/new-stock.sh" "$bad" >/dev/null 2>&1 && ng "ひな形: 悪い名前（$bad）を断りません" || ok "ひな形: 悪い名前を断る"
done
STOCK_DIR="$tmp" sh "$root/templates/new-stock.sh" good-name "a
b" >/dev/null 2>&1 && ng "ひな形: 改行のある表示名を断りません" || ok "ひな形: 改行のある表示名を断る"
[ -e "$tmp/good-name" ] && ng "ひな形: 断ったのにフォルダが残っています" || ok "ひな形: 断ったらフォルダを作らない"
rm -rf "$tmp"
[ $fail = 0 ] && echo "すべて合格"
exit $fail
