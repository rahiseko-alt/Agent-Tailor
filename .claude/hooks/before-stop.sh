#!/bin/sh
# 作業を終える直前に自動で動く仕組み（Stop）。
# 振り分け役・Agent Tailor・ストック製品を変えたのに検査が落ちていたら、終わらせずに直させる（終了コード2）。
set -u
dir="${CLAUDE_PROJECT_DIR:-.}"
input=$(cat)
# 2回目以降（この仕組みで作業を続けている最中）は止めない。無限に続くのを防ぐ。
case "$input" in *'"stop_hook_active":true'*|*'"stop_hook_active": true'*) exit 0 ;; esac

cd "$dir" || exit 0
base=$(git merge-base HEAD origin/main 2>/dev/null) || base=HEAD
changed=$( { git diff --name-only "$base"; git diff --name-only; git ls-files --others --exclude-standard; } 2>/dev/null | sort -u)

fail=""
if echo "$changed" | grep -q '^\.claude/router/'; then
  sh tests/route.test.sh >/dev/null 2>&1 || fail="$fail tests/route.test.sh"
fi
if echo "$changed" | grep -q '^plugins/agent-tailor/'; then
  sh tests/tailor-check.test.sh >/dev/null 2>&1 || fail="$fail tests/tailor-check.test.sh"
fi
if echo "$changed" | grep -Eq '^(plugins/agent-tailor/skills/make-sellable-agent/scripts/check-parts\.sh|\.claude/hooks/parts-gate\.py)$'; then
  sh tests/parts-gate.test.sh >/dev/null 2>&1 || fail="$fail tests/parts-gate.test.sh"
fi
if echo "$changed" | grep -Eq '^(stock|templates)/'; then
  sh tests/stock.test.sh >/dev/null 2>&1 || fail="$fail tests/stock.test.sh"
fi
python3 .claude/hooks/banned-words.py --scan || fail="$fail 使わない呼び名"
if [ -n "$fail" ]; then
  echo "検査が落ちています:$fail 。直してから終えてください。" >&2
  exit 2
fi
exit 0
