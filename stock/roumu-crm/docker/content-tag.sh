# 入れ物の名前（版）を、入れ物に入るファイル（docker/Dockerfile と apps/）の中身から決める（setup.sh が読み込む）。
# 中身が1文字でも変われば名前が変わる。Python の一時ファイル・apps/roumu_jp/dev・.DS_Store は数えない。
# 使い方: content_tag <労務管理CRM のフォルダ>  → 12文字の16進数
sha256() { if command -v sha256sum >/dev/null 2>&1; then sha256sum; else shasum -a 256; fi | cut -c1-64; }
content_tag() {
  (
    cd "$1" || exit 1
    { echo docker/Dockerfile
      find apps \( -name __pycache__ -o -path apps/roumu_jp/dev \) -prune -o -type f ! -name '*.pyc' ! -name .DS_Store -print
    } | LC_ALL=C sort | while IFS= read -r f; do
      printf '%s %s\n' "$f" "$(wc -c < "$f" | tr -d ' ')"
      cat "$f"
    done | sha256 | cut -c1-12
  )
}
