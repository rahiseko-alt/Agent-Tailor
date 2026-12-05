#!/bin/sh
# この仕組みの検査を1回で流す。合格なら終了コード 0。
set -e
cd "$(dirname "$0")/worker"
[ -d node_modules ] || npm ci
npx vitest run
npx tsc -p .
npx wrangler deploy --dry-run --outdir "${TMPDIR:-/tmp}/eigyo-daicho-build" >/dev/null
cd ../plugin/eigyo-daicho-matome
if command -v claude >/dev/null 2>&1; then claude plugin validate . >/dev/null; fi
echo "すべて合格"
