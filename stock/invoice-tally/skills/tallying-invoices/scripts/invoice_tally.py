#!/usr/bin/env python3
"""請求書・領収書の記録（JSON）を検査し、一覧と月別・取引先別の集計を CSV にする。

Python 3.8 以上の標準ライブラリだけで動く。書類の読み取りはしない（読み取りは Claude が行い、
1枚ごとに JSON の記録を書く）。ここでは数字の検算・重複の発見・集計・CSV 作成だけを確実に行う。

使い方:
  python3 invoice_tally.py start  請求書まとめ               今回のフォルダ（日付）を新しく作る（あれば _2・_3…）
  python3 invoice_tally.py number T8700110005901         登録番号の形と検査用の数字を確かめる
  python3 invoice_tally.py check  <記録のフォルダか JSON>  検査だけ（ファイルは作らない）
  python3 invoice_tally.py run    <記録> -o <出力フォルダ>  検査 + 一覧 CSV + 月別・取引先別の集計 CSV
                                   [--exclude <source_file>]  重複と決めた書類を集計から外す
                                   [--confirm <source_file>]  保留の書類を、利用者が確かめたうえで集計に入れる
  python3 invoice_tally.py csv    <記録> -o <CSV のファイル> 一覧 CSV だけ
  python3 invoice_tally.py summary <記録> [-o <出力フォルダ>] 集計だけ
  python3 invoice_tally.py drive-copy <ファイル> --name … --id … --url … --purpose … --base <作業の親フォルダ>
                                                          ドライブに作った・直したファイルの写しを残す

終了コード: 0 = 問題なし / 1 = 確かめてほしい点あり（ファイルは作成済み）/ 2 = 入力や指定の誤り（何も作らない）
"""
from __future__ import annotations

import argparse
import re
import sys
from datetime import date
from pathlib import Path
from typing import List, NamedTuple, Optional, Sequence

# 入れたプラグインのフォルダに __pycache__ を作らない（納品物に中身の読めないファイルを残さないため）
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

import invoice_core as core  # noqa: E402

EXIT_OK, EXIT_PROBLEMS, EXIT_INPUT = 0, 1, 2

LIST_FILE = "請求書一覧.csv"
MONTH_FILE = "月別集計.csv"
VENDOR_FILE = "取引先別集計.csv"
KOHYO_TOP = "https://www.invoice-kohyo.nta.go.jp/"
EXCEL_HELP = ("https://support.microsoft.com/en-us/office/"
              "keeping-leading-zeros-and-large-numbers-1bf7b935-36e1-4985-842f-5dfa51f85fe7")


class JapaneseArgumentParser(argparse.ArgumentParser):
    """指定の誤りを日本語で知らせる。"""

    _WORDS = (
        ("the following arguments are required", "次の指定が足りません"),
        ("unrecognized arguments", "分からない指定があります"),
        ("invalid choice", "選べない値です"),
        ("choose from", "選べるもの:"),
        ("expected one argument", "値を1つ続けて書いてください"),
        ("argument", "指定"),
    )

    def error(self, message: str) -> None:  # type: ignore[override]
        for en, ja in self._WORDS:
            message = message.replace(en, ja)
        self.print_usage(sys.stderr)
        sys.stderr.write(f"指定が正しくありません: {message}\n")
        sys.exit(EXIT_INPUT)


def _parse_today(text: Optional[str]) -> date:
    if not text:
        return date.today()
    parsed = core.parse_date(text)
    if not isinstance(parsed, date):
        raise core.InputError(f"--today の日付が読めません: {text}")
    return parsed


class Loaded(NamedTuple):
    records: List[core.Record]          # すべての書類
    tallied: List[core.Record]          # 集計に使う書類（--exclude で外したものを除く）
    related: List[core.Duplicate]       # 重複の候補と打ち消しの組
    variants: List[core.NameVariant]    # 同じ登録番号で取引先名が違う組
    shared: List[core.SharedName]       # 同じ取引先名で登録番号が違う組


def _load(args) -> Loaded:
    """記録を読んで検査し、外す書類に印を付けてから、重複の候補と打ち消しの組・取引先名の違いを各記録に書く。"""
    max_mb = getattr(args, "max_file_mb", None) or core.DEFAULT_MAX_FILE_MB
    records = core.load_records(args.records, today=_parse_today(getattr(args, "today", None)),
                                max_records=getattr(args, "max_records", None) or core.DEFAULT_MAX_RECORDS,
                                max_file_bytes=int(max_mb * 1024 * 1024))
    tallied = _apply_choices(records, getattr(args, "exclude", None) or [], getattr(args, "confirm", None) or [])
    related = core.find_duplicates(records)
    core.mark_duplicates(related)
    variants = core.find_name_variants(records)
    core.mark_name_variants(variants)
    shared = core.find_shared_names(records)
    core.mark_shared_names(shared)
    return Loaded(records, tallied, related, variants, shared)


def _apply_choices(records: List[core.Record], exclude: Sequence[str], confirm: Sequence[str]) -> List[core.Record]:
    """利用者が外すと決めた書類と、確かめて入れると決めた書類に印を付け、集計に使う記録を返す。

    目印は記録の source_file（1回のまとめの中で重ならない）。
    """
    names = {r.source_file for r in records}
    for what, chosen in (("集計から外す", exclude), ("確かめて集計に入れる", confirm)):
        missing = [name for name in chosen if name not in names]
        if missing:
            raise core.InputError(f"{what}ファイル名が記録にありません: " + ", ".join(missing)
                                  + "。一覧の「ファイル名」の列（記録の source_file）のとおりに書いてください")
    both = sorted(set(exclude) & set(confirm))
    if both:
        raise core.InputError("同じ書類を、外す指定と入れる指定の両方に書いています: " + ", ".join(both))
    for r in records:
        r.excluded = r.source_file in set(exclude)
        r.confirmed = r.source_file in set(confirm)
    return [r for r in records if not r.excluded]


def _ensure_writable(paths: Sequence[Path], overwrite: bool) -> None:
    existing = [str(p) for p in paths if p.exists()]
    if existing and not overwrite:
        raise core.InputError("同じ名前のファイルが既にあります（上書きしません）: " + ", ".join(existing)
                              + "。別の出力先にするか、上書きしてよいときだけ --overwrite を付けてください")


# ---------------------------------------------------------------- 報告の文章


def _label(r: core.Record) -> str:
    return f"{r.source_file}（{r.display_name}）"


def _files(d: core.Duplicate) -> str:
    return " と ".join(core.file_label(r) for r in d.records)


def _problem_lines(records: Sequence[core.Record], related: Sequence[core.Duplicate],
                   shared: Sequence[core.SharedName] = ()) -> List[str]:
    lines: List[str] = []
    for d in related:
        if not d.is_duplicate:
            continue
        if d.resolved:
            advice = "外し済みのため、二重には計上していません"
        elif d.level == core.DUP_SURE:
            advice = "二重に計上しないよう、どれを集計から外すか決めてください（決まるまで保留にしています）"
        else:
            advice = "同じ書類を二度読み込んでいないか確かめてください（決まるまで保留にしています）"
        lines.append(f"- [{d.level}] {_files(d)}: {d.reason}。{advice}")
    for level in (core.ERROR, core.CHECK):
        for r in records:
            for issue in r.issues:
                if issue.level == level and issue.kind == "":
                    lines.append(f"- [{level}] {_label(r)}: {issue.message}")
    for s in shared:
        lines.append(f"- [要確認] {' と '.join(r.source_file for r in s.records)}: {core.shared_name_message(s)}")
    return lines


def _memo_lines(records: Sequence[core.Record], related: Sequence[core.Duplicate],
                variants: Sequence[core.NameVariant]) -> List[str]:
    lines = [f"- [{d.level}] {_files(d)}: {d.reason}。"
             "返品・訂正なら、両方を集計に入れたままにします（差し引きされます）"
             for d in related if not d.is_duplicate]
    lines += [f"- [取引先名の違い] {' と '.join(r.source_file for r in v.records)}: {core.name_variant_message(v)}"
              for v in variants]
    lines += [f"- {_label(r)}: {i.message}" for r in records for i in r.issues
              if i.level == core.NOTE and i.kind == ""]
    return lines


def _money(value) -> str:
    return f"{int(value):,}"


def _table(rows: Sequence[core.TallyRow], first: str) -> List[str]:
    head = [first, "件数", "10%対象(税抜)", "10%消費税", "8%対象(軽減・税抜)", "8%消費税(軽減)",
            "対象外・非課税", "合計(税込)", "源泉徴収税額", "うち要確認の件数", "うち要確認の合計(税込)",
            "保留の件数", "保留の合計(税込)", "金額不足の件数"]
    out = ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
    for row in rows:
        label = row.label + (f" {row.registration}" if row.registration else "")
        cells = ([label, f"{row.count}"] + [_money(row.sums[k]) for k in core.SUM_KEYS]
                 + [f"{row.unsure}", _money(row.unsure_total),
                    f"{row.held}", _money(row.held_total), f"{row.pending}"])
        out.append("| " + " | ".join(cells) + " |")
    return out


def format_report(loaded: Loaded, with_tally: bool = False) -> str:
    """利用者に見せる報告。問題を先に、集計を後に書く。"""
    records, related = loaded.records, loaded.related
    tallied = loaded.tallied if with_tally else None
    counts = {core.RESULT_OK: 0, core.CHECK: 0, core.ERROR: 0}
    for r in records:
        counts[r.result] += 1
    duplicates = [d for d in related if d.is_duplicate]
    resolved = sum(1 for d in duplicates if d.resolved)
    lines = [f"# 請求書・領収書のまとめ: {len(records)}件"
             f"（OK {counts[core.RESULT_OK]}件・要確認 {counts[core.CHECK]}件・誤り {counts[core.ERROR]}件・"
             f"重複の候補 {len(duplicates)}組" + (f"、うち外し済み {resolved}組" if resolved else "") + "）", ""]

    problems = _problem_lines(records, related, loaded.shared)
    lines.append("## 先に確かめてほしいこと")
    lines.extend(problems or ["- ありません"])
    lines.append("")

    memos = _memo_lines(records, related, loaded.variants)
    if memos:
        lines.append("## メモ（打ち消しの組・取引先名の違い・計算で補った値など）")
        lines.extend(memos)
        lines.append("")

    if tallied is not None:
        lines.append("表の金額（経理上の合計）は、集計に入れた書類を足しています。問題の無い書類と、確かめて入れると決めた書類のほか、"
                     "【要確認】だけの書類（登録番号が無いなど）も含みます。その件数と合計は「うち要確認」に内数で出しています。"
                     "金額は書類のとおりでも、仕入税額控除の対象になるか（税務上の扱い）は、別に確かめが要ります。"
                     "【誤り】や、決まっていない重複の候補は「保留」として、金額の列に足さず、件数と合計を別に数えています。")
        lines.append("")
        lines.append("## 月別（発行日の月）")
        lines.extend(_table(core.tally(tallied, "month"), "月"))
        lines.append("")
        lines.append("## 取引先別")
        lines.extend(_table(core.tally(tallied, "vendor"), "取引先"))
        lines.append("")
        lines.append("## 全体")
        lines.extend(_table([core.grand_total(tallied)], "全体"))
        held = [r for r in tallied if r.tally_status == core.HELD]
        if held:
            lines.append(f"- 保留にした書類（{len(held)}件）: "
                         + ", ".join(f"{r.source_file}（{'・'.join(r.hold_reasons)}）" for r in held)
                         + "。金額の列（経理上の合計）には入れていません。元の書類で確かめ、二重なら外し、"
                         "書類のとおりで入れてよければ、その書類を「確かめて入れる」と指定します")
        wrong = [r.source_file for r in tallied if r.tally_status == core.INCLUDED and r.result == core.ERROR]
        if wrong:
            lines.append(f"- 確かめて【誤り】のまま合計に入れた書類（{len(wrong)}件）: " + ", ".join(wrong))
        pending = [r.source_file for r in tallied if not r.complete]
        if pending:
            lines.append(f"- 金額が読めない・決められないため合計に入れていない書類（{len(pending)}件）: "
                         + ", ".join(pending))
        excluded = [r.source_file for r in records if r.excluded]
        if excluded:
            lines.append(f"- 指定により集計から外した書類（{len(excluded)}件）: " + ", ".join(excluded))
        lines.append("")

    lines.append(f"登録番号は、形と検査用の数字だけを確かめました。登録されているか（取り消されていないか）は"
                 f"国税庁の公表サイトで確かめられます: {KOHYO_TOP}")
    return "\n".join(lines)


def _excel_advice(records: Sequence[core.Record]) -> str:
    risky = sum(1 for r in records if core.looks_numeric(r.invoice_number))
    head = (f"数や日付に見える請求書番号が {risky}件 あります。" if risky else "")
    return (f"Excel で開くときの注意: {head}ダブルクリックで開くと、0012 が 12 に、2026-11 が日付に、"
            "長い数字が「1.23E+17」のように変わることがあります。「データ」タブの「テキストまたは CSV から」で開き、"
            "「データの変換」で請求書番号の列のデータ型を「テキスト」にしてください"
            f"（Microsoft の案内: {EXCEL_HELP}）")


def _has_problems(loaded: Loaded) -> bool:
    """確かめてほしい点が残っているか（外して片づいた重複の組は数えない）。"""
    return (any(d.is_duplicate and not d.resolved for d in loaded.related)
            or any(r.result != core.RESULT_OK for r in loaded.records))


# ---------------------------------------------------------------- 各コマンド


def cmd_start(args) -> int:
    """今回のフォルダ（<親>/YYYY-MM-DD）を新しく作る。同じ日のフォルダがあれば _2・_3… にし、前の記録には触れない。"""
    parent = Path(args.parent)
    day = _parse_today(args.today).isoformat()
    for n in range(1, 1000):
        folder = parent / (day if n == 1 else f"{day}_{n}")
        if not folder.exists():
            (folder / "records").mkdir(parents=True)
            print(f"今回のフォルダ: {folder}")
            print(f"記録のフォルダ: {folder / 'records'}")
            return EXIT_OK
    raise core.InputError(f"{parent} に同じ日のフォルダが多すぎます")


def cmd_number(args) -> int:
    bad = False
    for value in args.numbers:
        shown, digits, issues = core.check_registration(value)
        if digits and not issues:
            print(f"{shown}: 形は正しく、検査用の数字も合っています。登録の状況: {core.lookup_url(digits)}")
            continue
        bad = True
        for issue in issues:
            print(f"{value}: [{issue.level}] {issue.message}")
        if digits:
            print(f"{value}: 登録の状況: {core.lookup_url(digits)}")
    return EXIT_PROBLEMS if bad else EXIT_OK


def cmd_check(args) -> int:
    loaded = _load(args)
    print(format_report(loaded))
    return EXIT_PROBLEMS if _has_problems(loaded) else EXIT_OK


def _list_job(records: Sequence[core.Record], path: Path, for_sheets: bool):
    return (path, core.CSV_COLUMNS, [core.record_row(r, for_sheets=for_sheets) for r in records], not for_sheets)


def _summary_jobs(records: Sequence[core.Record], out: Path, for_sheets: bool) -> list:
    jobs = []
    for by, name in (("month", MONTH_FILE), ("vendor", VENDOR_FILE)):
        rows = core.tally(records, by) + [core.grand_total(records)]
        header, body = core.summary_rows(rows, by, for_sheets=for_sheets)
        if by == "vendor":
            body[-1][1] = ""
        jobs.append((out / name, header, body, not for_sheets))
    return jobs


def _write_list(records: Sequence[core.Record], path: Path, for_sheets: bool) -> None:
    core.write_csv_all([_list_job(records, path, for_sheets)])


def _write_summaries(records: Sequence[core.Record], out: Path, for_sheets: bool) -> None:
    """月別と取引先別の集計を、両方書けたときだけ置き換える。"""
    core.write_csv_all(_summary_jobs(records, out, for_sheets))


def _print_files(records: Sequence[core.Record], paths: Sequence[Path], for_sheets: bool) -> None:
    print("")
    print("作ったファイル:")
    for path in paths:
        print(f"- {path}")
    if for_sheets:
        print("Google スプレッドシート向け（BOM なし。数や日付に見える請求書番号の頭に ' を付けています）")
    else:
        print(_excel_advice(records))


def cmd_csv(args) -> int:
    loaded = _load(args)
    path = Path(args.out)
    _ensure_writable([path], args.overwrite)
    path.parent.mkdir(parents=True, exist_ok=True)
    _write_list(loaded.records, path, args.for_sheets)
    print(f"一覧を書きました: {path}（{len(loaded.records)}件）")
    _print_files(loaded.records, [path], args.for_sheets)
    return EXIT_PROBLEMS if _has_problems(loaded) else EXIT_OK


def cmd_summary(args) -> int:
    loaded = _load(args)
    if args.out:
        out = Path(args.out)
        _ensure_writable([out / MONTH_FILE, out / VENDOR_FILE], args.overwrite)
        out.mkdir(parents=True, exist_ok=True)
        _write_summaries(loaded.tallied, out, args.for_sheets)
    print(format_report(loaded, with_tally=True))
    return EXIT_PROBLEMS if _has_problems(loaded) else EXIT_OK


def cmd_run(args) -> int:
    loaded = _load(args)
    out = Path(args.out)
    targets = [out / LIST_FILE, out / MONTH_FILE, out / VENDOR_FILE]
    _ensure_writable(targets, args.overwrite)
    out.mkdir(parents=True, exist_ok=True)
    # 一覧と2つの集計は、全部書けたときだけ置き換える（途中で失敗したら1つも作らない）
    core.write_csv_all([_list_job(loaded.records, targets[0], args.for_sheets)]
                       + _summary_jobs(loaded.tallied, out, args.for_sheets))
    print(format_report(loaded, with_tally=True))
    _print_files(loaded.records, targets, args.for_sheets)
    return EXIT_PROBLEMS if _has_problems(loaded) else EXIT_OK


def _folder_name(name: str) -> str:
    """ドライブ上のファイル名を、パソコンのフォルダ名に使える形にする。"""
    cleaned = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", name).strip().rstrip(".")
    if not cleaned:
        raise core.InputError("ドライブ上のファイル名が空です")
    return cleaned


def _cell(text: str) -> str:
    return text.replace("|", "｜").replace("\n", " ")


def cmd_drive_copy(args) -> int:
    """ドライブに作った・直したファイルと同じ中身を、作業の親フォルダの docs/drive/<ドライブ上のファイル名>/ に残す。"""
    source = Path(args.file)
    if not source.is_file():
        raise core.InputError(f"写すファイルが見つかりません: {source}")
    folder = Path(args.base) / "docs" / "drive" / _folder_name(args.name)
    readme = folder / "README.md"
    if readme.exists():
        match = re.search(r"^\| 識別番号（ID） \| (.*?) \|$", readme.read_text(encoding="utf-8"), re.M)
        if match and match.group(1) != _cell(args.id):
            raise core.InputError(f"{folder} には、同じ名前の別のファイル（ID {match.group(1)}）の写しがあります。"
                                  "ドライブ上のファイル名を変えて写してください")
    folder.mkdir(parents=True, exist_ok=True)
    copy = folder / (_folder_name(args.name) + source.suffix)
    data = source.read_bytes()
    core.write_atomic(copy, lambda f: f.write(data), encoding=None)
    synced = _parse_today(args.today).isoformat()
    text = "\n".join([
        f"# ドライブの写し: {_cell(args.name)}",
        "",
        "| 項目 | 中身 |",
        "| --- | --- |",
        f"| ドライブ上のファイル名 | {_cell(args.name)} |",
        f"| 識別番号（ID） | {_cell(args.id)} |",
        f"| URL | {_cell(args.url)} |",
        f"| 目的 | {_cell(args.purpose)} |",
        f"| 最後にそろえた日 | {synced} |",
        f"| 写しのファイル | {copy.name} |",
        "",
        "ドライブの同じファイルを作ったり直したりしたときは、同じ回のうちにこの写しも更新する。",
        "",
    ])
    core.write_atomic(readme, lambda f: f.write(text))
    print(f"写しを残しました: {copy}")
    print(f"説明: {readme}")
    return EXIT_OK


def positive_int(text: str) -> int:
    value = int(text)
    if value < 1:
        raise argparse.ArgumentTypeError("1 以上の数にしてください")
    return value


def positive_float(text: str) -> float:
    value = float(text)
    if not value > 0:
        raise argparse.ArgumentTypeError("0 より大きい数にしてください")
    return value


def build_parser() -> argparse.ArgumentParser:
    parser = JapaneseArgumentParser(
        prog="invoice_tally.py",
        description="請求書・領収書の記録（JSON）を検査し、一覧と月別・取引先別の集計を CSV にします。",
        epilog="終了コード: 0 = 問題なし / 1 = 確かめてほしい点あり / 2 = 入力や指定の誤り（何も作りません）",
    )
    sub = parser.add_subparsers(dest="command", metavar="命令", parser_class=JapaneseArgumentParser)
    sub.required = True

    def add_today(p: argparse.ArgumentParser) -> None:
        p.add_argument("--today", metavar="YYYY-MM-DD", help="今日の日付として使う日（既定は今日）")

    p = sub.add_parser("start", help="今回のフォルダ（<親>/YYYY-MM-DD/records）を新しく作る")
    p.add_argument("parent", metavar="親フォルダ", help="例: 請求書まとめ")
    add_today(p)
    p.set_defaults(func=cmd_start)

    p = sub.add_parser("number", help="登録番号（T と 13桁）の形と検査用の数字を確かめる")
    p.add_argument("numbers", nargs="+", metavar="登録番号")
    p.set_defaults(func=cmd_number)

    def add_records(p: argparse.ArgumentParser) -> None:
        p.add_argument("records", metavar="記録", help="1件1ファイルの JSON が入ったフォルダ、または JSON のファイル")
        add_today(p)
        p.add_argument("--max-records", type=positive_int, metavar="件数",
                       help=f"1回に読む記録の上限（既定 {core.DEFAULT_MAX_RECORDS}件）")
        p.add_argument("--max-file-mb", type=positive_float, metavar="MB",
                       help=f"記録のファイル1つの大きさの上限（既定 {core.DEFAULT_MAX_FILE_MB}MB）")

    def add_output_options(p: argparse.ArgumentParser) -> None:
        p.add_argument("--for-sheets", "--no-bom", dest="for_sheets", action="store_true",
                       help="Google スプレッドシート向けに作る（BOM なし。"
                            "数や日付に見える請求書番号の頭に ' を付ける）。既定は Excel 向け（BOM 付き）")
        p.add_argument("--overwrite", action="store_true", help="同じ名前のファイルがあっても上書きする")

    def add_exclude(p: argparse.ArgumentParser) -> None:
        p.add_argument("--exclude", action="append", default=[], metavar="ファイル名",
                       help="集計から外す書類（重複と決めたものなど）。記録の source_file の値。何度でも書ける")
        p.add_argument("--confirm", action="append", default=[], metavar="ファイル名",
                       help="保留の書類（【誤り】・重複の候補）を、利用者が確かめたうえで集計に入れる。"
                            "記録の source_file の値。何度でも書ける")

    p = sub.add_parser("check", help="検査だけ行う（ファイルは作らない）")
    add_records(p)
    p.set_defaults(func=cmd_check)

    p = sub.add_parser("csv", help="一覧の CSV を作る")
    add_records(p)
    p.add_argument("-o", "--out", required=True, metavar="CSV", help="作る CSV のファイル名")
    add_output_options(p)
    p.set_defaults(func=cmd_csv)

    p = sub.add_parser("summary", help="月別・取引先別に集計する")
    add_records(p)
    p.add_argument("-o", "--out", metavar="フォルダ", help="集計の CSV を作るフォルダ（省くと画面に出すだけ）")
    add_output_options(p)
    add_exclude(p)
    p.set_defaults(func=cmd_summary)

    p = sub.add_parser("run", help="検査・一覧・集計をまとめて行う")
    add_records(p)
    p.add_argument("-o", "--out", required=True, metavar="フォルダ", help="CSV を作るフォルダ")
    add_output_options(p)
    add_exclude(p)
    p.set_defaults(func=cmd_run)

    p = sub.add_parser("drive-copy", help="ドライブに作った・直したファイルの写しを docs/drive/<名前>/ に残す")
    p.add_argument("file", metavar="ファイル", help="ドライブに上げたものと同じ中身のファイル（CSV や Markdown）")
    p.add_argument("--name", required=True, metavar="名前", help="ドライブ上のファイル名")
    p.add_argument("--id", required=True, metavar="ID", help="ドライブ上のファイルの識別番号")
    p.add_argument("--url", required=True, metavar="URL", help="ドライブ上のファイルの URL")
    p.add_argument("--purpose", required=True, metavar="目的", help="何のためのファイルか（1行）")
    p.add_argument("--base", required=True, metavar="作業の親フォルダ",
                   help="docs/drive/ を作る場所（請求書まとめ/ がある、作業の親フォルダ。いつも指定する）")
    add_today(p)
    p.set_defaults(func=cmd_drive_copy)
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            # Windows では画面やパイプの文字コードが cp932・cp1252 などになり、日本語が化けたり止まったりするため、
            # いつも UTF-8 で出す（出せない文字があっても止まらない）
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    args = build_parser().parse_args(argv)
    try:
        return args.func(args)
    except core.InputError as exc:
        sys.stderr.write(f"入力の誤り: {exc}\n")
        return EXIT_INPUT
    except OSError as exc:
        sys.stderr.write(f"ファイルを読み書きできません: {exc.filename}（{exc.strerror}）\n")
        return EXIT_INPUT


if __name__ == "__main__":
    sys.exit(main())
