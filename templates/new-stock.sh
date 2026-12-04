#!/bin/sh
# 新しいストック製品を、ひな形から始める。
# 使い方: sh templates/new-stock.sh <製品名> [表示名]
#   例:   sh templates/new-stock.sh expense-tally 経費まとめ
# 製品名は英小文字・数字・ハイフンだけ。stock/<製品名>/ ができる。すでにあれば何もしない。
set -u
here=$(cd "$(dirname "$0")" && pwd)
stock=${STOCK_DIR:-"$here/../stock"}
name=${1:-}
label=${2:-$name}
nl='
'
case $name in
  ''|-*|*-|*--*|*[!a-z0-9-]*)
    echo "製品名は英小文字・数字・ハイフンだけにしてください（例: expense-tally）。" >&2
    exit 2 ;;
esac
case $label in
  *[/\&\\]*|*"$nl"*|*'{{'*)
    echo "表示名に / & \\ {{ と改行は使えません。" >&2
    exit 2 ;;
esac
dest="$stock/$name"
if [ -e "$dest" ]; then
  echo "stock/$name はすでにあります。別の名前にしてください。" >&2
  exit 1
fi
mkdir -p "$stock" && cp -R "$here/stock-product" "$dest" || exit 1
for f in "$dest"/*.md "$dest"/*.sh "$dest"/evidence/*.md; do
  [ -f "$f" ] || continue
  if ! { sed -e "s/{{製品名}}/$name/g" -e "s/{{表示名}}/$label/g" "$f" > "$f.tmp" && mv "$f.tmp" "$f"; }; then
    rm -rf "$dest"
    echo "名前を入れられませんでした。stock/$name は作っていません。" >&2
    exit 1
  fi
done
echo "stock/$name を作りました。README.md・操作フロー.md・check.sh を書き、evidence/ に実画面の画像を置いてください。"
