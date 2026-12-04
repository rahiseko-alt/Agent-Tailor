#!/usr/bin/env python3
"""名簿・表の整理（roster-cleaner）。Python 3.8 以上の標準ライブラリだけで動く。

すること:
  inspect    表の中身を見て、列ごとに種類（氏名・電話など）を推し量る
  clean      表記ゆれを直した新しい表・変更記録・要確認の一覧を作る
  dupes      重複の候補を探す（行は消さない）
  match      2つの表を突き合わせる（両方にある／Aだけ／Bだけ／値が違う）
  drop-rows  利用者が「消す」と決めた行を除いた新しい表を作る

元のファイルは決して書きかえない。書き出すファイルは BOM 付き UTF-8（Excel で開ける）。
終了コード: 0 = できた / 1 = 入力の問題（ファイル・列・文字コードなど） / 2 = 指定の書き方の誤り / 3 = 思わぬ問題
"""
import argparse
import json
import math
import os
import re
import sys

sys.dont_write_bytecode = True  # 納品するフォルダに .pyc を残さない
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from roster_core import RosterError  # noqa: E402
from roster_core.clean import CHANGE_HEADER, ISSUE_HEADER, clean_table, describe_types, drop_rows, parse_rows  # noqa: E402
from roster_core.csvio import MAX_MB, MAX_ROWS, cell, is_blank, output_path, read_table, write_csv  # noqa: E402
from roster_core.dupes import (  # noqa: E402
    FUZZY_MAX_PAIRS, FUZZY_MAX_ROWS, default_rules, duplicate_rows, find_duplicates, fuzzy_pair_count, parse_rule,
)
from roster_core.normalize import TYPE_LABELS, Options, guess_type, resolve_type  # noqa: E402
from roster_core.reconcile import DEFAULT_HINT, HINT_MAX_PAIRS, reconcile  # noqa: E402
from roster_core.dupes import parse_threshold  # noqa: E402

EXIT_OK, EXIT_INPUT, EXIT_USAGE, EXIT_BUG = 0, 1, 2, 3

# ---- 日本語の使い方・誤りの表示 ---------------------------------------------

_TRANSLATE = [
    (r"the following arguments are required: (.*)", r"次の指定が足りません: \1"),
    (r"unrecognized arguments: (.*)", r"知らない指定があります: \1"),
    (r"argument (.+?): invalid choice: '?(.+?)'? \(choose from (.*)\)",
     lambda m: "%s に「%s」は選べません（選べるもの: %s）" % (m.group(1), m.group(2), m.group(3).replace("'", ""))),
    (r"argument (.+?): expected one argument", r"\1 の後ろに値を書いてください"),
    (r"argument (.+?): invalid (\w+) value: (.*)", r"\1 の値 \3 が読めません"),
    (r"argument (.+?): not allowed with argument (.*)", r"\1 と \2 は一緒に使えません"),
    (r"ambiguous option: (.*?) could match (.*)", r"\1 がどの指定か決まりません（候補: \2）"),
    (r"argument (.+?): (.*)", r"\1: \2"),
]


class _Formatter(argparse.RawDescriptionHelpFormatter):
    def add_usage(self, usage, actions, groups, prefix=None):
        return super().add_usage(usage, actions, groups, "使い方: " if prefix is None else prefix)


class JaParser(argparse.ArgumentParser):
    def __init__(self, *args, **kwargs):
        kwargs.setdefault("formatter_class", _Formatter)
        kwargs["add_help"] = False
        super().__init__(*args, **kwargs)
        self._positionals.title = "必ず書くもの"
        self._optionals.title = "選べる指定"
        self.add_argument("-h", "--help", action="help", help="この説明を出して終わる")

    def error(self, message):
        for pattern, repl in _TRANSLATE:
            message = re.sub(pattern, repl, message)
        self.print_usage(sys.stderr)
        sys.stderr.write("指定の誤り: %s\n「-h」を付けると説明が出ます。\n" % message)
        sys.exit(EXIT_USAGE)


SPACE_CHOICES = {"全角": "full", "半角": "half"}
KANA_CHOICES = {"自動": "auto", "カタカナ": "katakana", "ひらがな": "hiragana", "そのまま": "keep"}
ADDRESS_CHOICES = {"そのまま": "keep", "ハイフン": "hyphen"}
TYPE_HELP = "・".join(dict.fromkeys(TYPE_LABELS.values()))


def _not_negative(convert, unit):
    def check(text):
        try:
            v = convert(text)
        except ValueError:
            raise argparse.ArgumentTypeError("値 %s が読めません（0 以上の%sで書いてください）" % (text, unit))
        if not math.isfinite(v):
            raise argparse.ArgumentTypeError("値 %s は使えません。0 以上のふつうの%sで書いてください（0 は上限なし）" % (text, unit))
        if v < 0:
            raise argparse.ArgumentTypeError("値 %s は使えません。0 以上の%sで書いてください（0 は上限なし）" % (text, unit))
        return v
    return check


def _common(p, out=True):
    p.add_argument("--header-row", type=int, default=1, metavar="行",
                   help="見出しがある行の番号（ふつうは 1。上に表題の行があるときに使う）")
    p.add_argument("--in-encoding", metavar="文字コード",
                   help="読み込む文字コード（ふつうは自動で見分けるので不要。utf-8・cp932・utf-16・euc-jp）")
    p.add_argument("--max-rows", type=_not_negative(int, "整数"), default=MAX_ROWS, metavar="行数",
                   help="読み込むデータの行数の上限（ふつうは %d。0 で上限なし）" % MAX_ROWS)
    p.add_argument("--max-mb", type=_not_negative(float, "数"), default=MAX_MB, metavar="MB",
                   help="読み込むファイルの大きさの上限（ふつうは %d MB。0 で上限なし）" % MAX_MB)
    if out:
        p.add_argument("--out-dir", metavar="フォルダ", help="書き出す先（ふつうは元のファイルと同じフォルダ）")
        p.add_argument("--out-encoding", choices=["utf-8", "cp932"], default="utf-8",
                       help="書き出す文字コード（ふつうは utf-8。古い仕組みに取り込むときだけ cp932 = Shift_JIS）")


def _types_opts(p):
    p.add_argument("--col", action="append", default=[], metavar="列名=種類",
                   help="列の種類（何度でも書ける）。種類: %s。書かなければ見出しから推し量る" % TYPE_HELP)
    p.add_argument("--space", choices=list(SPACE_CHOICES), default="全角",
                   help="日本語どうしの間の空白（例: 山田　太郎）を全角にするか半角にするか（ふつうは 全角）")
    p.add_argument("--kana", choices=list(KANA_CHOICES), default="自動",
                   help="カナの列をそろえる先（自動 = 見出しがひらがなならひらがな、それ以外はカタカナ）")
    p.add_argument("--address-style", choices=list(ADDRESS_CHOICES), default="そのまま",
                   help="住所の丁目・番地・号（そのまま = 書き方を変えない、ハイフン = 1-2-3 の形にそろえる）")


def build_parser():
    p = JaParser(prog="roster.py", description=__doc__.split("\n\n")[0])
    sub = p.add_subparsers(dest="command", title="すること", metavar="すること", parser_class=JaParser)
    sub.required = True

    s = sub.add_parser("inspect", help="表の中身を見て、列の種類を推し量る", description="表の中身を見て、列の種類を推し量る")
    s.add_argument("file", metavar="ファイル", help="CSV のファイル")
    s.add_argument("--json", action="store_true", help="結果を JSON で出す")
    _common(s, out=False)

    s = sub.add_parser("clean", help="表記ゆれを直した新しい表と変更記録を作る",
                       description="表記ゆれを直した新しい表・変更記録・要確認の一覧を作る。元のファイルは変えない。")
    s.add_argument("file", metavar="ファイル", help="CSV のファイル")
    _types_opts(s)
    _common(s)

    s = sub.add_parser("dupes", help="重複の候補を探す（行は消さない）",
                       description="重複の候補を探し、グループと理由の一覧を書き出す。行は消さない。")
    s.add_argument("file", metavar="ファイル", help="CSV のファイル（clean で整えたものがおすすめ）")
    s.add_argument("--key", action="append", default=[], metavar="列[+列]",
                   help="この列（の組み合わせ）が同じなら重複の候補（例: 電話、氏名+住所）。何度でも書ける")
    s.add_argument("--fuzzy", action="append", default=[], metavar="列[+列][:度合い]",
                   help="この列が似ていれば重複の候補（例: 氏名:0.8）。度合いを書かなければ 0.8")
    s.add_argument("--block", metavar="列[+列]",
                   help="似ているかの比べを、この列が同じ行どうしだけに絞る（例: 郵便番号）。行が多いときに速くなる")
    s.add_argument("--fuzzy-max-rows", type=_not_negative(int, "整数"), default=FUZZY_MAX_ROWS, metavar="行数",
                   help="似ているかの比べを行う行数の上限（ふつうは %d。超えたら「同じ」の比べだけを行う。0 で上限なし）"
                        % FUZZY_MAX_ROWS)
    s.add_argument("--fuzzy-max-pairs", type=_not_negative(int, "整数"), default=FUZZY_MAX_PAIRS, metavar="組",
                   help="似ているかの比べで比べる組の数の上限（ふつうは %d。似ている決まりごと・--block のまとめごとの "
                        "行数×(行数-1)÷2 の合計。超えたら「同じ」の比べだけを行う。0 で上限なし）" % FUZZY_MAX_PAIRS)
    _types_opts(s)
    _common(s)

    s = sub.add_parser("match", help="2つの表を突き合わせる",
                       description="2つの表を突き合わせ、両方にある／Aだけ／Bだけ／値が違う を1つの表に書き出す。")
    s.add_argument("file_a", metavar="ファイルA", help="1つ目の CSV")
    s.add_argument("file_b", metavar="ファイルB", help="2つ目の CSV")
    s.add_argument("--key", required=True, metavar="列[+列]",
                   help="突き合わせに使う列（A の列名。例: 顧客番号、氏名+電話）")
    s.add_argument("--pair", action="append", default=[], metavar="A列=B列",
                   help="A と B で列の名前が違うときの対応（例: 氏名=お名前）。何度でも書ける")
    s.add_argument("--compare", metavar="列,列",
                   help="比べる列（A の列名をコンマ区切り）。書かなければ両方にある列すべて")
    s.add_argument("--label-a", default="A", metavar="名前", help="A の呼び名（例: 名簿A。結果の「〇〇だけ」に使う）")
    s.add_argument("--label-b", default="B", metavar="名前", help="B の呼び名")
    s.add_argument("--hint", default=str(DEFAULT_HINT), metavar="度合い",
                   help="片方だけの行に、もう片方の似ている行を書き添える度合い（ふつうは 0.8。0 で書かない）")
    s.add_argument("--hint-max-pairs", type=_not_negative(int, "整数"), default=HINT_MAX_PAIRS, metavar="組",
                   help="似ている行の書き添えで比べる組（Aだけの行数×Bだけの行数）の上限（ふつうは %d。超えたら書き添えを省く。0 で上限なし）"
                        % HINT_MAX_PAIRS)
    s.add_argument("--header-row-b", type=int, metavar="行", help="B の見出しの行（A と違うときだけ）")
    _types_opts(s)
    _common(s)

    s = sub.add_parser("drop-rows", help="利用者が決めた行を除いた新しい表を作る",
                       description="利用者が「消す」と決めた行を除いた新しい表と、除いた行の一覧を作る。元のファイルは変えない。")
    s.add_argument("file", metavar="ファイル", help="CSV のファイル")
    s.add_argument("--rows", required=True, metavar="行番号",
                   help="除く行の番号（Excel で見た行番号。例: 5,8-10）")
    _common(s)
    return p


# ---- 共通の処理 -------------------------------------------------------------

def make_options(args):
    return Options(space=SPACE_CHOICES[args.space], kana=KANA_CHOICES[args.kana],
                   address_style=ADDRESS_CHOICES[args.address_style])


def samples(table, idx, n=50):
    out = []
    for _, row in table.data():
        v = cell(row, idx)
        if v.strip():
            out.append(v)
            if len(out) >= n:
                break
    return out


def guessed_types(table):
    types = {}
    for i, name in enumerate(table.names):
        kind = guess_type(name, samples(table, i))
        if kind:
            types[i] = kind
    return types


def parse_types(table, specs, say=print):
    """--col の指定を、列の番号 → 種類 にする。指定が無ければ見出しから推し量る。"""
    if not specs:
        types = guessed_types(table)
        if types:
            say("列の種類は見出しから推し量りました（違っていれば --col 列名=種類 で指定）: %s"
                % describe_types(table, types))
        return types
    types = {}
    for spec in specs:
        if "=" not in spec:
            raise RosterError("--col は「列名=種類」の形で書いてください（例: --col 電話番号=電話）: %s" % spec)
        name, _, word = spec.rpartition("=")
        try:
            kind = resolve_type(word)
        except ValueError:
            raise RosterError("種類「%s」は使えません。使える種類: %s" % (word, TYPE_HELP))
        types[table.find_col(name)] = kind
    return types


def load(args, path, header_row=None):
    return read_table(path, header_row or args.header_row, args.in_encoding,
                      max_rows=args.max_rows, max_bytes=int(args.max_mb * 1024 * 1024))


def out_dir(args, path):
    return args.out_dir or os.path.dirname(os.path.abspath(path))


def say_table(t):
    print("読み込み: %s（%s、データ %d 行、列 %d）" % (t.path, t.encoding, t.data_count(), len(t.names)))


# ---- すること ---------------------------------------------------------------

def cmd_inspect(args):
    t = load(args, args.file)
    cols = []
    for i, name in enumerate(t.names):
        vals = [cell(r, i) for _, r in t.data() if not is_blank(r)]
        blank = sum(1 for v in vals if not v.strip())
        kind = guess_type(name, samples(t, i))
        cols.append({"番号": i + 1, "列名": name, "推し量った種類": TYPE_LABELS.get(kind, "") if kind else "",
                     "空欄": blank, "例": [v for v in vals if v.strip()][:3]})
    blank_rows = sum(1 for _, r in t.data() if is_blank(r))
    ragged = sum(1 for _, r in t.data() if not is_blank(r) and len(r) != len(t.header))
    info = {"ファイル": t.path, "文字コード": t.encoding, "区切り": "タブ" if t.delimiter == "\t" else "コンマ",
            "見出しの行": t.header_index + 1, "データの行数": t.data_count(), "空の行": blank_rows,
            "列の数がずれている行": ragged, "列": cols}
    if args.json:
        print(json.dumps(info, ensure_ascii=False, indent=1))
        return
    print("ファイル: %s" % t.path)
    print("文字コード: %s / 区切り: %s / 見出し: %d行目 / データ: %d 行（空の行 %d）"
          % (t.encoding, info["区切り"], t.header_index + 1, t.data_count(), blank_rows))
    if ragged:
        print("注意: 列の数が見出しと違う行が %d 行あります（clean の要確認の一覧に出ます）" % ragged)
    print("列（番号. 列名 [推し量った種類] 空欄の数 例）:")
    for c in cols:
        print("  %d. %s [%s] 空欄 %d  例: %s" % (c["番号"], c["列名"], c["推し量った種類"] or "不明", c["空欄"],
                                           " / ".join(c["例"]) or "（なし）"))


def cmd_clean(args):
    t = load(args, args.file)
    say_table(t)
    types = parse_types(t, args.col)
    if not types:
        raise RosterError("直す列がありません。--col 列名=種類 で指定してください（種類: %s）" % TYPE_HELP)
    opt = make_options(args)
    new_rows, changes, issues, per_col = clean_table(t, types, opt)
    folder = out_dir(args, args.file)
    p_clean = write_csv(output_path(folder, "%s_整理済み.csv" % t.stem), new_rows, args.out_encoding)
    p_log = write_csv(output_path(folder, "%s_変更記録.csv" % t.stem), [CHANGE_HEADER] + changes, args.out_encoding)
    p_issue = write_csv(output_path(folder, "%s_要確認.csv" % t.stem), [ISSUE_HEADER] + issues, args.out_encoding)
    print("直した列: %s" % describe_types(t, types))
    print("直したマス: %d（%s）" % (len(changes), "、".join("%s %d" % kv for kv in per_col.items())))
    print("確かめてほしいマス: %d" % len(issues))
    print("書き出したファイル:")
    print("  整理済みの表: %s" % os.path.abspath(p_clean))
    print("  変更記録:     %s" % os.path.abspath(p_log))
    print("  要確認の一覧: %s" % os.path.abspath(p_issue))
    print("元のファイルは変えていません。")


def cmd_dupes(args):
    t = load(args, args.file)
    say_table(t)
    types = parse_types(t, args.col)
    rules = [parse_rule(k) for k in args.key] + [parse_rule(f, fuzzy=True) for f in args.fuzzy]
    if not rules:
        rules = default_rules({t.names[i]: k for i, k in types.items()})
        if not rules:
            raise RosterError("重複を探す列が決まりません。--key 電話 や --fuzzy 氏名 のように指定してください。")
    count = t.data_count()
    fuzzy = [r for r in rules if r.threshold is not None]
    if fuzzy and args.fuzzy_max_rows and count > args.fuzzy_max_rows:
        rules = [r for r in rules if r.threshold is None]
        print("データが %d 行あり、似ているかの比べの上限（%d 行）を超えるため、似ているかの比べは行いませんでした"
              "（%s）。「同じ」の比べは全部の行で行います。似ているかの比べも行うときは、時間がかかってよければ "
              "--fuzzy-max-rows %d のように上限を上げるか（0 で上限なし）、--block 郵便番号 のように絞ってください。"
              % (count, args.fuzzy_max_rows, "、".join("%sが似ている" % r.label for r in fuzzy),
                 max(count, args.fuzzy_max_rows * 2)))
        if not rules:
            print("「同じ」の比べの指定が無いため、重複の候補は探していません。ファイルは書き出していません。")
            return
    block = parse_rule(args.block).cols if args.block else None
    fuzzy = [r for r in rules if r.threshold is not None]
    pairs = fuzzy_pair_count(t, types, fuzzy, make_options(args), block) if fuzzy and args.fuzzy_max_pairs else 0
    if pairs > args.fuzzy_max_pairs > 0:
        rules = [r for r in rules if r.threshold is None]
        print("似ているかの比べで比べる組が {:,} 組あり、上限（{:,} 組）を超えるため、似ているかの比べは行いませんでした"
              "（{}）。「同じ」の比べは全部の行で行います。似ているかの比べも行うときは、--block 郵便番号 のように"
              "比べる範囲を絞るか、時間がかかってよければ --fuzzy-max-pairs 0 で上限をなくしてください。"
              .format(pairs, args.fuzzy_max_pairs, "、".join("%sが似ている" % r.label for r in fuzzy)))
        if not rules:
            print("「同じ」の比べの指定が無いため、重複の候補は探していません。ファイルは書き出していません。")
            return
    print("重複とみなす決まり: %s" % "、".join(
        "%sが同じ" % r.label if r.threshold is None else "%sが似ている（%d%%以上）" % (r.label, round(r.threshold * 100))
        for r in rules))
    groups = find_duplicates(t, types, rules, make_options(args), block)
    if not groups:
        print("重複の候補は見つかりませんでした。ファイルは書き出していません。")
        return
    path = write_csv(output_path(out_dir(args, args.file), "%s_重複候補.csv" % t.stem),
                     duplicate_rows(t, groups), args.out_encoding)
    by = {}
    for g in groups:
        by[g["strength"]] = by.get(g["strength"], 0) + 1
    print("重複の候補: %d グループ・%d 行（確からしさ %s）" % (
        len(groups), sum(len(g["rows"]) for g in groups),
        "、".join("%s %d" % (s, by[s]) for s in ("高", "中", "低") if s in by)))
    print("書き出したファイル: %s" % os.path.abspath(path))
    print("行は消していません。「判断」の列に残す／消すを書いてもらい、消す行は drop-rows で除いた版を作れます。")


def cmd_match(args):
    ta = load(args, args.file_a)
    tb = load(args, args.file_b, args.header_row_b)
    print("A = %s（%s、データ %d 行）" % (ta.path, ta.encoding, ta.data_count()))
    print("B = %s（%s、データ %d 行）" % (tb.path, tb.encoding, tb.data_count()))
    types_idx = parse_types(ta, args.col)
    types = {ta.names[i]: k for i, k in types_idx.items()}
    pairs = {}
    for spec in args.pair:
        if "=" not in spec:
            raise RosterError("--pair は「A の列名=B の列名」の形で書いてください: %s" % spec)
        a_name, _, b_name = spec.partition("=")
        pairs[ta.names[ta.find_col(a_name)]] = b_name.strip()
    keys = parse_rule(args.key).cols
    compare = [c.strip() for c in re.split("[,、，]", args.compare) if c.strip()] if args.compare else None
    try:
        hint = 0 if float(args.hint) == 0 else parse_threshold(args.hint)
    except ValueError:
        hint = parse_threshold(args.hint)  # 数でなければ、日本語の誤りの文を出す
    out, summary = reconcile(ta, tb, keys, types, pairs, compare, make_options(args), args.label_a, args.label_b, hint,
                             args.hint_max_pairs)
    name = "%s_と_%s_突合結果.csv" % (ta.stem, tb.stem)
    path = write_csv(output_path(out_dir(args, args.file_a), name), out, args.out_encoding)
    print("突き合わせた列: %s" % "＋".join(summary["key_cols"]))
    print("比べた列: %s" % ("、".join(summary["compare"]) or "（なし）"))
    if summary["only_a_cols"] or summary["only_b_cols"]:
        print("片方にしかない列（比べていません）: %s" % "、".join(
            ["%s（%s）" % (c, args.label_a) for c in summary["only_a_cols"]]
            + ["%s（%s）" % (c, args.label_b) for c in summary["only_b_cols"]]))
    print("結果: %s" % "、".join("%s %d" % kv for kv in summary["counts"].items()))
    print("書き出したファイル: %s" % os.path.abspath(path))
    if summary["hint_skipped"]:
        print("注意: 片方だけの行が多いため（%sだけ×%sだけで %d 組）、似ている相手の書き添えを省きました（上限 %d 組）。"
              "番号の書き方が A と B で違うなら、先に clean で書き方をそろえてください。時間がかかってもよければ "
              "--hint-max-pairs 0 で上限をなくせます。"
              % (args.label_a, args.label_b, summary["hint_pairs"], args.hint_max_pairs))


def cmd_drop_rows(args):
    t = load(args, args.file)
    say_table(t)
    picked = parse_rows(args.rows, t)
    kept, removed = drop_rows(t, picked)
    folder = out_dir(args, args.file)
    p_kept = write_csv(output_path(folder, "%s_行を除いた版.csv" % t.stem), kept, args.out_encoding)
    p_removed = write_csv(output_path(folder, "%s_除いた行.csv" % t.stem), removed, args.out_encoding)
    print("除いた行: %d 行（%s）" % (len(picked), "、".join(str(n) for n in sorted(picked))))
    print("書き出したファイル:")
    print("  行を除いた版: %s" % os.path.abspath(p_kept))
    print("  除いた行:     %s" % os.path.abspath(p_removed))
    print("元のファイルは変えていません。")


COMMANDS = {"inspect": cmd_inspect, "clean": cmd_clean, "dupes": cmd_dupes, "match": cmd_match,
            "drop-rows": cmd_drop_rows}


def main(argv=None):
    args = build_parser().parse_args(argv)
    try:
        COMMANDS[args.command](args)
    except RosterError as e:
        sys.stderr.write("エラー: %s\n" % e)
        return EXIT_INPUT
    except OSError as e:
        sys.stderr.write("エラー: ファイルを読み書きできませんでした: %s（%s）\n" % (e.filename or "", e.strerror or e))
        return EXIT_INPUT
    except KeyboardInterrupt:
        sys.stderr.write("途中で止めました。書きかけのファイルは残していません。\n")
        return EXIT_BUG
    except Exception as e:  # 思わぬ問題も、日本語で短く伝える
        sys.stderr.write("思わぬ問題が起きました（%s: %s）。元のファイルは変えていません。\n" % (type(e).__name__, e))
        return EXIT_BUG
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
