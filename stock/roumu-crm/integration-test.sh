#!/bin/sh
# 労務管理CRM を Docker で起動し、見本（架空）を入れて結果を確かめる: sh integration-test.sh
# HTTPS の入口・バックアップと戻すことも確かめる。
# 本番とぶつからないよう、別の名前（roumu-crm-test）と別の口（18080・18443）で動かし、終わったら消す。
# 残して画面を見たいときは KEEP=1 sh integration-test.sh
set -eu
here=$(cd "$(dirname "$0")" && pwd)
# 終わりにデータごと消すため、名前は必ず -test で終わるものにする（本番を消さない）
export ROUMU_PROJECT="${ROUMU_TEST_PROJECT:-roumu-crm-test}" ROUMU_PORT="${ROUMU_TEST_PORT:-18080}"
export ROUMU_HTTPS_PORT="${ROUMU_TEST_HTTPS_PORT:-18443}" ROUMU_HTTPS_BIND=127.0.0.1
case $ROUMU_PROJECT in *-test) ;; *) echo "試しの名前は -test で終わるものにしてください: $ROUMU_PROJECT" >&2; exit 2 ;; esac
export ROUMU_HOME="$(mktemp -d)"
cookie="$ROUMU_HOME/cookie" body="$ROUMU_HOME/login.json"
compose="docker compose -p $ROUMU_PROJECT -f $here/docker/compose.yaml"
cleanup() {
  [ "${KEEP:-0}" = 1 ] && { echo "残しました。パスワード: $ROUMU_HOME/secrets"; return; }
  if [ -s "$ROUMU_HOME/secrets" ]; then set -a; . "$ROUMU_HOME/secrets"; set +a; fi
  COMPOSE_PROFILES=https $compose down -v >/dev/null 2>&1 || true
  rm -rf "$ROUMU_HOME"
}
trap cleanup EXIT
fail() { echo "FAIL $1"; exit 1; }
sh "$here/setup.sh" https localhost
set -a; . "$ROUMU_HOME/secrets"; set +a
sh "$here/setup.sh" demo
$compose exec -T backend bench --site frontend execute roumu_jp.selftest.run
(umask 077; printf '{"usr":"Administrator","pwd":"%s"}' "$ADMIN_PASSWORD" > "$body")
base="http://localhost:$ROUMU_PORT"
code=$(curl -s -o /dev/null -w '%{http_code}' -c "$cookie" -X POST "$base/api/method/login" \
  -H 'Content-Type: application/json' --data-binary "@$body")
[ "$code" = 200 ] && echo "ok   ログインできる" || fail "ログイン（$code）"
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$cookie" "$base/desk/roumu")
[ "$code" = 200 ] && echo "ok   ホームが開く" || fail "ホーム（$code）"

# 動いている入れ物に、データベースの root のパスワードが渡っていない
for s in backend frontend queue-long queue-short scheduler websocket caddy; do
  ! $compose exec -T "$s" env 2>/dev/null | grep -q "$DB_ROOT_PASSWORD" || fail "$s に root のパスワードがある"
done
echo "ok   動いている入れ物に root のパスワードが無い"

# HTTPS の入口: 取り出したルート証明書で検証して開け、ログインできる
sh "$here/setup.sh" cert >/dev/null
ca="$ROUMU_HOME/roumu-crm-root.crt"
hbase="https://localhost:$ROUMU_HTTPS_PORT"
i=0
until curl -fsS --cacert "$ca" -o /dev/null "$hbase/api/method/ping" 2>/dev/null; do
  i=$((i + 1)); [ $i -gt 20 ] && fail "HTTPS で開けない"
  sleep 3
done
curl -fsS --cacert "$ca" "$hbase/api/method/ping" | grep -q pong && echo "ok   HTTPS で開ける（証明書を検証）" || fail "HTTPS の ping"
code=$(curl -s --cacert "$ca" -o /dev/null -w '%{http_code}' -c "$cookie.https" -X POST "$hbase/api/method/login" \
  -H 'Content-Type: application/json' --data-binary "@$body")
[ "$code" = 200 ] && echo "ok   HTTPS でログインできる" || fail "HTTPS のログイン（$code）"
grep -q sid "$cookie.https" || fail "HTTPS でログインの印が無い"
code=$(curl -s --cacert "$ca" -o /dev/null -w '%{http_code}' -b "$cookie.https" "$hbase/desk/roumu")
[ "$code" = 200 ] && echo "ok   HTTPS でホームが開く" || fail "HTTPS のホーム（$code）"

# バックアップと戻す: 印の記録を作る → バックアップ → 消す → 戻す → 記録がある
mark="roumu-backup-check-$$"
count() { $compose exec -T backend bench --site frontend execute frappe.db.count --args "[\"ToDo\", {\"description\": \"$mark\"}]" | tail -n 1 | grep -E '^[0-9]+$' || echo 0; }  # 0 件のときは何も出ない
$compose exec -T backend bench --site frontend execute frappe.client.insert --args "[{\"doctype\": \"ToDo\", \"description\": \"$mark\"}]" >/dev/null
[ "$(count)" = 1 ] || fail "印の記録が作れない"
sh "$here/setup.sh" backup
dir=$(ls -d "$ROUMU_HOME"/backups/* | tail -n 1)
$compose exec -T backend bench --site frontend execute frappe.db.delete --args "[\"ToDo\", {\"description\": \"$mark\"}]" >/dev/null || true
[ "$(count)" = 0 ] || fail "印の記録が消せない"
echo 戻す | sh "$here/setup.sh" restore "$dir"
i=0
until curl -fsS -o /dev/null "$base/api/method/ping" 2>/dev/null; do
  i=$((i + 1)); [ $i -gt 40 ] && fail "戻した後に開けない"
  sleep 3
done
got=$(count)
[ "$got" = 1 ] && echo "ok   バックアップから戻せる" || fail "戻した後に記録が無い（$got）"
code=$(curl -s --cacert "$ca" -o /dev/null -w '%{http_code}' -X POST "$hbase/api/method/login" \
  -H 'Content-Type: application/json' --data-binary "@$body")
[ "$code" = 200 ] && echo "ok   戻した後も HTTPS でログインできる" || fail "戻した後の HTTPS のログイン（$code）"
echo "画面まで、すべて合格"
