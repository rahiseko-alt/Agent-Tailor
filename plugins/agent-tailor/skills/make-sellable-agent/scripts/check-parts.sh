#!/bin/sh
# 部品探しの記録（parts.md）の関所。組み立ての前に必ず合格させる。
# 使い方: sh check-parts.sh <作業フォルダ（tailor/<顧客名>-<仕事名>）>
# 合格なら終了コード 0、どれか不合格なら 1。
set -u
dir=${1:?作業フォルダを渡してください}
f="$dir/parts.md"
fail=0
ok() { echo "合格   $1"; }
ng() { echo "不合格 $1"; fail=1; }

if [ ! -f "$f" ]; then
  ng "parts.md: $f がありません。references/2-parts-and-plan.md に沿って書いてください"
  exit 1
fi

# 決まった見出しがそろっているか
for h in '## 丸ごと使える既存品' '## 機能ごとの部品' '## 組み立て図' '## 自作する部分' '## 計画との往復'; do
  if grep -q "^$h" "$f"; then ok "見出し: $h"; else ng "見出し: 「$h」がありません"; fi
done

# 節の中身を取り出す（次の ## まで）
section() { awk -v h="$1" 'index($0,h)==1{on=1;next} /^## /{on=0} on' "$f"; }

# 丸ごと使える既存品: 表の行（| で始まり URL を含む）が2つ以上
n=$(section '## 丸ごと使える既存品' | grep -c '^|.*https\?://')
if [ "$n" -ge 2 ]; then ok "丸ごと: 既存品を ${n} 件調べています"; else ng "丸ごと: 仕事を丸ごとまかなう既存品・OSS・サービスを、URL つきで2件以上調べてください（いま ${n} 件）"; fi

# 機能ごとの部品: URL・ライセンス・採否のそろった行が1つ以上、採用が1つ以上
rows=$(section '## 機能ごとの部品' | grep '^|.*https\?://')
n=$(printf '%s\n' "$rows" | grep -c 'https\?://')
if [ "$n" -ge 1 ]; then ok "機能ごと: 部品を ${n} 件調べています"; else ng "機能ごと: 機能ごとの部品を URL つきで書いてください"; fi
bad=$(printf '%s\n' "$rows" | grep 'https\?://' | grep -v -E '採用|不採用|参考' | head -3)
if [ -z "$bad" ]; then ok "機能ごと: どの行にも採否があります"; else ng "機能ごと: 採否（採用／不採用／参考）の無い行があります: $bad"; fi
# 4列目（ライセンス）が空の行を探す
nolic=$(printf '%s\n' "$rows" | grep 'https\?://' | awk -F'|' '{g=$5; gsub(/[ \t]/,"",g); if (g=="" || g=="-") print}' | head -3)
if [ -z "$nolic" ]; then ok "機能ごと: どの行にもライセンスか契約の種類があります"; else ng "機能ごと: ライセンス（MIT など）か契約の種類の無い行があります: $nolic"; fi
if printf '%s\n' "$rows" | grep -q '| *採用'; then ok "機能ごと: 採用した部品があります"; else ng "機能ごと: 採用した部品が1つもありません（全部を自作しない）"; fi

# 自作する部分: 箇条書きのどの行にも「理由」がある
own=$(section '## 自作する部分' | grep '^- ')
if [ -z "$own" ]; then
  ng "自作: 自作する部分を「- 何を（約N行）。理由: …」の形で書いてください（無ければ「- なし。理由: 全部を部品でまかなえる」）"
elif printf '%s\n' "$own" | grep -v -q '理由'; then
  ng "自作: 理由の無い行があります: $(printf '%s\n' "$own" | grep -v '理由' | head -1)"
else
  ok "自作: どの行にも理由があります"
fi

# 計画との往復: 中身が空でない
if section '## 計画との往復' | grep -q '[^[:space:]]'; then ok "往復: 探した結果で要件・計画をどう変えたかがあります"; else ng "往復: 探した結果で要件・計画をどう変えたか（変えなかったならその理由）を書いてください"; fi

exit $fail
