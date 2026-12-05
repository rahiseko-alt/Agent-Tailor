#!/bin/sh
# 部品探しの関所（check-parts.sh）と、書き込む前に動く仕組み（parts-gate.py）の検査。
# 手で流す: sh tests/parts-gate.test.sh
set -u
root=$(cd "$(dirname "$0")/.." && pwd)
checker="$root/plugins/agent-tailor/skills/make-sellable-agent/scripts/check-parts.sh"
hook="$root/.claude/hooks/parts-gate.py"
fail=0
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
check() { if [ "$2" -eq 0 ]; then echo "ok   $1"; else echo "FAIL $1"; fail=1; fi; }

good() { # $1 作業フォルダ
  mkdir -p "$1"
  cat > "$1/parts.md" <<'M'
# 部品探し: 見本

## 丸ごと使える既存品
| 名前 | URL | 料金・ライセンス | 合う所 | 合わない所 | 採否 |
| --- | --- | --- | --- | --- | --- |
| A | https://a.example/ | 月3万円 有料 | 全部 | 高い | 不採用 |
| B | https://github.com/x/b | MIT | 半分 | 古い | 参考 |

## 機能ごとの部品
| 機能 | 名前 | URL | ライセンス | 最終更新 | 採否と理由 |
| --- | --- | --- | --- | --- | --- |
| 受け取る | sdk | https://github.com/x/sdk | Apache-2.0 | 2026-11 | 採用（公式） |

## 組み立て図
LINE → sdk → 台帳

## 自作する部分
- つなぎ（約50行）。理由: 部品どうしの受け渡しは部品に無い

## 計画との往復
- 丸ごとの既存品は費用が上限を超えたので、機能ごとに組む計画にした
M
}

# check-parts.sh
good "$work/ok"
sh "$checker" "$work/ok" >/dev/null; check "合格見本は終了コード0" $?
mkdir -p "$work/none"; sh "$checker" "$work/none" >/dev/null; [ $? -eq 1 ]; check "parts.md が無いと不合格" $?
good "$work/one"; sed -i '/a.example/d' "$work/one/parts.md"
sh "$checker" "$work/one" > "$work/out"; [ $? -eq 1 ]; check "丸ごとの既存品が1件だけだと不合格" $?
grep -q '^不合格 丸ごと' "$work/out"; check "丸ごとの不合格が出る" $?
good "$work/nolic"; sed -i 's/| Apache-2.0 |/| |/' "$work/nolic/parts.md"
sh "$checker" "$work/nolic" >/dev/null; [ $? -eq 1 ]; check "ライセンスの無い部品で不合格" $?
good "$work/noadopt"; sed -i 's/採用（公式）/不採用（古い）/' "$work/noadopt/parts.md"
sh "$checker" "$work/noadopt" >/dev/null; [ $? -eq 1 ]; check "採用が1つも無いと不合格" $?
good "$work/noreason"; sed -i 's/。理由: 部品どうしの受け渡しは部品に無い//' "$work/noreason/parts.md"
sh "$checker" "$work/noreason" >/dev/null; [ $? -eq 1 ]; check "自作に理由が無いと不合格" $?
good "$work/noloop"; sed -i '/^- 丸ごとの既存品は/d' "$work/noloop/parts.md"
sh "$checker" "$work/noloop" >/dev/null; [ $? -eq 1 ]; check "往復の記録が空だと不合格" $?
good "$work/nohead"; sed -i 's/^## 組み立て図/## 図/' "$work/nohead/parts.md"
sh "$checker" "$work/nohead" >/dev/null; [ $? -eq 1 ]; check "見出しが欠けると不合格" $?

# parts-gate.py（書き込む前に動く仕組み）
proj="$work/proj"; mkdir -p "$proj/tailor/c-ok" "$proj/tailor/c-ng/app"
mkdir -p "$proj/plugins/agent-tailor/skills/make-sellable-agent/scripts"
cp "$checker" "$proj/plugins/agent-tailor/skills/make-sellable-agent/scripts/"
good "$proj/tailor/c-ok"
hookrun() { printf '%s' "$1" | CLAUDE_PROJECT_DIR="$proj" python3 "$hook" >/dev/null 2>&1; }
hookrun "{\"tool_name\":\"Write\",\"tool_input\":{\"file_path\":\"$proj/tailor/c-ng/app/index.ts\"}}"; [ $? -eq 2 ]; check "関所の前は作業フォルダに書けない" $?
hookrun "{\"tool_name\":\"Write\",\"tool_input\":{\"file_path\":\"$proj/tailor/c-ng/spec.md\"}}"; check "仕様メモは関所の前でも書ける" $?
hookrun "{\"tool_name\":\"Write\",\"tool_input\":{\"file_path\":\"$proj/tailor/c-ng/parts.md\"}}"; check "部品探しの記録は関所の前でも書ける" $?
hookrun "{\"tool_name\":\"Write\",\"tool_input\":{\"file_path\":\"$proj/tailor/c-ok/app/index.ts\"}}"; check "関所に合格したら書ける" $?
hookrun "{\"tool_name\":\"Write\",\"tool_input\":{\"file_path\":\"$proj/docs/x.md\"}}"; check "作業フォルダの外は止めない" $?
hookrun "{\"tool_name\":\"Bash\",\"cwd\":\"$proj\",\"tool_input\":{\"command\":\"mkdir -p tailor/c-ng/app/src\"}}"; [ $? -eq 2 ]; check "Bash で作業フォルダに作るのも止める" $?
hookrun "{\"tool_name\":\"Bash\",\"cwd\":\"$proj/tailor/c-ng/app\",\"tool_input\":{\"command\":\"npm i express\"}}"; [ $? -eq 2 ]; check "作業フォルダの中で部品を入れるのも止める" $?
hookrun "{\"tool_name\":\"Bash\",\"cwd\":\"$proj\",\"tool_input\":{\"command\":\"ls tailor/c-ng/app\"}}"; check "読むだけの Bash は止めない" $?
hookrun "{\"tool_name\":\"Bash\",\"cwd\":\"$proj\",\"tool_input\":{\"command\":\"mkdir -p tailor/c-ok/app\"}}"; check "関所に合格したら Bash でも作れる" $?

[ $fail -eq 0 ] && echo "すべて合格"
exit $fail
