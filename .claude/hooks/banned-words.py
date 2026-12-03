#!/usr/bin/env python3
"""使わないと決めた呼び名を、書き込む前に止める自動の仕組み（PreToolUse: Edit|Write|Bash）。

言葉そのものをこの置き場所に残さないため、文字コードで持つ。
引数 --scan を付けると、保存済みのファイル全体を調べる（終了前の確認用）。
"""
import json
import subprocess
import sys

# 利用者の決定で使わない呼び名（文字コードで記録）
BANNED = [chr(0x5DE5) + chr(0x623F)]


def hits(text):
    return [w for w in BANNED if w in text or w.encode("unicode_escape").decode() in text]


def main():
    if "--scan" in sys.argv:
        out = subprocess.run(["git", "grep", "-l", "-F", *sum([["-e", w] for w in BANNED], [])],
                             capture_output=True, text=True).stdout.strip()
        if out:
            print("使わないと決めた呼び名が残っています: " + out.replace("\n", ", "), file=sys.stderr)
            sys.exit(2)
        return
    data = sys.stdin.read()
    try:
        tool_input = json.dumps(json.loads(data).get("tool_input", {}), ensure_ascii=False)
    except ValueError:
        tool_input = data
    if hits(tool_input):
        print("使わないと決めた呼び名が含まれています。別の言葉に言い換えてください。", file=sys.stderr)
        sys.exit(2)


main()
