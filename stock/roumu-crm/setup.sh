#!/bin/sh
# 労務管理CRM を1行で起動する: sh setup.sh
#   sh setup.sh demo            見本（すべて架空）を入れる
#   sh setup.sh https [名前]     事務所の他のパソコンから HTTPS で開けるようにして起動する（名前は、このパソコンの IP か名前）
#   sh setup.sh https off       HTTPS の入口をやめる（このパソコンからだけ開ける形に戻す）
#   sh setup.sh cert            職員のパソコンに入れる証明書（ルート証明書）を取り出す
#   sh setup.sh backup          バックアップを取る（~/.roumu-crm/backups/<日時>/）
#   sh setup.sh restore <フォルダ>  バックアップから戻す（確かめてから戻す。戻す前に今のデータを自動でバックアップし、失敗したらそこへ戻す）
#   sh setup.sh stop            止める（データは残る。また動かすときは sh setup.sh）
#   sh setup.sh remove          データごと消す（確かめてから消す。元に戻せない）
# 新しい版に入れ替えるときも sh setup.sh を打つ。中身が変わっていれば自動で組み立て直し、
# 入れ替える前に今のデータをバックアップしてから、新しい版で動かす（データの形の更新 migrate も自動）。
# 要るもの: Docker（Docker Desktop など）。初回と更新のあとは、組み立てに 15〜30 分ほどかかる。
# パスワードはその場で作り、このフォルダの外（~/.roumu-crm/secrets）に保存する。
set -eu
here=$(cd "$(dirname "$0")" && pwd)
conf="${ROUMU_HOME:-$HOME/.roumu-crm}"
secrets="$conf/secrets"
https_conf="$conf/https-host"
# 入れ物の名前（版）は、入れ物に入るファイル（docker/Dockerfile と apps/）の中身から決める。
# 中身が1文字でも変われば名前が変わり、sh setup.sh が新しく組み立てる。ROUMU_IMAGE を渡せば、その名前を使う
sha256() { if command -v sha256sum >/dev/null 2>&1; then sha256sum; else shasum -a 256; fi | cut -c1-64; }
content_tag() {
  (
    cd "$here" || exit 1
    { echo docker/Dockerfile
      find apps \( -name __pycache__ -o -path apps/roumu_jp/dev \) -prune -o -type f ! -name '*.pyc' ! -name .DS_Store -print
    } | LC_ALL=C sort | while IFS= read -r f; do
      printf '%s %s\n' "$f" "$(wc -c < "$f" | tr -d ' ')"
      cat "$f"
    done | sha256 | cut -c1-12
  )
}
if [ -n "${ROUMU_IMAGE:-}" ]; then
  image="$ROUMU_IMAGE" own_image=0
else
  tag=$(content_tag)
  case $tag in [0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]) ;;
    *) echo "入れ物の版を決められませんでした（sha256sum か shasum が要ります）。" >&2; exit 1 ;; esac
  image="roumu-crm:$tag" own_image=1
fi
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
# バックアップを取る。うまくいけば 0 を返し、取った場所を dest に入れる。$1 はフォルダ名の後ろに付ける印
take_backup() {
  stamp=$(date +%Y%m%d-%H%M%S)
  dest="$conf/backups/$stamp${1:-}"
  tmp="/tmp/roumu-backup-$stamp"
  echo "バックアップを取っています…"
  $compose exec -T backend bench --site frontend backup --with-files --backup-path "$tmp" >/dev/null || return 1
  (umask 077; mkdir -p "$dest") || return 1
  $compose exec -T backend tar -C "$tmp" -cf - . | (umask 077; tar -C "$dest" -xf -) || return 1
  $compose exec -T backend rm -rf "$tmp"
  chmod -R go-rwx "$conf/backups"
  ls "$dest"/*-database.sql.gz >/dev/null 2>&1 || { echo "バックアップに失敗しました（データベースの写しがありません）: $dest" >&2; return 1; }
  echo "バックアップを取りました: $dest"
}
backup() {
  take_backup || { echo "バックアップに失敗しました。sh setup.sh で起動しているか確かめてください。" >&2; exit 1; }
  echo "中身は個人情報です。外付けのディスクなどに写すときは、鍵のかかる所に置いてください。"
}

# ファイルの頭が gzip の印（1f 8b）なら、暗号化されていない写し
is_plain_gzip() { [ "$(head -c 2 "$1" | od -An -tx1 | tr -d ' \n')" = 1f8b ]; }

# $1 のバックアップでデータを置き換える。うまくいけば 0 を返す（失敗しても途中で止めない）
restore_from() {
  from="$1"
  db=$(ls "$from"/*-database.sql.gz 2>/dev/null | tail -n 1)
  [ -n "$db" ] || { echo "データベースの写し（…-database.sql.gz）がありません: $from" >&2; return 1; }
  pub=$(ls "$from"/*-files.tar 2>/dev/null | grep -v private-files | tail -n 1 || true)
  priv=$(ls "$from"/*-private-files.tar 2>/dev/null | tail -n 1 || true)
  cfg=$(ls "$from"/*-site_config_backup.json 2>/dev/null | tail -n 1 || true)
  enc=""
  if ! is_plain_gzip "$db"; then
    [ -n "$cfg" ] || { echo "暗号化されたバックアップですが、鍵の入ったファイル（…-site_config_backup.json）がありません: $from" >&2; return 1; }
    enc=1
  fi
  rtmp="/tmp/roumu-restore-$$-$(date +%s)"
  $compose exec -T backend mkdir -p "$rtmp" || return 1
  if ! tar -C "$from" -cf - . | $compose exec -T backend tar -C "$rtmp" -xf -; then
    $compose exec -T backend rm -rf "$rtmp"; return 1
  fi
  args="$rtmp/$(basename "$db")"
  [ -n "$pub" ] && args="$args --with-public-files $rtmp/$(basename "$pub")"
  [ -n "$priv" ] && args="$args --with-private-files $rtmp/$(basename "$priv")"
  rcfg="$rtmp/$(basename "${cfg:-none}")"
  # root のパスワードは、この1回だけ渡す（動いている間の入れ物には持たせない）。
  # 暗号化された写しのときだけ、バックアップの時の鍵で読む
  $compose exec -T -e DB_ROOT_PASSWORD -e ENC="$enc" -e CFG="$rcfg" backend sh -c '
    k=""
    if [ -n "$ENC" ]; then k=$(jq -r ".encryption_key // empty" "$CFG"); [ -n "$k" ] || exit 1; fi
    bench --site frontend restore '"$args"' ${k:+--encryption-key "$k"} --db-root-username root --db-root-password "$DB_ROOT_PASSWORD"'
  rc=$?
  # 戻せたときだけ、保存してあるパスワードなどを読めるよう、暗号の鍵をバックアップの時のものにそろえる
  if [ $rc = 0 ] && [ -n "$cfg" ]; then
    $compose exec -T -e CFG="$rcfg" backend sh -c 'key=$(jq -r ".encryption_key // empty" "$CFG"); [ -z "$key" ] || bench --site frontend set-config encryption_key "$key" >/dev/null' || rc=1
  fi
  [ $rc = 0 ] && { $compose exec -T backend bench --site frontend migrate >/dev/null || rc=1; }
  $compose exec -T backend rm -rf "$rtmp"
  $compose exec -T backend bench --site frontend clear-cache >/dev/null 2>&1 || true
  # 入れ物を立て直す（frontend は backend の場所を覚え直す）
  $compose restart backend queue-short queue-long scheduler websocket >/dev/null 2>&1 || true
  $compose restart frontend >/dev/null 2>&1 || true
  [ -z "${ROUMU_HOST:-}" ] || $compose restart caddy >/dev/null 2>&1 || true
  return $rc
}

restore() {
  src="${1:-}"
  [ -n "$src" ] && [ -d "$src" ] || { echo "戻すバックアップのフォルダを指定してください。例: sh setup.sh restore $conf/backups/20261204-090000" >&2; exit 2; }
  src=$(cd "$src" && pwd)
  ls "$src"/*-database.sql.gz >/dev/null 2>&1 || { echo "このフォルダにデータベースの写し（…-database.sql.gz）がありません: $src" >&2; exit 2; }
  printf '労務管理CRM（%s）の今のデータを、%s の時点に置き換えます。その後に足したデータは消えます。戻すなら「戻す」と打ってください: ' "$project" "$(basename "$src")"
  read -r ans
  [ "$ans" = 戻す ] || { echo "やめました。"; exit 1; }
  # 失敗したときに戻れるよう、置き換える前に今のデータを残す
  echo "置き換える前に、今のデータをバックアップします。"
  if take_backup -before-restore; then
    safety="$dest"
  else
    safety=""
    printf '今のデータのバックアップが取れませんでした。バックアップなしで戻すと、失敗したときに元に戻せません。それでも戻すなら「バックアップなしで戻す」と打ってください: '
    read -r ans
    [ "$ans" = バックアップなしで戻す ] || { echo "やめました。今のデータはそのままです。"; exit 1; }
  fi
  echo "戻しています…"
  if restore_from "$src"; then
    echo "戻しました（$(basename "$src") の時点）。"
    [ -z "$safety" ] || echo "置き換える前のデータは $safety に残してあります。要らなくなったら、そのフォルダを消してください。"
    return 0
  fi
  echo "" >&2
  echo "戻すのに失敗しました（$src）。" >&2
  [ -n "$safety" ] || { echo "置き換える前のバックアップが無いため、元に戻せません。ほかのバックアップから sh setup.sh restore で戻してください。" >&2; exit 1; }
  echo "置き換える前のデータ（$safety）に戻しています…" >&2
  if restore_from "$safety"; then
    echo "置き換える前の状態に戻しました。データは変わっていません。" >&2
    echo "使おうとしたバックアップ（$src）は、壊れているか、この版では読めない可能性があります。" >&2
  else
    echo "置き換える前の状態にも戻せませんでした。置き換える前のデータは $safety に残っています。" >&2
    echo "Docker が動いているか確かめてから、次を打ってください: sh setup.sh restore $safety" >&2
  fi
  exit 1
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
  echo "組み立てています（初回と、新しい版に入れ替えたあとだけ。15〜30 分ほど）…"
  docker build ${ROUMU_BUILD_ARGS:-} --label roumu-crm.built-by=setup.sh -t "$image" -f "$here/docker/Dockerfile" "$here"
fi
# 動いている版と違う版で起動するときは、入れ替える前に今のデータをバックアップする
running=$(docker inspect -f '{{.Config.Image}}' "$project-backend-1" 2>/dev/null || true)
if [ -n "$running" ] && [ "$running" != "$image" ]; then
  echo "新しい版（$image）に入れ替えます。入れ替える前に、今のデータをバックアップします。"
  if [ "$(docker inspect -f '{{.State.Running}}' "$project-backend-1" 2>/dev/null)" != true ]; then
    $compose up -d --no-recreate backend >/dev/null
  fi
  take_backup -before-update || { echo "バックアップが取れなかったので、入れ替えをやめました。今の版のままです。" >&2; exit 1; }
fi
# 版が変わっていれば、入れ物を新しい版で作り直し、最初の設定（create-site）がデータの形を更新する（migrate）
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
# setup.sh が組み立てた古い版は、どの入れ物も使っていなければ消す（使っているものは docker が消さない）
if [ "$own_image" = 1 ]; then
  docker image ls --filter label=roumu-crm.built-by=setup.sh --format '{{.Repository}}:{{.Tag}}' 2>/dev/null \
    | grep -vx "$image" | grep -v '<none>' | while IFS= read -r old; do docker rmi "$old" >/dev/null 2>&1 || true; done
fi
echo ""
echo "起動しました。このパソコンのブラウザで開いてください: http://localhost:$port/desk/roumu"
if [ -n "${ROUMU_HOST:-}" ]; then
  echo "事務所の他のパソコンからは: https://$ROUMU_HOST:$https_port/desk/roumu"
  echo "（初めてのときは sh setup.sh cert で証明書を取り出し、職員のパソコンに入れてください）"
fi
echo "ログイン: Administrator"
echo "パスワード: $conf/secrets の ADMIN_PASSWORD"
echo "見本を入れる: sh setup.sh demo ／ バックアップ: sh setup.sh backup ／ 止める: sh setup.sh stop"
