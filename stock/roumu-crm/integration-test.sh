#!/bin/sh
# 労務管理CRM を Docker で起動し、見本（架空）を入れて結果を確かめる: sh integration-test.sh
# HTTPS の入口・バックアップと戻すこと（壊れたバックアップで失敗したら元へ戻ることも）を確かめる。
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
count() { $compose exec -T backend bench --site frontend execute frappe.db.count --args "[\"ToDo\", {\"description\": \"${1:-$mark}\"}]" | tail -n 1 | grep -E '^[0-9]+$' || echo 0; }  # 0 件のときは何も出ない
add_mark() { $compose exec -T backend bench --site frontend execute frappe.client.insert --args "[{\"doctype\": \"ToDo\", \"description\": \"$1\"}]" >/dev/null; }
wait_ping() {
  i=0
  until curl -fsS -o /dev/null "$base/api/method/ping" 2>/dev/null; do
    i=$((i + 1)); [ $i -gt 40 ] && fail "戻した後に開けない"
    sleep 3
  done
}
add_mark "$mark"
[ "$(count)" = 1 ] || fail "印の記録が作れない"
sh "$here/setup.sh" backup
dir=$(ls -d "$ROUMU_HOME"/backups/* | tail -n 1)
$compose exec -T backend bench --site frontend execute frappe.db.delete --args "[\"ToDo\", {\"description\": \"$mark\"}]" >/dev/null || true
[ "$(count)" = 0 ] || fail "印の記録が消せない"
echo 戻す | sh "$here/setup.sh" restore "$dir"
wait_ping
got=$(count)
[ "$got" = 1 ] && echo "ok   バックアップから戻せる" || fail "戻した後に記録が無い（$got）"
ls "$ROUMU_HOME"/backups/*-before-restore/*-database.sql.gz >/dev/null 2>&1 && echo "ok   戻す前に今のデータを自動でバックアップする（データベースの写しがある）" || fail "戻す前のバックアップが無いか、中身が無い"

# 戻すのに失敗したら、置き換える前の状態に戻る: 途中で壊れる写しを作って戻す → 失敗を知らせ、直前の記録が残る
mark2="roumu-rollback-check-$$"
add_mark "$mark2"
bad="$ROUMU_HOME/broken-backup"
cp -R "$dir" "$bad"
sql=$(ls "$bad"/*-database.sql.gz)
gunzip -c "$sql" > "$bad/plain.sql"
{ head -n 50 "$bad/plain.sql"; echo "THIS IS NOT SQL;"; tail -n +51 "$bad/plain.sql"; } | gzip > "$sql"
rm -f "$bad/plain.sql"
if echo 戻す | sh "$here/setup.sh" restore "$bad" > "$ROUMU_HOME/restore.log" 2>&1; then
  fail "壊れたバックアップで「戻しました」になった"
fi
grep -q "置き換える前の状態に戻しました" "$ROUMU_HOME/restore.log" || { cat "$ROUMU_HOME/restore.log"; fail "失敗の後に元へ戻せていない"; }
wait_ping
[ "$(count "$mark2")" = 1 ] && [ "$(count)" = 1 ] && echo "ok   戻すのに失敗したら、置き換える前の状態に戻る" || fail "失敗の後に記録が無い"
code=$(curl -s --cacert "$ca" -o /dev/null -w '%{http_code}' -X POST "$hbase/api/method/login" \
  -H 'Content-Type: application/json' --data-binary "@$body")
[ "$code" = 200 ] && echo "ok   戻した後も HTTPS でログインできる" || fail "戻した後の HTTPS のログイン（$code）"

# 止めてある状態から新しい版に入れ替える（パソコンの再起動や sh setup.sh stop のあとを想定）:
# 入れ替える前にバックアップを取り、新しい版で動き、データが残る
sh "$here/setup.sh" stop >/dev/null
cur=$(docker inspect -f '{{.Config.Image}}' "$ROUMU_PROJECT-backend-1")
next="roumu-crm-update-test:$$"
docker tag "$cur" "$next"
ROUMU_IMAGE="$next" ROUMU_SKIP_BUILD=1 sh "$here/setup.sh" > "$ROUMU_HOME/update.log" 2>&1 || { cat "$ROUMU_HOME/update.log"; docker rmi "$next" >/dev/null 2>&1 || true; fail "止めてある状態から入れ替えられない"; }
upd=$(ls -d "$ROUMU_HOME"/backups/*-before-update 2>/dev/null | tail -n 1)
[ -n "$upd" ] && ls "$upd"/*-database.sql.gz >/dev/null 2>&1 && echo "ok   入れ替える前に、今のデータをバックアップする" || fail "入れ替える前のバックアップが無い"
[ "$(docker inspect -f '{{.Config.Image}}' "$ROUMU_PROJECT-backend-1")" = "$next" ] && echo "ok   入れ替えたあと新しい版で動く" || fail "新しい版で動いていない"
wait_ping
[ "$(count "$mark2")" = 1 ] && echo "ok   入れ替えてもデータが残る" || fail "入れ替えたあとに記録が無い"
# 試しの版の名前は、入れ物を消してから消す（データは終わりの片づけで消える）
[ "${KEEP:-0}" = 1 ] || { COMPOSE_PROFILES=https $compose down >/dev/null 2>&1; docker rmi "$next" >/dev/null 2>&1 || true; }
echo "画面まで、すべて合格"
