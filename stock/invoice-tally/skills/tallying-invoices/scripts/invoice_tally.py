#!/usr/bin/env python3
"""請求書・領収書の記録（JSON）を検査し、一覧と月別・取引先別の集計を CSV にする。

Python 3.8 以上の標準ライブラリだけで動く。書類の読み取りはしない（読み取りは Claude が行い、
1枚ごとに JSON の記録を書く）。ここでは数字の検算・重複の発見・集計・CSV 作成だけを確実に行う。

使い方:
  python3 invoice_tally.py number T8700110005901         登録番号の形と検査用の数字を確かめる
  python3 invoice_tally.py check  <記録のフォルダか JSON>  検査だけ（ファイルは作らない）
  python3 invoice_tally.py run    <記録> -o <出力フォルダ>  検査 + 一覧 CSV + 月別・取引先別の集計 CSV
  python3 invoice_tally.py csv    <記録> -o <CSV のファイル> 一覧 CSV だけ
  python3 invoice_tally.py summary <記録> [-o <出力フォルダ>] 集計だけ

終了コード: 0 = 問題なし / 1 = 確かめてほしい点あり（ファイルは作成済み）/ 2 = 入力や指定の誤り（何も作らない）
"""
from __future__ import annotations

import argparse
import sys
from datetime import date
from pathlib import Path
from typing import List, Optional, Sequence, Tuple

# 入れたプラグインのフォルダに __pycache__ を作らない（納品物に中身の読めないファイルを残さないため）
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

import invoice_core as core  # noqa: E402

EXIT_OK, EXIT_PROBLEMS, EXIT_INPUT = 0, 1, 2

LIST_FILE = "請求書一覧.csv"
MONTH_FILE = "月別集計.csv"
VENDOR_FILE = "取引先別集計.csv"
KOHYO_TOP = "https://www.invoice-kohyo.nta.go.jp/"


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


def _load(args) -> Tuple[List[core.Record], List[core.Duplicate]]:
    """記録を読んで検査し、重複の候補を探して各記録にも印を付ける。"""
    records = core.load_records(args.records, today=_parse_today(getattr(args, "today", None)))
    duplicates = core.find_duplicates(records)
    core.mark_duplicates(duplicates)
    return records, duplicates


def _apply_exclude(records: List[core.Record], exclude: Sequence[str]) -> List[core.Record]:
    if not exclude:
        return records
    names = {r.source_file for r in records}
    missing = [name for name in exclude if name not in names]
    if missing:
        raise core.InputError("集計から外すファイル名が記録にありません: " + ", ".join(missing))
    excluded = set(exclude)
    for r in records:
        if r.source_file in excluded:
            r.issues.append(core.Issue(core.NOTE, "指定により集計から外しました"))
    return [r for r in records if r.source_file not in excluded]


def _ensure_writable(paths: Sequence[Path], overwrite: bool) -> None:
    existing = [str(p) for p in paths if p.exists()]
    if existing and not overwrite:
        raise core.InputError("同じ名前のファイルが既にあります（上書きしません）: " + ", ".join(existing)
                              + "。別の出力先にするか、上書きしてよいときだけ --overwrite を付けてください")


# ---------------------------------------------------------------- 報告の文章


def _label(r: core.Record) -> str:
    return f"{r.source_file}（{r.display_name}）"


def _problem_lines(records: Sequence[core.Record], duplicates: Sequence[core.Duplicate]) -> List[str]:
    lines: List[str] = []
    for d in duplicates:
        files = " と ".join(r.source_file for r in d.records)
        advice = ("二重に計上しないよう、どれを集計から外すか決めてください" if d.level == core.DUP_SURE
                  else "同じ書類を二度読み込んでいないか確かめてください")
        lines.append(f"- [{d.level}] {files}: {d.reason}。{advice}")
    for level in (core.ERROR, core.CHECK):
        for r in records:
            for issue in r.issues:
                if issue.level == level and issue.kind != "duplicate":
                    lines.append(f"- [{level}] {_label(r)}: {issue.message}")
    return lines


def _money(value) -> str:
    return f"{int(value):,}"


def _table(rows: Sequence[core.TallyRow], first: str) -> List[str]:
    head = [first, "件数", "10%対象(税抜)", "10%消費税", "8%対象(軽減・税抜)", "8%消費税(軽減)",
            "対象外・非課税", "合計(税込)", "源泉徴収税額"]
    out = ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
    for row in rows:
        label = row.label + (f" {row.registration}" if row.registration else "")
        cells = [label, f"{row.count}"] + [_money(row.sums[k]) for k in core.SUM_KEYS]
        out.append("| " + " | ".join(cells) + " |")
    return out


def format_report(records: Sequence[core.Record], duplicates: Sequence[core.Duplicate],
                  tallied: Optional[Sequence[core.Record]] = None) -> str:
    """利用者に見せる報告。問題を先に、集計を後に書く。"""
    counts = {core.RESULT_OK: 0, core.CHECK: 0, core.ERROR: 0}
    for r in records:
        counts[r.result] += 1
    lines = [f"# 請求書・領収書のまとめ: {len(records)}件"
             f"（OK {counts[core.RESULT_OK]}件・要確認 {counts[core.CHECK]}件・誤り {counts[core.ERROR]}件・"
             f"重複の候補 {len(duplicates)}組）", ""]

    problems = _problem_lines(records, duplicates)
    lines.append("## 先に確かめてほしいこと")
    lines.extend(problems or ["- ありません"])
    lines.append("")

    notes = [f"- {_label(r)}: {i.message}" for r in records for i in r.issues if i.level == core.NOTE]
    if notes:
        lines.append("## メモ（計算で補った値など）")
        lines.extend(notes)
        lines.append("")

    if tallied is not None:
        kept = {id(r) for r in tallied}
        excluded = [r.source_file for r in records if id(r) not in kept]
        lines.append("## 月別（発行日の月）")
        lines.extend(_table(core.tally(tallied, "month"), "月"))
        lines.append("")
        lines.append("## 取引先別")
        lines.extend(_table(core.tally(tallied, "vendor"), "取引先"))
        lines.append("")
        lines.append("## 全体")
        lines.extend(_table([core.grand_total(tallied)], "全体"))
        pending = [r.source_file for r in tallied if not r.complete]
        if pending:
            lines.append(f"- 金額が読めない・決められないため合計に入れていない書類（{len(pending)}件）: "
                         + ", ".join(pending))
        if excluded:
            lines.append(f"- 指定により集計から外した書類（{len(excluded)}件）: " + ", ".join(excluded))
        lines.append("")

    lines.append(f"登録番号は、形と検査用の数字だけを確かめました。登録されているか（取り消されていないか）は"
                 f"国税庁の公表サイトで確かめられます: {KOHYO_TOP}")
    return "\n".join(lines)


def _has_problems(records: Sequence[core.Record], duplicates: Sequence[core.Duplicate]) -> bool:
    return bool(duplicates) or any(r.result != core.RESULT_OK for r in records)


# ---------------------------------------------------------------- 各コマンド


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
    records, duplicates = _load(args)
    print(format_report(records, duplicates))
    return EXIT_PROBLEMS if _has_problems(records, duplicates) else EXIT_OK


def _write_list(records: Sequence[core.Record], path: Path, bom: bool) -> None:
    core.write_csv(path, core.CSV_COLUMNS, [core.record_row(r) for r in records], bom=bom)


def _write_summaries(records: Sequence[core.Record], out: Path, bom: bool) -> None:
    for by, name in (("month", MONTH_FILE), ("vendor", VENDOR_FILE)):
        rows = core.tally(records, by) + [core.grand_total(records)]
        header, body = core.summary_rows(rows, by)
        if by == "vendor":
            body[-1][1] = ""
        core.write_csv(out / name, header, body, bom=bom)


def cmd_csv(args) -> int:
    records, duplicates = _load(args)
    path = Path(args.out)
    _ensure_writable([path], args.overwrite)
    path.parent.mkdir(parents=True, exist_ok=True)
    _write_list(records, path, bom=not args.no_bom)
    print(f"一覧を書きました: {path}（{len(records)}件）")
    return EXIT_PROBLEMS if _has_problems(records, duplicates) else EXIT_OK


def cmd_summary(args) -> int:
    records, duplicates = _load(args)
    tallied = _apply_exclude(records, args.exclude)
    if args.out:
        out = Path(args.out)
        _ensure_writable([out / MONTH_FILE, out / VENDOR_FILE], args.overwrite)
        out.mkdir(parents=True, exist_ok=True)
        _write_summaries(tallied, out, bom=not args.no_bom)
    print(format_report(records, duplicates, tallied))
    return EXIT_PROBLEMS if _has_problems(records, duplicates) else EXIT_OK


def cmd_run(args) -> int:
    records, duplicates = _load(args)
    tallied = _apply_exclude(records, args.exclude)
    out = Path(args.out)
    targets = [out / LIST_FILE, out / MONTH_FILE, out / VENDOR_FILE]
    _ensure_writable(targets, args.overwrite)
    out.mkdir(parents=True, exist_ok=True)
    bom = not args.no_bom
    _write_list(records, targets[0], bom)
    _write_summaries(tallied, out, bom)
    print(format_report(records, duplicates, tallied))
    print("")
    print("作ったファイル:")
    for path in targets:
        print(f"- {path}")
    return EXIT_PROBLEMS if _has_problems(records, duplicates) else EXIT_OK


def build_parser() -> argparse.ArgumentParser:
    parser = JapaneseArgumentParser(
        prog="invoice_tally.py",
        description="請求書・領収書の記録（JSON）を検査し、一覧と月別・取引先別の集計を CSV にします。",
        epilog="終了コード: 0 = 問題なし / 1 = 確かめてほしい点あり / 2 = 入力や指定の誤り（何も作りません）",
    )
    sub = parser.add_subparsers(dest="command", metavar="命令", parser_class=JapaneseArgumentParser)
    sub.required = True

    p = sub.add_parser("number", help="登録番号（T と 13桁）の形と検査用の数字を確かめる")
    p.add_argument("numbers", nargs="+", metavar="登録番号")
    p.set_defaults(func=cmd_number)

    def add_records(p: argparse.ArgumentParser) -> None:
        p.add_argument("records", metavar="記録", help="1件1ファイルの JSON が入ったフォルダ、または JSON のファイル")
        p.add_argument("--today", metavar="YYYY-MM-DD", help="「未来の日付」を見分ける基準日（既定は今日）")

    def add_output_options(p: argparse.ArgumentParser) -> None:
        p.add_argument("--no-bom", action="store_true",
                       help="BOM を付けない（Google ドライブに上げて表にするとき）。既定は Excel 向けに BOM 付き")
        p.add_argument("--overwrite", action="store_true", help="同じ名前のファイルがあっても上書きする")

    def add_exclude(p: argparse.ArgumentParser) -> None:
        p.add_argument("--exclude", action="append", default=[], metavar="ファイル名",
                       help="集計から外す書類（重複と決めたものなど）。記録の source_file の値。何度でも書ける")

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
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(errors="replace")  # Windows の画面でも止まらないように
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
