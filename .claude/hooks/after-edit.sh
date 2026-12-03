#!/bin/sh
# ファイルを書いた直後に自動で動く仕組み（PostToolUse: Edit|Write）。
# 引き継ぎメモを書いたら、件数の整理を自動で行う（書き忘れても上限を超えない）。
set -u
dir="${CLAUDE_PROJECT_DIR:-.}"
input=$(cat)
case "$input" in
  *docs/agents/handover.md*) sh "$dir/.claude/hooks/handover-trim.sh" >&2 ;;
esac
exit 0
