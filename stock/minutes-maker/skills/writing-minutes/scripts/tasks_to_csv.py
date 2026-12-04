#!/usr/bin/env python3
"""宿題（担当・期限つきの作業）の JSON を、Excel でそのまま開ける CSV（UTF-8 BOM 付き）にする。

期限は会議の日を基準に日付へ直し、元の言い方も別の列に残す。担当や期限があいまいな行には「要確認」を付ける。

入力の JSON（どれでもよい）:
  [{"task": "見積書を作る", "owner": "山田", "due": "来週金曜", "topic": "新商品の価格", "source": "00:12:30 山田"}]
  {"date": "2026-12-03", "tasks": [...]}           # 議事録の JSON をそのまま渡してもよい
  日本語の名前（内容・宿題・担当・期限・議題・出典・備考）でもよい。

使い方:
  python3 tasks_to_csv.py 宿題.json -o 宿題一覧.csv --base-date 2026-12-03
  python3 tasks_to_csv.py 宿題.json -o 宿題一覧.csv --transcript 読み取り.jsonl   # 担当と出典が文字起こしにあるかも確かめる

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
import unicodedata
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


_FORMULA_STARTERS = "=+-@\u2212"  # 全角の ＝＋－＠ や小さい ﹦ は NFKC でこれらになる。− は数学の引き算の記号


def _safe_cell(value: object) -> str:
    """Excel・Google スプレッドシートが式として動かさないようにする（OWASP の推奨どおり、頭に ' を付ける）。

    対象: 最初の空白でない文字が = + - @（全角の ＝＋－＠ も）のセルと、タブ・改行で始まるセル。
    """
    text = "" if value is None else str(value)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if not text:
        return text
    if text[0] in "\t\n":
        return "'" + text
    first = text.lstrip()[:1]
    if first and unicodedata.normalize("NFKC", first)[:1] in _FORMULA_STARTERS:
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


def load_utterances(path: str) -> list:
    """parse_transcript.py の読み取り結果（JSON Lines）を、発言（dict）の一覧にする。"""
    text, _ = read_text(path)
    utterances = []
    for number, line in enumerate(text.split("\n"), start=1):
        if not line.strip():
            continue
        try:
            item = json.loads(line)
        except json.JSONDecodeError:
            die(f"読み取り結果が JSON Lines ではありません（{number}行目）: {path}。parse_transcript.py の出力（--to jsonl）を渡してください")
        if not isinstance(item, dict):
            die(f"読み取り結果の{number}行目が発言の形ではありません: {path}")
        utterances.append(item)
    return utterances


def speakers_and_body(utterances: list) -> tuple:
    speakers = {str(u["speaker"]) for u in utterances if u.get("speaker")}
    return speakers, [str(u.get("text") or "") for u in utterances]


def load_transcript(path: str) -> tuple:
    """読み取り結果から、話者の集まりと本文の一覧を返す。"""
    return speakers_and_body(load_utterances(path))


def names_from(value: object) -> list:
    """参加者の欄（文字・一覧・{"社内": [...]} の形）から、名前の一覧を取り出す。"""
    if value is None:
        return []
    if isinstance(value, dict):
        return [n for v in value.values() for n in names_from(v)]
    if isinstance(value, list):
        return [n for v in value for n in names_from(v)]
    names = []
    for n in re.split(r"[、,，/／\n]", str(value)):
        names.extend(_split_dotted(n.strip()) if n.strip() else [])
    return names


_KANJI_NAME = re.compile(r"[\u4e00-\u9fff々〆ヶ]{1,4}(?:[ \u3000]+[\u4e00-\u9fff々〆ヶ]{1,4})?")


def _split_dotted(name: str) -> list:
    """「田中・佐藤」は2人に分ける。どの側も漢字の名前（1〜4字、「姓 名」も可）のときだけ。
    「ジョン・スミス」のようなカタカナの名前は1人のまま。"""
    if "・" not in name:
        return [name]
    parts = [p.strip() for p in name.split("・")]
    if all(p and _KANJI_NAME.fullmatch(bare_name(p)) for p in parts):
        return parts
    return [name]


def _split_person(name: str) -> tuple:
    """（姓, 名）。空白で区切られていなければ（全体, ""）。空白の有無・全角半角の空白は区別しない。"""
    parts = bare_name(name).split()
    if len(parts) >= 2:
        return squash(parts[0]), squash("".join(parts[1:]))
    return squash(bare_name(name)), ""


def known_people(speakers: object, participants: object = ()) -> set:
    """話者と参加者の名前を（姓, 名）の集まりにする。名が分からない人は（姓, ""）。"""
    people = set()
    for name in list(speakers) + list(participants):
        person = _split_person(str(name))
        if person[0]:
            people.add(person)
    return people


def owner_problem(name: str, people: set, body_text: str) -> Optional[str]:
    """担当の名前（敬称なし）を、話者・参加者・本文と突き合わせる。問題なければ None、あれば要確認の文。

    - 姓と名がある担当（「田中 花子」「田中花子」）は、姓と名がそろって一致する人がいるときだけ認める。
      姓だけ同じ別の人（田中 太郎）とは一致させない。
    - 姓だけの担当（「田中」）は姓で一致させる。ただし同じ姓の人が2人以上いれば要確認にする。
    """
    label = name.strip()
    whole = squash(name)
    not_found = f"担当「{label}」が文字起こしに見当たりません（聞き間違い・表記ゆれの可能性）"
    surname, given = _split_person(name)
    if not given:
        # 空白なしの「田中花子」: 知っている人の姓（2文字以上）で始まり、その後ろに名があれば姓と名に分ける
        for known in sorted({s for s, _ in people if len(s) >= 2}, key=len, reverse=True):
            if whole.startswith(known) and len(whole) > len(known):
                surname, given = known, whole[len(known):]
                break
    if given:
        if (surname, given) in people or (whole, "") in people or whole in body_text:
            return None
        others = {f"{s} {g}" for s, g in people if s == surname and g}
        # 空白なしで書かれた話者（「田中太郎」）も、同じ姓の別の人として数える
        others |= {f"{surname} {s[len(surname):]}" for s, g in people if not g and s.startswith(surname) and len(s) > len(surname)}
        others = sorted(others)
        if others:
            return f"担当「{label}」は、文字起こし・参加者の「{'・'.join(others)}」と名が違います（別の人かもしれません）"
        if (surname, "") in people:
            return f"担当「{label}」は姓だけが文字起こしにあり、名を確かめられません"
        return not_found
    same = {f"{s} {g}" for s, g in people if s == whole and g}
    same |= {f"{whole} {s[len(whole):]}" for s, g in people if not g and s.startswith(whole) and len(s) > len(whole)}
    # 本文に「田中花子さん」のように姓と名がそろって出てくる人も、同じ姓の人として数える
    same |= {f"{whole} {g}" for g in _given_names_in_body(whole, body_text)}
    same = sorted(same)
    if len(same) >= 2:
        return f"担当「{label}」と同じ姓の人が複数います（{'・'.join(same)}）。どの人か確かめてください"
    if same or (whole, "") in people or whole in body_text:
        return None
    return not_found


# 姓のすぐ後ろに来ても名ではない肩書き・呼び方。顧客の社内で使う肩書きがあればここに足す
_TITLES = {
    "部長", "課長", "係長", "社長", "主任", "先生", "専務", "常務", "次長", "室長", "店長", "所長", "会長",
    "取締役", "部長代理", "課長代理", "代理", "補佐", "先輩", "後輩", "殿", "君", "くん", "ちゃん",
}


def _given_names_in_body(surname: str, body_text: str) -> set:
    """本文（空白なし）で「姓＋漢字の名（1〜3字）＋さん・様・氏」と書かれた名を返す。肩書き（部長など）は除く。"""
    found = re.findall(re.escape(surname) + r"([\u4e00-\u9fff々〆ヶ]{1,3})(?:さん|様|さま|氏|くん|君|ちゃん)", body_text)
    return {g for g in found if g not in _TITLES}


def _body_text(body: list) -> str:
    return squash("\n".join(body))


def name_in_transcript(name: str, speakers: set, body: list, participants: object = ()) -> bool:
    """名前（敬称なし）が、話者・参加者・本文の誰かと同じ人だと言えるか。"""
    return owner_problem(name, known_people(speakers, participants), _body_text(body)) is None


def check_owners(rows: list, speakers: set, body: list, participants: object = ()) -> int:
    """宿題の担当を文字起こし・参加者と突き合わせ、問題があればその宿題の確認すること（CSV の「要確認」の列）に足す。足した件数を返す。"""
    people, body_text = known_people(speakers, participants), _body_text(body)
    added = 0
    for r in rows:
        for owner in re.split(r"[、,，/／]", r["owner"]):
            name = bare_name(owner)
            if not name or "要確認" in name or "未定" in name:
                continue
            problem = owner_problem(name, people, body_text)
            if problem:
                r["checks"].append(problem.replace(f"担当「{name.strip()}」", f"担当「{owner.strip()}」", 1))
                added += 1
    return added


# ---------------------------------------------------------------- 出典の確かめ

_TIME = re.compile(r"(\d{1,2}):(\d{2})(?::(\d{2}))?")


def _seconds(text: object) -> Optional[int]:
    m = _TIME.search(str(text or ""))
    if not m:
        return None
    a, b, c = m.groups()
    return int(a) * 3600 + int(b) * 60 + int(c) if c is not None else int(a) * 60 + int(b)


# 終わりの時刻が無い最後の発言を、始まりから何分までとみなすか
LAST_UTTERANCE_MINUTES = 10


def source_problem(source: str, utterances: list, meeting_end: Optional[int] = None,
                   tail_minutes: int = LAST_UTTERANCE_MINUTES) -> Optional[str]:
    """出典（「00:12:30 山田 太郎」のような時刻と話者）が文字起こしにあるか。問題なければ None、あれば要確認の文。

    時刻があれば、その時刻を含む発言を探し、話者も書かれていればその発言の話者と合うかを見る。
    時刻が無ければ、話者が文字起こしにいるかだけを見る。
    確かめるのは時刻と話者があることだけで、その発言が決定や宿題の裏付けになっているか（中身）は確かめない。

    終わりの時刻が無い最後の発言は、会議の終わり（meeting_end: 文字起こしの始まりからの秒数）が分かればそこまで、
    分からなければ始まりから tail_minutes 分までとみなす。それより後の時刻は要確認にする。
    """
    source = (source or "").strip()
    if not source:
        return "出典がありません（元の発言の時刻か話者を書いてください）"
    missing = f"出典「{source}」が文字起こしに見当たりません"
    at = _seconds(source)
    who_raw = bare_name(_TIME.sub("", source))
    who = squash(who_raw)
    speaker_of = [(u, squash(bare_name(str(u.get("speaker") or "")))) for u in utterances]

    def speaker_ok(sp: str, u: dict) -> bool:
        return not who or not sp or _same_or_surname(who_raw, bare_name(str(u.get("speaker") or "")))

    has_speakers = any(sp for _, sp in speaker_of)
    if at is None or not any(_seconds(u.get("time")) is not None for u in utterances):
        # 時刻で探せないときは、話者だけを見る（話者の無いメモでは確かめられないので通す）
        if not who or not has_speakers or any(sp and speaker_ok(sp, u) for u, sp in speaker_of):
            return None
        return missing
    starts = sorted(b for b in (_seconds(u.get("time")) for u in utterances) if b is not None)
    too_late = None
    for u, sp in speaker_of:
        begin = _seconds(u.get("time"))
        if begin is None:
            continue
        finish = _seconds(u.get("end"))
        if finish is None:
            # 終わりの時刻が無ければ、次の発言の始まりまで。最後の発言なら、会議の終わりか始まりから tail_minutes 分まで
            later = [b for b in starts if b > begin]
            if later:
                finish = later[0]
            elif meeting_end is not None and meeting_end >= begin:
                finish = meeting_end
                if at > finish and speaker_ok(sp, u):
                    too_late = (f"出典「{source}」の時刻が会議の終わり（始まりから{meeting_end // 60}分）より後で、"
                                "どの発言か確かめられません")
            else:
                finish = begin + tail_minutes * 60
                if at > finish and speaker_ok(sp, u):
                    too_late = (f"出典「{source}」の時刻が最後の発言の始まりから{tail_minutes}分より後で、"
                                "どの発言か確かめられません")
        elif finish < begin:
            finish = begin
        if begin <= at <= finish and speaker_ok(sp, u):
            return None
    return too_late or missing


_CLOCK_RANGE = re.compile(r"(\d{1,2})[:：](\d{2})\s*(?:〜|～|~|-|－|ー|―|から)\s*(\d{1,2})[:：](\d{2})")


def meeting_length_seconds(data: object) -> Optional[int]:
    """議事録の JSON の時刻（例: 「10:00〜10:30」）から会議の長さ（秒）を出す。分からなければ None。"""
    if not isinstance(data, dict):
        return None
    m = _CLOCK_RANGE.search(str(get_field(data, "time") or ""))
    if not m:
        return None
    h1, m1, h2, m2 = (int(x) for x in m.groups())
    length = (h2 * 60 + m2) - (h1 * 60 + m1)
    return length * 60 if length > 0 else None


def _same_or_surname(a: str, b: str) -> bool:
    """2つの名前（敬称なし）が同じ人を指すと言えるか。全体が同じか、短いほうが長いほうの姓とまるごと同じとき。
    「山」は「山田 太郎」の姓ではないので一致させない。空白の無い名前は、2文字以上の頭の一致を姓とみなす。"""
    sa, sb = squash(a), squash(b)
    if not sa or not sb:
        return False
    if sa == sb:
        return True
    for short, long_raw in ((sa, b), (sb, a)):
        surname, given = _split_person(long_raw)
        if given:
            if short == surname:
                return True
        elif len(short) >= 2 and len(surname) > len(short) and surname.startswith(short):
            return True
    return False


def check_sources(rows: list, utterances: list, meeting_end: Optional[int] = None) -> int:
    """宿題の出典を文字起こしと突き合わせ、問題があればその宿題の確認することに足す。足した件数を返す。"""
    added = 0
    for r in rows:
        problem = source_problem(r["source"], utterances, meeting_end)
        if problem:
            r["checks"].append(problem)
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
        utterances = load_utterances(args.transcript)
        participants = names_from(get_field(data, "participants")) if isinstance(data, dict) else []
        check_owners(rows, *speakers_and_body(utterances), participants)
        check_sources(rows, utterances, meeting_length_seconds(data))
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
