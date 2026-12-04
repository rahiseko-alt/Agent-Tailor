#!/usr/bin/env python3
"""議事録の JSON から、決まった形の議事録（Markdown）と宿題一覧（CSV・UTF-8 BOM 付き）を作り、中身を確かめる。

JSON の形は references/minutes-json.md。分からない項目は【要確認】として書き出す。
--transcript に読み取り結果（parse_transcript.py の JSON Lines）を渡すと、
宿題の担当の名前が文字起こしに出てくるか、宿題と決定事項の出典が文字起こしにあるか、話者が参加者に入っているかも確かめる。

使い方:
  python3 render_minutes.py 議事録.json --out-dir 議事録 --transcript 読み取り.jsonl

終了コード: 0 = 書き出せた（要確認があっても 0） / 1 = 入力が読めない・書き出せない / 2 = 指定の誤り
"""
from __future__ import annotations

import datetime as dt
import os
import re
import sys
from typing import Optional

sys.dont_write_bytecode = True  # プラグインのフォルダに __pycache__ を作らない
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _common import (  # noqa: E402
    EXIT_OK, JpArgumentParser, check_writable, die, get_field, has_field, iso_date, setup_stdio, write_text,
)
from normalize_deadline import normalize  # noqa: E402
from tasks_to_csv import (  # noqa: E402
    bare_name, build_rows, check_owners, check_sources, dates_from_minutes, extract_tasks, load_json, load_utterances,
    meeting_length_seconds, names_from, rows_to_csv, source_problem, speakers_and_body, squash,
)

UNSURE = "【要確認】"


_OWNER_CHECK = ("担当が決まっていません", "担当「")


def _text(value: object) -> str:
    """値を1行の文字にする。改行は「 / 」に替える（本文の改行で Markdown の見出しや表が崩れないように）。

    参加者などを {"社内": [...], "社外": [...]} の形で渡されたら「社内: A、B / 社外: C」にする。
    """
    if value is None:
        return ""
    if isinstance(value, list):
        return "、".join(t for t in (_text(v) for v in value) if t)
    if isinstance(value, dict):
        return " / ".join(f"{_text(k)}: {_text(v)}" for k, v in value.items() if _text(v))
    text = str(value).replace("\r\n", "\n").replace("\r", "\n").strip()
    return re.sub(r"\s*\n\s*", " / ", text)


def _list(value: object) -> list:
    if value is None or value == "":
        return []
    if isinstance(value, list):
        return [v for v in value if _text(v)]
    return [value]


def _cell(value: str) -> str:
    return value.replace("|", "\\|").replace("\n", " / ")


def _item_text(item: object, topic: str = "") -> str:
    """決定事項・保留事項・要点は、文字か {"text": ..., "topic": ..., "source": ...}。topic は議題の中で書かれたときの議題名。"""
    source = ""
    if isinstance(item, dict):
        text = _text(get_field(item, "text"))
        topic = _text(get_field(item, "topic")) or topic
        source = _text(get_field(item, "source"))
    else:
        text = _text(item)
    extra = [x for x in ((f"議題: {topic}" if topic else ""), source) if x]
    return text + (f"（{'・'.join(extra)}）" if extra else "")


def safe_filename(name: str) -> str:
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", name)
    name = re.sub(r"\s+", "", name).strip(".")
    return name[:60] or "議事録"


def due_cell(row: dict) -> str:
    due, raw = row["due"], row["due_raw"]
    if due["status"] == "ok":
        same = raw.replace("/", "-") == due["date"]
        return due["display"] + ("" if same or not raw else f"（元: {raw}）")
    if due["date"]:
        return f"{UNSURE}{due['display']}（元: {raw}。{due['note']}）"
    return f"{UNSURE}{raw or '期限なし'}" + (f"（{due['note']}）" if due["note"] else "")


def render(data: dict, rows: list, base: Optional[dt.date], next_meeting_date: Optional[dt.date]) -> tuple:
    """Markdown の本文と、要確認の一覧を返す。"""
    unsure: list = []
    title = _text(get_field(data, "title"))
    if not title:
        unsure.append("会議名が分かりません")
    date_raw = _text(get_field(data, "date"))
    if base:
        when = f"{base.isoformat()}（{'月火水木金土日'[base.weekday()]}）"
    elif date_raw:
        when = f"{UNSURE}{date_raw}"
        unsure.append(f"会議の日付「{date_raw}」を日付として読めません")
    else:
        when = UNSURE
        unsure.append("会議の日付が分かりません（期限を日付に直せません）")
    if _text(get_field(data, "time")):
        when += f" {_text(get_field(data, 'time'))}"
    participants = _text(get_field(data, "participants"))
    if not participants:
        unsure.append("参加者が分かりません")

    out = [f"# {_cell(title) or UNSURE + '会議名'} 議事録", "", "| 項目 | 内容 |", "| --- | --- |",
           f"| 会議名 | {_cell(title or UNSURE)} |", f"| 日時 | {_cell(when)} |"]
    if _text(get_field(data, "place")):
        out.append(f"| 場所 | {_cell(_text(get_field(data, 'place')))} |")
    out.append(f"| 参加者 | {_cell(participants or UNSURE)} |")
    for key, label in (("absent", "欠席者"), ("recorder", "記録者"), ("source", "元の資料")):
        if _text(get_field(data, key)):
            out.append(f"| {label} | {_cell(_text(get_field(data, key)))} |")

    agenda = _list(get_field(data, "agenda"))
    decisions, pending = [], []
    out += ["", "## 議題ごとの要点", ""]
    if not agenda:
        out.append(f"- {UNSURE}議題を読み取れませんでした")
        unsure.append("議題を読み取れませんでした")
    for number, item in enumerate(agenda, start=1):
        if not isinstance(item, dict):
            item = {"title": _text(item)}
        topic = _text(get_field(item, "title") or get_field(item, "topic") or item.get("議題名")) or f"{UNSURE}議題名"
        out += [f"### {number}. {topic}", ""]
        points = _list(get_field(item, "points"))
        out += [f"- {_item_text(p)}" for p in points] or ["- （要点の記録なし）"]
        out.append("")
        decisions += [_item_text(d, topic) for d in _list(get_field(item, "decisions"))]
        pending += [_item_text(p, topic) for p in _list(get_field(item, "pending"))]
    if out[-1] == "":
        out.pop()
    decisions += [_item_text(d) for d in _list(get_field(data, "decisions"))]
    pending += [_item_text(p) for p in _list(get_field(data, "pending"))]

    out += ["", "## 決定事項", ""]
    out += [f"{i}. {d}" for i, d in enumerate(decisions, start=1)] or ["- なし（決まったことは読み取れませんでした）"]

    out += ["", "## 宿題（担当・期限）", ""]
    if rows:
        out += ["| No | 宿題 | 担当 | 期限 | 出典・備考 |", "| --- | --- | --- | --- | --- |"]
        for r in rows:
            unsure_owner = not r["owner"] or any(c.startswith(_OWNER_CHECK) for c in r["checks"])
            owner = f"{UNSURE}{r['owner']}" if unsure_owner else r["owner"]
            memo = "・".join(x for x in (r["source"], r["note"]) if x)
            out.append(f"| {r['no']} | {_cell(r['task'] or UNSURE)} | {_cell(owner)} | {_cell(due_cell(r))} | {_cell(memo)} |")
            if r["checks"]:
                unsure.append(f"宿題{r['no']}「{r['task'] or '内容なし'}」: " + " / ".join(r["checks"]))
    else:
        out.append("- なし（宿題は読み取れませんでした）")

    out += ["", "## 保留事項", ""]
    out += [f"- {p}" for p in pending] or ["- なし"]

    out += ["", "## 次回予定", ""]
    nm = get_field(data, "next_meeting")
    if isinstance(nm, dict) and any(_text(v) for v in nm.values()):
        raw = _text(get_field(nm, "date"))
        if raw:
            r = normalize(raw, base)
            shown = r["display"] if r["status"] == "ok" else f"{UNSURE}{raw}" + (f"（{r['note']}）" if r["note"] else "")
            if r["status"] != "ok":
                unsure.append(f"次回の日付「{raw}」: {r['label']}")
            time = _text(get_field(nm, "time"))
            out.append(f"- 日時: {shown}" + (f" {time}" if time else ""))
        elif _text(get_field(nm, "time")):
            out.append(f"- 日時: {UNSURE}（時刻 {_text(get_field(nm, 'time'))}）")
        for key, label in (("place", "場所"), ("agenda", "議題"), ("note", "メモ")):
            if _text(get_field(nm, key)):
                out.append(f"- {label}: {_text(get_field(nm, key))}")
    elif _text(nm):
        r = normalize(_text(nm), base)
        out.append(f"- 日時: {r['display'] if r['status'] == 'ok' else UNSURE + _text(nm)}")
    else:
        out.append("- 決まっていません")

    unsure += [_text(u) for u in _list(get_field(data, "unclear"))]
    out += ["", "## 要確認", ""]
    out += [f"- {u}" for u in unsure] or ["- なし"]
    out += ["", "---", "", "この議事録は文字起こし・メモから作った下書きです。配る前に、名前・数字・期限を確かめてください。", ""]
    return "\n".join(out), unsure


_bare = bare_name  # 敬称と（所属）を除いた名前


def all_decisions(data: dict) -> list:
    """議題の中と外の決定事項を、すべて並べる。"""
    found = []
    for item in _list(get_field(data, "agenda")):
        if isinstance(item, dict):
            found += _list(get_field(item, "decisions"))
    return found + _list(get_field(data, "decisions"))


def check_against_transcript(data: dict, rows: list, path: str) -> list:
    """文字起こしと突き合わせる（空白の有無は区別しない）。

    - 宿題の担当が話者・参加者・本文の人と同じか（姓だけ同じ別の人は認めない）
    - 宿題と決定事項の出典（時刻と話者）が文字起こしにあるか
    - 話者が参加者にいるか
    宿題の問題は、その宿題の確認すること（CSV の「要確認」の列）に足す。
    戻り値は、宿題に入らない確認（決定事項の出典・参加者にいない話者）の一覧。
    """
    utterances = load_utterances(path)
    speakers, body = speakers_and_body(utterances)
    check_owners(rows, speakers, body, names_from(get_field(data, "participants")))
    # 会議の終わり（JSON の時刻「10:00〜11:00」など）が分かれば、最後の発言はそこまでとみなす（tasks_to_csv.py と同じ）
    meeting_end = meeting_length_seconds(data)
    check_sources(rows, utterances, meeting_end)
    findings = []
    for item in all_decisions(data):
        text = _text(get_field(item, "text")) if isinstance(item, dict) else _text(item)
        problem = source_problem(_text(get_field(item, "source")) if isinstance(item, dict) else "", utterances,
                                 meeting_end)
        if problem:
            findings.append(f"決定事項「{text}」: {problem}")
    participants = squash(_text(get_field(data, "participants")))
    for speaker in sorted(speakers):
        name = bare_name(speaker)
        surname = squash(name.split()[0]) if len(name.split()) > 1 else squash(name)
        if participants and squash(name) not in participants and surname not in participants:
            findings.append(f"文字起こしの話者「{speaker}」が参加者にいません")
    return findings


def main(argv: Optional[list] = None) -> int:
    setup_stdio()
    ap = JpArgumentParser(description="議事録の JSON から議事録（Markdown）と宿題一覧（CSV）を作る")
    ap.add_argument("input", help="議事録の JSON ファイル（- なら標準入力）")
    ap.add_argument("--out-dir", default=".", help="書き出すフォルダ（既定: いまのフォルダ）")
    ap.add_argument("--name", help="ファイル名の元（既定: 日付_会議名_議事録）")
    ap.add_argument("--base-date", type=iso_date, help="会議の日（既定: JSON の date）")
    ap.add_argument("--next-meeting", type=iso_date, help="次回の会議の日（既定: JSON の next_meeting.date）")
    ap.add_argument("--transcript", help="parse_transcript.py の読み取り結果（JSON Lines）。担当と話者を確かめる")
    ap.add_argument("--overwrite", action="store_true", help="同じ名前のファイルがあれば置き換える")
    args = ap.parse_args(argv)

    data = load_json(args.input)
    if not isinstance(data, dict):
        die("議事録の JSON は {...} の形にしてください（references/minutes-json.md）")
    base, nxt = dates_from_minutes(data)
    base = args.base_date or base
    nxt = args.next_meeting or nxt
    tasks = extract_tasks(data) if has_field(data, "tasks") else []
    rows = build_rows(tasks, base, nxt)

    stem = args.name or safe_filename(f"{base.isoformat() if base else '日付不明'}_{_text(get_field(data, 'title')) or '会議'}")
    stem = safe_filename(re.sub(r"_?議事録$", "", stem))
    md_path = os.path.join(args.out_dir, f"{stem}_議事録.md")
    csv_path = os.path.join(args.out_dir, f"{stem}_宿題一覧.csv")
    check_writable(md_path, args.overwrite)
    check_writable(csv_path, args.overwrite)

    findings = check_against_transcript(data, rows, args.transcript) if args.transcript else []
    if findings:
        data = dict(data)
        data["unclear"] = _list(get_field(data, "unclear")) + findings  # 「要確認」の日本語の名前でもよい
    markdown, unsure = render(data, rows, base, nxt)
    write_text(md_path, markdown, overwrite=args.overwrite)
    write_text(csv_path, "\ufeff" + rows_to_csv(rows), overwrite=args.overwrite)

    task_unsure = sum(1 for r in rows if r["checks"])
    print(f"書き出しました: {md_path}")
    print(f"書き出しました: {csv_path}")
    print(f"確認: 宿題 {len(rows)}件（要確認 {task_unsure}件）・要確認の項目 {len(unsure)}件")
    for item in unsure:
        print(f"要確認: {item}")
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
