#!/usr/bin/env python3
"""部品探しの関所（書き込む前に自動で動く仕組み）。

作業フォルダ tailor/<顧客名>-<仕事名>/ の中身（仕様メモ・部品探しの記録・進捗記録の3つを除く）を
書こうとしたとき、check-parts.sh に合格していなければ止める。
「コードを書くのではなく、既存の部品を組み立てる」決まりを、探す前に作り始めないことで守る。

Bash は書き込みらしい命令（> や mkdir、npm install など）で作業フォルダを触るときだけ確かめる。
推測で見分けるので、すり抜ける書き方はある（確認役 agent-checker が後ろで二重に確かめる）。
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()
CHECK = os.path.join(ROOT, "plugins/agent-tailor/skills/make-sellable-agent/scripts/check-parts.sh")
FREE = {"spec.md", "parts.md", "progress.md"}
WRITE_HINTS = re.compile(
    r"(>|\btee\b|\bmkdir\b|\bcp\b|\bmv\b|\btouch\b|sed\s+-i|\bnpm\s+(i|install|init|ci)\b|\bnpx\b|\bpython3?\s+-\s*<<|\bgit\s+(clone|init)\b|\bcurl\b.*-o)"
)


def work_dir_of(path: str):
    """tailor/<作業>/<何か> なら (作業フォルダ, 作業フォルダからの相対) を返す。"""
    p = os.path.normpath(os.path.join(ROOT, path)) if not os.path.isabs(path) else os.path.normpath(path)
    base = os.path.join(os.path.normpath(ROOT), "tailor") + os.sep
    if not p.startswith(base):
        return None
    rest = p[len(base):].split(os.sep)
    if len(rest) < 2 or not rest[0]:
        return None
    return os.path.join(base, rest[0]), os.sep.join(rest[1:])


def gate(work: str) -> int:
    r = subprocess.run(["sh", CHECK, work], capture_output=True, text=True)
    if r.returncode == 0:
        return 0
    bad = "\n".join(line for line in r.stdout.splitlines() if line.startswith("不合格"))
    sys.stderr.write(
        "部品探しの関所に合格していないので、作業フォルダには書けません（AGENTS.md「進め方」の3）。\n"
        "コードを書く前に、既存品・部品を探して parts.md を書いてください（make-sellable-agent の references/2-parts-and-plan.md）。\n"
        f"{bad}\n"
    )
    return 2


def main() -> int:
    try:
        data = json.load(sys.stdin)
    except Exception:
        return 0
    tool = data.get("tool_name", "")
    inp = data.get("tool_input", {}) or {}
    if tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        hit = work_dir_of(inp.get("file_path") or inp.get("notebook_path") or "")
        if not hit or hit[1] in FREE:
            return 0
        return gate(hit[0])
    if tool == "Bash":
        cmd = inp.get("command", "")
        if not WRITE_HINTS.search(cmd):
            return 0
        cwd = data.get("cwd") or ROOT
        works = set()
        for m in re.finditer(r"(?:^|[\s'\"=])((?:/[^\s'\"]*)?tailor/[A-Za-z0-9._-]+)(/[^\s'\";|&]*)?", cmd):
            target = m.group(1) + (m.group(2) or "")
            hit = work_dir_of(target if target.startswith("/") else os.path.join(ROOT, target))
            if hit and hit[1] not in FREE and hit[1] != "":
                works.add(hit[0])
        # 作業フォルダの中の下のフォルダ（作ったものの置き場所）で書き込む命令を流すとき
        hit = work_dir_of(cwd)
        if hit and hit[1] not in ("", "."):
            works.add(hit[0])
        for w in sorted(works):
            if gate(w):
                return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
