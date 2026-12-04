#!/bin/sh
# 労務管理CRM を1行で起動する: sh setup.sh
#   sh setup.sh demo    見本（すべて架空）を入れる
#   sh setup.sh stop    止める（データは残る。また動かすときは sh setup.sh）
#   sh setup.sh remove  データごと消す（確かめてから消す。元に戻せない）
# 要るもの: Docker（Docker Desktop など）。初回は組み立てに 15〜30 分ほどかかる。
# パスワードはその場で作り、このフォルダの外（~/.roumu-crm/secrets）に保存する。
set -eu
here=$(cd "$(dirname "$0")" && pwd)
conf="${ROUMU_HOME:-$HOME/.roumu-crm}"
secrets="$conf/secrets"
image="${ROUMU_IMAGE:-roumu-crm:1.0.0}"
port="${ROUMU_PORT:-8080}"
project="${ROUMU_PROJECT:-roumu-crm}"
command -v docker >/dev/null 2>&1 || { echo "Docker が見つかりません。Docker Desktop を入れてから、もう一度 sh setup.sh を打ってください。" >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker が動いていません。Docker Desktop を起動してから、もう一度打ってください。" >&2; exit 1; }
mkdir -p "$conf" && chmod 700 "$conf"
if [ ! -s "$secrets" ]; then
  umask 077
  gen() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 20; }
  printf 'ADMIN_PASSWORD=%s\nDB_ROOT_PASSWORD=%s\n' "$(gen)" "$(gen)" > "$secrets"
fi
set -a; . "$secrets"; set +a
export ROUMU_IMAGE="$image" ROUMU_PORT="$port" OFFICE_NAME="${OFFICE_NAME:-社労士事務所}"
compose="docker compose -p $project -f $here/docker/compose.yaml"
case "${1:-start}" in
  start) ;;
  demo) $compose exec -T backend bench --site frontend execute roumu_jp.demo.load; exit ;;
  stop) $compose stop; echo "止めました。また動かすときは sh setup.sh"; exit ;;
  remove)
    printf '労務管理CRM（%s）のデータをすべて消します。元に戻せません。消すなら「消す」と打ってください: ' "$project"
    read -r ans
    [ "$ans" = 消す ] || { echo "やめました。"; exit 1; }
    $compose down -v; echo "消しました。"; exit ;;
  *) echo "使い方: sh setup.sh [demo|stop|remove]" >&2; exit 2 ;;
esac
if [ "${ROUMU_SKIP_BUILD:-0}" != 1 ] && ! docker image inspect "$image" >/dev/null 2>&1; then
  echo "組み立てています（初回だけ。15〜30 分ほど）…"
  docker build ${ROUMU_BUILD_ARGS:-} -t "$image" -f "$here/docker/Dockerfile" "$here"
fi
$compose up -d
echo "最初の設定を待っています（初回は 5〜10 分ほど）…"
i=0
while :; do
  state=$(docker inspect -f '{{.State.Status}} {{.State.ExitCode}}' $project-create-site-1 2>/dev/null || echo "none 0")
  case $state in
    "exited 0") break ;;
    exited*) echo "最初の設定に失敗しました。次の記録を見てください: docker logs $project-create-site-1" >&2; exit 1 ;;
  esac
  i=$((i + 1)); [ $i -gt 180 ] && { echo "時間がかかりすぎています: docker logs $project-create-site-1" >&2; exit 1; }
  sleep 5
done
i=0
until curl -fsS -o /dev/null "http://localhost:$port/api/method/ping" 2>/dev/null; do
  i=$((i + 1)); [ $i -gt 100 ] && { echo "画面が開きません: $compose logs frontend" >&2; exit 1; }
  sleep 3
done
echo ""
echo "起動しました。ブラウザで開いてください: http://localhost:$port/desk/roumu"
echo "ログイン: Administrator"
echo "パスワード: $conf/secrets の ADMIN_PASSWORD"
echo "見本を入れる: sh setup.sh demo ／ 止める: sh setup.sh stop"
