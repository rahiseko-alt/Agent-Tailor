#!/bin/sh
# 労務管理CRM を Docker で起動し、見本（架空）を入れて結果を確かめる: sh integration-test.sh
# 本番とぶつからないよう、別の名前（roumu-crm-test）と別の口（18080）で動かし、終わったら消す。
# 残して画面を見たいときは KEEP=1 sh integration-test.sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
# 終わりにデータごと消すため、名前は必ず -test で終わるものにする（本番を消さない）
export ROUMU_PROJECT="${ROUMU_TEST_PROJECT:-roumu-crm-test}" ROUMU_PORT="${ROUMU_TEST_PORT:-18080}"
case $ROUMU_PROJECT in *-test) ;; *) echo "試しの名前は -test で終わるものにしてください: $ROUMU_PROJECT" >&2; exit 2 ;; esac
export ROUMU_HOME="$(mktemp -d)"
cookie="$ROUMU_HOME/cookie" body="$ROUMU_HOME/login.json"
compose="docker compose -p $ROUMU_PROJECT -f $here/docker/compose.yaml"
cleanup() {
  [ "${KEEP:-0}" = 1 ] && { echo "残しました。パスワード: $ROUMU_HOME/secrets"; return; }
  if [ -s "$ROUMU_HOME/secrets" ]; then set -a; . "$ROUMU_HOME/secrets"; set +a; fi
  $compose down -v >/dev/null 2>&1 || true
  rm -rf "$ROUMU_HOME"
}
trap cleanup EXIT
sh "$here/setup.sh"
set -a; . "$ROUMU_HOME/secrets"; set +a
sh "$here/setup.sh" demo
$compose exec -T backend bench --site frontend execute roumu_jp.selftest.run
(umask 077; printf '{"usr":"Administrator","pwd":"%s"}' "$ADMIN_PASSWORD" > "$body")
code=$(curl -s -o /dev/null -w '%{http_code}' -c "$cookie" -X POST "http://localhost:$ROUMU_PORT/api/method/login" \
  -H 'Content-Type: application/json' --data-binary "@$body")
[ "$code" = 200 ] && echo "ok   ログインできる" || { echo "FAIL ログイン（$code）"; exit 1; }
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$cookie" "http://localhost:$ROUMU_PORT/desk/roumu")
[ "$code" = 200 ] && echo "ok   ホームが開く" || { echo "FAIL ホーム（$code）"; exit 1; }
echo "画面まで、すべて合格"
