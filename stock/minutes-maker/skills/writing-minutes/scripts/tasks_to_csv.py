#!/usr/bin/env python3
"""宿題（担当・期限つきの作業）の JSON を、Excel でそのまま開ける CSV（UTF-8 BOM 付き）にする。

期限は会議の日を基準に日付へ直し、元の言い方も別の列に残す。担当や期限があいまいな行には「要確認」を付ける。

入力の JSON（どれでもよい）:
  [{"task": "見積書を作る", "owner": "山田", "due": "来週金曜", "topic": "新商品の価格", "source": "00:12:30 山田"}]
  {"date": "2026-12-03", "tasks": [...]}           # 議事録の JSON をそのまま渡してもよい
  日本語の名前（内容・宿題・担当・期限・議題・出典・備考）でもよい。

使い方:
  python3 tasks_to_csv.py 宿題.json -o 宿題一覧.csv --base-date 2026-12-03
  python3 tasks_to_csv.py 宿題.json -o 宿題一覧.csv --transcript 読み取り.jsonl   # 担当が文字起こしにいるかも確かめる

終了コード: 0 = 書き出せた / 1 = 入力が読めない・書き出せない / 2 = 指定の誤り
"""
from __future__ import annotations

import csv
import datetime as dt
import io
import json
import os
import re
import sys
from typing import Optional

sys.dont_write_bytecode = True  # プラグインのフォルダに __pycache__ を作らない
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _common import (  # noqa: E402
    EXIT_OK, JpArgumentParser, check_writable, die, get_field, has_field, iso_date, read_text, setup_stdio, write_text,
)
from normalize_deadline import normalize  # noqa: E402

COLUMNS = ["No", "宿題", "担当", "期限", "曜日", "期限（元の言い方）", "要確認", "確認すること", "議題", "出典", "備考"]

_KEYS = {
    "task": ("task", "内容", "宿題", "title", "what", "action"),
    "owner": ("owner", "担当", "担当者", "who", "assignee"),
    "due": ("due", "期限", "deadline", "when", "締切"),
    "topic": ("topic", "議題", "agenda"),
    "source": ("source", "出典", "根拠"),
    "note": ("note", "備考", "memo"),
}
_UNSURE_WORDS = ("要確認", "未定", "不明", "?", "？", "tbd")


def _pick(item: dict, field: str) -> str:
    for key in _KEYS[field]:
        if key in item and item[key] is not None:
            value = item[key]
            if isinstance(value, list):
                return "、".join(str(v) for v in value)
            return str(value).strip()
    return ""


def load_json(path: str) -> object:
    text, _ = read_text(path)
    if not text.strip():
        die(f"中身が空です: {path}")
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        die(f"JSON として読めません（{exc.lineno}行目 {exc.colno}文字目）: {path}")


def extract_tasks(data: object) -> list:
    if isinstance(data, dict):
        if not has_field(data, "tasks"):
            die("宿題の一覧が見つかりません。[...] か {\"tasks\": [...]} の形にしてください")
        data = get_field(data, "tasks", [])  # "tasks": null や空は「宿題なし」
    if data is None:
        data = []
    if not isinstance(data, list):
        die("宿題は一覧（[...]）で渡してください")
    tasks = []
    for item in data:
        if isinstance(item, str):
            item = {"task": item}
        if not isinstance(item, dict):
            die(f"宿題の1件が読めません: {item!r}")
        tasks.append(item)
    return tasks


def is_unsure(value: str) -> bool:
    lowered = value.lower()
    return not value or any(w in lowered for w in _UNSURE_WORDS)


def build_rows(tasks: list, base: Optional[dt.date], next_meeting: Optional[dt.date] = None) -> list:
    """宿題を、期限を日付に直した行（dict）の一覧にする。議事録づくりからも使う。"""
    rows = []
    for number, item in enumerate(tasks, start=1):
        if not isinstance(item, dict):
            item = {"task": item}
        task, owner, due_raw = _pick(item, "task"), _pick(item, "owner"), _pick(item, "due")
        due = normalize(due_raw, base, next_meeting)
        checks = []
        if not task:
            checks.append("宿題の内容がありません")
        if is_unsure(owner):
            checks.append("担当が決まっていません")
        if due["needs_check"]:
            checks.append(f"期限: {due['label']}" + (f"（{due['note']}）" if due["note"] else ""))
        rows.append({
            "no": number, "task": task, "owner": owner, "due_raw": due_raw, "due": due,
            "checks": checks, "topic": _pick(item, "topic"), "source": _pick(item, "source"), "note": _pick(item, "note"),
        })
    return rows


def _safe_cell(value: object) -> str:
    """Excel が式として動かさないようにする（= + - @ で始まるセルの頭に ' を付ける。OWASP の推奨どおり）。"""
    text = "" if value is None else str(value)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if text and text[0] in "=+-@\t":
        return "'" + text
    return text


def rows_to_csv(rows: list) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\r\n")
    writer.writerow(COLUMNS)
    for r in rows:
        due = r["due"]
        date_cell = (due["date"] + (f" {due['time']}" if due["time"] else "")) if due["date"] else ""
        writer.writerow([_safe_cell(x) for x in [
            r["no"], r["task"], r["owner"], date_cell, due["weekday"] or "", r["due_raw"],
            "要確認" if r["checks"] else "", " / ".join(r["checks"]), r["topic"], r["source"], r["note"],
        ]])
    return buffer.getvalue()


def write_csv(path: str, rows: list, overwrite: bool = False) -> None:
    text = rows_to_csv(rows)
    if path == "-":
        write_text("-", text)
    else:
        write_text(path, "\ufeff" + text, overwrite=overwrite)


# ---------------------------------------------------------------- 文字起こしとの突き合わせ

_HONORIFICS = re.compile(r"(さん|様|さま|氏|君|くん|ちゃん|部長|課長|係長|社長|主任|先生)$")


def bare_name(name: str) -> str:
    """敬称と（所属）を除いた名前。"""
    name = re.sub(r"[（(].*?[)）]", "", name).strip()
    return _HONORIFICS.sub("", name).strip()


def squash(text: str) -> str:
    """空白（全角も）をすべて除く。「高橋恵」と「高橋 恵」を同じとみなすため。"""
    return re.sub(r"\s+", "", text)


def load_transcript(path: str) -> tuple:
    """parse_transcript.py の読み取り結果（JSON Lines）から、話者の集まりと本文の一覧を返す。"""
    text, _ = read_text(path)
    speakers, body = set(), []
    for number, line in enumerate(text.split("\n"), start=1):
        if not line.strip():
            continue
        try:
            item = json.loads(line)
        except json.JSONDecodeError:
            die(f"読み取り結果が JSON Lines ではありません（{number}行目）: {path}。parse_transcript.py の出力（--to jsonl）を渡してください")
        if not isinstance(item, dict):
            die(f"読み取り結果の{number}行目が発言の形ではありません: {path}")
        if item.get("speaker"):
            speakers.add(str(item["speaker"]))
        body.append(str(item.get("text") or ""))
    return speakers, body


def name_in_transcript(name: str, speakers: set, body: list) -> bool:
    """名前（敬称なし）が、話者か本文に出てくるか。空白の有無は区別しない。姓だけの一致も認める。"""
    whole = squash(name)
    surname = squash(name.split()[0]) if len(name.split()) > 1 else whole
    haystack = squash("\n".join(body)) + "\n" + "\n".join(squash(sp) for sp in speakers)
    if whole in haystack or surname in haystack:
        return True
    # 「高橋恵」（空白なし）と話者「高橋 恵」・「高橋さん」: 話者の姓で始まれば同じ人とみなす
    for speaker in speakers:
        parts = bare_name(speaker).split()
        speaker_surname = squash(parts[0]) if parts else ""
        if len(speaker_surname) >= 2 and whole.startswith(speaker_surname):
            return True
    return False


def check_owners(rows: list, speakers: set, body: list) -> int:
    """宿題の担当が文字起こしに見当たらなければ、その宿題の確認すること（CSV の「要確認」の列）に足す。足した件数を返す。"""
    added = 0
    for r in rows:
        for owner in re.split(r"[、,，/／]", r["owner"]):
            name = bare_name(owner)
            if not name or "要確認" in name or "未定" in name:
                continue
            if not name_in_transcript(name, speakers, body):
                r["checks"].append(f"担当「{owner.strip()}」が文字起こしに見当たりません（聞き間違い・表記ゆれの可能性）")
                added += 1
    return added


def dates_from_minutes(data: object) -> tuple:
    """議事録の JSON から、会議の日と次回の日を取り出す（年まで書かれているものだけ）。"""
    base = nxt = None
    if isinstance(data, dict):
        r = normalize(str(get_field(data, "date") or ""), None)
        if r["date"]:
            base = dt.date.fromisoformat(r["date"])
        nm = get_field(data, "next_meeting")
        nm_date = get_field(nm, "date") if isinstance(nm, dict) else nm
        r = normalize(str(nm_date or ""), base)
        if r["date"] and r["status"] == "ok":
            nxt = dt.date.fromisoformat(r["date"])
    return base, nxt


def main(argv: Optional[list] = None) -> int:
    setup_stdio()
    ap = JpArgumentParser(description="宿題の JSON を Excel で開ける CSV（UTF-8 BOM 付き）にする")
    ap.add_argument("input", help="宿題の JSON ファイル（- なら標準入力）")
    ap.add_argument("-o", "--output", required=True, help="書き出す CSV ファイル（- なら画面）")
    ap.add_argument("--base-date", type=iso_date, help="会議の日（例: 2026-12-03）。無ければ JSON の date を使う")
    ap.add_argument("--next-meeting", type=iso_date, help="次回の会議の日（「次回まで」を日付にする）")
    ap.add_argument("--transcript", help="parse_transcript.py の読み取り結果（JSON Lines）。担当が文字起こしにいるかを確かめる")
    ap.add_argument("--overwrite", action="store_true", help="出力先のファイルが既にあれば置き換える")
    args = ap.parse_args(argv)

    check_writable(args.output, args.overwrite)
    data = load_json(args.input)
    base, nxt = dates_from_minutes(data)
    base = args.base_date or base
    nxt = args.next_meeting or nxt
    rows = build_rows(extract_tasks(data), base, nxt)
    if args.transcript:
        check_owners(rows, *load_transcript(args.transcript))
    write_csv(args.output, rows, overwrite=args.overwrite)
    unsure = sum(1 for r in rows if r["checks"])
    where = "画面" if args.output == "-" else args.output
    print(f"宿題 {len(rows)}件を書き出しました（要確認 {unsure}件）: {where}", file=sys.stderr)
    for r in rows:
        if r["checks"]:
            print(f"要確認: 宿題{r['no']}「{r['task']}」: {' / '.join(r['checks'])}", file=sys.stderr)
    if base is None:
        print("注意: 会議の日が分からないため、「来週金曜」などは日付にしていません（--base-date で指定）", file=sys.stderr)
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
