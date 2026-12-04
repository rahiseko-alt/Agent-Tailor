#!/bin/sh
# 労務管理CRM を1行で起動する: sh setup.sh
#   sh setup.sh demo            見本（すべて架空）を入れる
#   sh setup.sh https [名前]     事務所の他のパソコンから HTTPS で開けるようにして起動する（名前は、このパソコンの IP か名前）
#   sh setup.sh https off       HTTPS の入口をやめる（このパソコンからだけ開ける形に戻す）
#   sh setup.sh cert            職員のパソコンに入れる証明書（ルート証明書）を取り出す
#   sh setup.sh backup          バックアップを取る（~/.roumu-crm/backups/<日時>/）
#   sh setup.sh restore <フォルダ>  バックアップから戻す（確かめてから戻す。今のデータは置き換わる）
#   sh setup.sh stop            止める（データは残る。また動かすときは sh setup.sh）
#   sh setup.sh remove          データごと消す（確かめてから消す。元に戻せない）
# 要るもの: Docker（Docker Desktop など）。初回は組み立てに 15〜30 分ほどかかる。
# パスワードはその場で作り、このフォルダの外（~/.roumu-crm/secrets）に保存する。
set -eu
here=$(cd "$(dirname "$0")" && pwd)
conf="${ROUMU_HOME:-$HOME/.roumu-crm}"
secrets="$conf/secrets"
https_conf="$conf/https-host"
image="${ROUMU_IMAGE:-roumu-crm:1.0.0}"
port="${ROUMU_PORT:-8080}"
https_port="${ROUMU_HTTPS_PORT:-8443}"
project="${ROUMU_PROJECT:-roumu-crm}"
command -v docker >/dev/null 2>&1 || { echo "Docker が見つかりません。Docker Desktop を入れてから、もう一度 sh setup.sh を打ってください。" >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker が動いていません。Docker Desktop を起動してから、もう一度打ってください。" >&2; exit 1; }
mkdir -p "$conf" && chmod 700 "$conf"
if [ ! -s "$secrets" ]; then
  (
    umask 077
    gen() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 20; }
    printf 'ADMIN_PASSWORD=%s\nDB_ROOT_PASSWORD=%s\n' "$(gen)" "$(gen)" > "$secrets"
  )
fi
set -a; . "$secrets"; set +a
export ROUMU_IMAGE="$image" ROUMU_PORT="$port" ROUMU_HTTPS_PORT="$https_port" OFFICE_NAME="${OFFICE_NAME:-社労士事務所}"
compose="docker compose -p $project -f $here/docker/compose.yaml"

# このパソコンの事務所の LAN での IP を探す（見つからなければ空）
detect_host() {
  ip=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)
  [ -n "$ip" ] || ip=$(hostname -I 2>/dev/null | awk '{print $1}' || true)
  printf '%s' "$ip"
}
# HTTPS の入口を使う設定なら、入口（caddy）を含めて動かす
use_https() {
  export ROUMU_HOST="$1" COMPOSE_PROFILES=https ROUMU_TRUST_PROXY=on ROUMU_REAL_IP_FROM=172.16.0.0/12
}
if [ -s "$https_conf" ]; then use_https "$(cat "$https_conf")"; fi

# 入口（backend）の中の場所と、このパソコンの場所を tar でやり取りする（持ち主と権限をくずさない）
backup() {
  stamp=$(date +%Y%m%d-%H%M%S)
  dest="$conf/backups/$stamp"
  tmp="/tmp/roumu-backup-$stamp"
  echo "バックアップを取っています…"
  $compose exec -T backend bench --site frontend backup --with-files --backup-path "$tmp" >/dev/null
  (umask 077; mkdir -p "$dest")
  $compose exec -T backend tar -C "$tmp" -cf - . | (umask 077; tar -C "$dest" -xf -)
  $compose exec -T backend rm -rf "$tmp"
  chmod -R go-rwx "$conf/backups"
  ls "$dest"/*-database.sql.gz >/dev/null 2>&1 || { echo "バックアップに失敗しました（データベースの写しがありません）: $dest" >&2; exit 1; }
  echo "バックアップを取りました: $dest"
  echo "中身は個人情報です。外付けのディスクなどに写すときは、鍵のかかる所に置いてください。"
}

restore() {
  src="${1:-}"
  [ -n "$src" ] && [ -d "$src" ] || { echo "戻すバックアップのフォルダを指定してください。例: sh setup.sh restore $conf/backups/20261204-090000" >&2; exit 2; }
  db=$(ls "$src"/*-database.sql.gz 2>/dev/null | tail -n 1)
  [ -n "$db" ] || { echo "このフォルダにデータベースの写し（…-database.sql.gz）がありません: $src" >&2; exit 2; }
  pub=$(ls "$src"/*-files.tar 2>/dev/null | grep -v private-files | tail -n 1 || true)
  priv=$(ls "$src"/*-private-files.tar 2>/dev/null | tail -n 1 || true)
  cfg=$(ls "$src"/*-site_config_backup.json 2>/dev/null | tail -n 1 || true)
  printf '労務管理CRM（%s）の今のデータを、%s の時点に置き換えます。その後に足したデータは消えます。戻すなら「戻す」と打ってください: ' "$project" "$(basename "$src")"
  read -r ans
  [ "$ans" = 戻す ] || { echo "やめました。"; exit 1; }
  tmp="/tmp/roumu-restore-$$"
  $compose exec -T backend mkdir -p "$tmp"
  tar -C "$src" -cf - . | $compose exec -T backend tar -C "$tmp" -xf -
  args="$tmp/$(basename "$db")"
  [ -n "$pub" ] && args="$args --with-public-files $tmp/$(basename "$pub")"
  [ -n "$priv" ] && args="$args --with-private-files $tmp/$(basename "$priv")"
  # 保存してあるパスワードなどを読めるよう、暗号の鍵をバックアップの時のものにそろえる
  if [ -n "$cfg" ]; then
    $compose exec -T backend sh -c "key=\$(jq -r '.encryption_key // empty' '$tmp/$(basename "$cfg")'); [ -z \"\$key\" ] || bench --site frontend set-config encryption_key \"\$key\" >/dev/null"
  fi
  echo "戻しています…"
  # root のパスワードは、この1回だけ渡す（動いている間の入れ物には持たせない）
  $compose exec -T -e DB_ROOT_PASSWORD backend sh -c "bench --site frontend restore $args --db-root-username root --db-root-password \"\$DB_ROOT_PASSWORD\"" \
    || { $compose exec -T backend rm -rf "$tmp"; echo "戻すのに失敗しました。" >&2; exit 1; }
  $compose exec -T backend rm -rf "$tmp"
  $compose exec -T backend bench --site frontend migrate >/dev/null
  $compose exec -T backend bench --site frontend clear-cache >/dev/null
  # 入れ物を立て直す（frontend は backend の場所を覚え直す）
  $compose restart backend queue-short queue-long scheduler websocket >/dev/null 2>&1
  $compose restart frontend >/dev/null 2>&1
  [ -z "${ROUMU_HOST:-}" ] || $compose restart caddy >/dev/null 2>&1
  echo "戻しました（$(basename "$src") の時点）。"
}

case "${1:-start}" in
  start) ;;
  demo) $compose exec -T backend bench --site frontend execute roumu_jp.demo.load; exit ;;
  https)
    case "${2:-}" in
      off)
        rm -f "$https_conf"
        COMPOSE_PROFILES=https $compose rm -sf caddy >/dev/null 2>&1 || true
        unset ROUMU_HOST COMPOSE_PROFILES ROUMU_TRUST_PROXY ROUMU_REAL_IP_FROM
        echo "HTTPS の入口をやめました。このパソコンからだけ開ける形で起動します。" ;;
      *)
        host="${2:-${ROUMU_HOST:-$(detect_host)}}"
        [ -n "$host" ] || { echo "このパソコンの IP がわかりませんでした。sh setup.sh https 192.168.1.10 のように IP を付けて打ってください。" >&2; exit 2; }
        case $host in *[!A-Za-z0-9.:-]*) echo "名前に使えない文字があります: $host" >&2; exit 2 ;; esac
        (umask 077; printf '%s\n' "$host" > "$https_conf")
        use_https "$host" ;;
    esac ;;
  cert)
    [ -n "${ROUMU_HOST:-}" ] || { echo "HTTPS の入口を使っていません。先に sh setup.sh https を打ってください。" >&2; exit 1; }
    out="$conf/roumu-crm-root.crt"
    i=0
    until $compose exec -T caddy test -s /data/caddy/pki/authorities/local/root.crt 2>/dev/null; do
      i=$((i + 1)); [ $i -gt 30 ] && { echo "証明書がまだできていません。sh setup.sh https で起動してから打ってください。" >&2; exit 1; }
      sleep 2
    done
    $compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > "$out"
    echo "職員のパソコンに入れる証明書を書き出しました: $out"
    echo "入れ方は README.md の「事務所の他のパソコンから使う」を見てください。"
    exit ;;
  backup) backup; exit ;;
  restore) restore "${2:-}"; exit ;;
  stop) COMPOSE_PROFILES=https $compose stop; echo "止めました。また動かすときは sh setup.sh"; exit ;;
  remove)
    printf '労務管理CRM（%s）のデータをすべて消します。元に戻せません。消すなら「消す」と打ってください: ' "$project"
    read -r ans
    [ "$ans" = 消す ] || { echo "やめました。"; exit 1; }
    COMPOSE_PROFILES=https $compose down -v; rm -f "$https_conf"
    echo "消しました。バックアップ（$conf/backups）は残っています。要らなければ、そのフォルダも消してください。"; exit ;;
  *) echo "使い方: sh setup.sh [demo|https|cert|backup|restore <フォルダ>|stop|remove]" >&2; exit 2 ;;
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
echo "起動しました。このパソコンのブラウザで開いてください: http://localhost:$port/desk/roumu"
if [ -n "${ROUMU_HOST:-}" ]; then
  echo "事務所の他のパソコンからは: https://$ROUMU_HOST:$https_port/desk/roumu"
  echo "（初めてのときは sh setup.sh cert で証明書を取り出し、職員のパソコンに入れてください）"
fi
echo "ログイン: Administrator"
echo "パスワード: $conf/secrets の ADMIN_PASSWORD"
echo "見本を入れる: sh setup.sh demo ／ バックアップ: sh setup.sh backup ／ 止める: sh setup.sh stop"
