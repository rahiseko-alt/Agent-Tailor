"""CSV の読み書き。文字コード（UTF-8・BOM付き UTF-8・Shift_JIS/CP932・UTF-16・EUC-JP）を自動で見分ける。

書き出しは BOM 付き UTF-8（Excel で文字化けしない）。既にあるファイルは決して上書きせず、
同じ名前があれば「名前(2).csv」のように番号を付けて新しく作る。
"""
import csv
import io
import os
import re
import sys
import tempfile
import unicodedata

from . import RosterError

# 長い備考などで読み込みが止まらないよう、1マスの上限を広げる
csv.field_size_limit(min(sys.maxsize, 2 ** 31 - 1))

OUT_ENCODINGS = {
    "utf-8": "utf-8-sig",
    "utf8": "utf-8-sig",
    "utf-8-sig": "utf-8-sig",
    "cp932": "cp932",
    "shift_jis": "cp932",
    "sjis": "cp932",
}

IN_ENCODINGS = {
    "utf-8": "utf-8-sig",
    "utf8": "utf-8-sig",
    "utf-8-sig": "utf-8-sig",
    "cp932": "cp932",
    "shift_jis": "cp932",
    "sjis": "cp932",
    "utf-16": "utf-16",
    "euc-jp": "euc_jp",
    "euc_jp": "euc_jp",
}


def _half_kana_count(text):
    return sum(1 for ch in text if "\uff61" <= ch <= "\uff9f")


def decode_bytes(data, forced=None):
    """バイト列を文字に直し、(文字, 文字コードの表示名) を返す。"""
    if forced:
        codec = IN_ENCODINGS.get(forced.lower())
        if codec is None:
            raise RosterError(
                "文字コード「%s」には対応していません。utf-8・cp932（Shift_JIS）・utf-16・euc-jp から選んでください。" % forced)
        try:
            return data.decode(codec), forced
        except UnicodeDecodeError as e:
            raise RosterError("指定の文字コード「%s」で読めませんでした（%d バイト目付近）。指定を外すと自動で見分けます。"
                              % (forced, e.start + 1))
    if data.startswith(b"\xef\xbb\xbf"):
        try:
            return data[3:].decode("utf-8"), "UTF-8（BOM付き）"
        except UnicodeDecodeError as e:
            raise RosterError("BOM付き UTF-8 のはずのファイルに読めない文字があります（%d バイト目付近）。"
                              "ファイルが壊れていないか確かめてください。" % (e.start + 1))
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        try:
            return data.decode("utf-16"), "UTF-16"
        except UnicodeDecodeError:
            raise RosterError("UTF-16 のはずのファイルが読めませんでした。CSV（UTF-8）で保存し直してください。")
    try:
        return data.decode("utf-8"), "UTF-8"
    except UnicodeDecodeError:
        pass
    sjis = euc = None
    try:
        sjis = data.decode("cp932")
    except UnicodeDecodeError:
        pass
    try:
        euc = data.decode("euc_jp")
    except UnicodeDecodeError:
        pass
    # EUC-JP のファイルは Shift_JIS としても読めてしまい、半角カナだらけになる。少ない方を選ぶ
    if sjis is not None and euc is not None and _half_kana_count(sjis) > _half_kana_count(euc):
        return euc, "EUC-JP"
    if sjis is not None:
        return sjis, "Shift_JIS（CP932）"
    if euc is not None:
        return euc, "EUC-JP"
    raise RosterError("文字コードを見分けられませんでした。Excel なら「CSV UTF-8（コンマ区切り）」で保存し直してください。")


def _guess_delimiter(text):
    first = text.split("\n", 1)[0]
    return "\t" if first.count("\t") > first.count(",") else ","


def loose(name):
    """列名の比べ方をゆるくする（全角半角・空白の違いを無視）。"""
    return "".join(unicodedata.normalize("NFKC", name).split()).casefold()


class Table:
    """読み込んだ表。rows は見出しの前の行も含むすべての行（1行 = 文字のリスト）。

    行番号は Excel で開いたときの行番号と同じ（1行目が見出しなら、最初のデータは2行目）。
    行ごとの列の数は元のまま保つ（足りない行に空のマスを足したりしない）。
    """

    def __init__(self, path, rows, encoding, delimiter, header_row=1):
        self.path = path
        self.rows = rows
        self.encoding = encoding
        self.delimiter = delimiter
        if header_row < 1 or header_row > len(rows):
            raise RosterError("見出しの行（%d行目）がありません。このファイルは %d 行です。" % (header_row, len(rows)))
        self.header_index = header_row - 1
        self.header = rows[self.header_index]
        if not any(c.strip() for c in self.header):
            raise RosterError("%d行目（見出しの行）が空です。見出しが何行目にあるかを --header-row で指定してください。" % header_row)
        # 同じ見出しには (2)・(3)… を付ける。付けた名前が、もとからある見出し（例: 氏名(2)）とぶつからないようにする
        base = [raw.strip() or "列%d" % (i + 1) for i, raw in enumerate(self.header)]
        taken = set()
        firsts = {}
        for i, name in enumerate(base):
            firsts.setdefault(name, i)
        taken.update(firsts)
        self.names = []
        for i, name in enumerate(base):
            if firsts[name] != i:
                n = 2
                while "%s(%d)" % (name, n) in taken:
                    n += 1
                name = "%s(%d)" % (name, n)
                taken.add(name)
            self.names.append(name)

    @property
    def stem(self):
        return os.path.splitext(os.path.basename(self.path))[0]

    def data(self):
        """見出しより後の行を (行番号, 行) で返す。"""
        for i in range(self.header_index + 1, len(self.rows)):
            yield i + 1, self.rows[i]

    def data_count(self):
        return len(self.rows) - self.header_index - 1

    def find_col(self, name):
        name = name.strip()
        if name in self.names:
            return self.names.index(name)
        hits = [i for i, n in enumerate(self.names) if loose(n) == loose(name)]
        if len(hits) == 1:
            return hits[0]
        if name.startswith("#") and name[1:].isdigit():
            idx = int(name[1:]) - 1
            if 0 <= idx < len(self.names):
                return idx
        if len(hits) > 1:
            raise RosterError("列「%s」に当てはまる列が %d つあります（%s）。どれか1つの列名を、そのとおりに書いてください。"
                              % (name, len(hits), "、".join(self.names[i] for i in hits)))
        raise RosterError("列「%s」が見つかりません。ファイルにある列: %s" % (name, "、".join(self.names)))


def cell(row, idx):
    return row[idx] if idx < len(row) else ""


def is_blank(row):
    return not any(c.strip() for c in row)


# 読み込む大きさの上限（重複探しは行数の2乗に近い時間がかかり、大きすぎると止まったように見えるため）
MAX_ROWS = 100000
MAX_MB = 50


def read_table(path, header_row=1, encoding=None, max_rows=MAX_ROWS, max_bytes=MAX_MB * 1024 * 1024):
    """CSV を読む。max_rows・max_bytes を超えたら止める（0 か None なら上限なし）。"""
    if not os.path.exists(path):
        raise RosterError("ファイルが見つかりません: %s" % path)
    if os.path.isdir(path):
        raise RosterError("ファイルではなくフォルダです: %s" % path)
    lower = path.lower()
    if lower.endswith((".xlsx", ".xlsm", ".xls", ".ods", ".numbers")):
        raise RosterError("Excel などの表のファイルはそのまま読めません。先に CSV に書き出してください: %s" % path)
    if max_bytes and os.path.getsize(path) > max_bytes:
        raise RosterError("ファイルが大きすぎます（%.1f MB。上限は %.1f MB）: %s。"
                          "行を分けたファイルにするか、上限を上げるときは --max-mb 100 のように指定してください。"
                          % (os.path.getsize(path) / 1048576.0, max_bytes / 1048576.0, path))
    try:
        with open(path, "rb") as f:
            data = f.read()
    except OSError as e:
        raise RosterError("ファイルを開けませんでした: %s（%s）" % (path, e.strerror or e))
    if b"\x00" in data and not data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        raise RosterError("CSV ではないファイルのようです（文字でない中身が入っています）: %s" % path)
    text, label = decode_bytes(data, encoding)
    if not text.strip():
        raise RosterError("ファイルが空です。見出しの行がありません: %s" % path)
    delimiter = _guess_delimiter(text)
    try:
        rows = list(csv.reader(io.StringIO(text, newline=""), delimiter=delimiter))
    except csv.Error as e:
        raise RosterError("CSV として読めませんでした: %s（%s）" % (path, e))
    if max_rows and len(rows) - header_row > max_rows:
        raise RosterError("行が多すぎます（データ %d 行。上限は %d 行）: %s。"
                          "ファイルを分けるか、上限を上げるときは --max-rows 200000 のように指定してください"
                          "（重複探しに時間がかかります）。" % (len(rows) - header_row, max_rows, path))
    return Table(path, rows, label, delimiter, header_row)


def unique_path(path):
    """既にあるファイルを上書きしないよう、空いている名前を返す。"""
    if not os.path.exists(path):
        return path
    base, ext = os.path.splitext(path)
    n = 2
    while os.path.exists("%s(%d)%s" % (base, n, ext)):
        n += 1
    return "%s(%d)%s" % (base, n, ext)


def output_path(out_dir, name):
    os.makedirs(out_dir, exist_ok=True)
    return unique_path(os.path.join(out_dir, name))


def check_encodable(rows, codec):
    if codec != "cp932":
        return
    bad = []
    for r, row in enumerate(rows, 1):
        for c, value in enumerate(row, 1):
            for ch in value:
                try:
                    ch.encode("cp932")
                except UnicodeEncodeError:
                    bad.append("%d行目%d列目の「%s」" % (r, c, ch))
                    break
            if len(bad) >= 5:
                break
        if len(bad) >= 5:
            break
    if bad:
        raise RosterError("Shift_JIS で書けない文字があります: %s。--out-encoding utf-8 で書き出してください。" % "、".join(bad))


_PLAIN_NUMBER = re.compile(r"^[+-]?\d+(\.\d+)?$")


def safe_cell(value):
    """Excel・スプレッドシートで式として動く値の頭に ' を付ける（CSV の数式注入の対策）。

    対象: 先頭がタブ・改行（CR・LF）の値と、最初の空白でない文字が = + - @ の値（議事録メーカーと同じ決まり）。
    全角の「＝＋－＠」も日本語の Excel では式になるので、その1文字を NFKC でそろえてから見る。
    ただの数（-100、+5 など。前後に空白があっても）はそのまま残す。
    根拠: https://owasp.org/www-community/attacks/CSV_Injection
    """
    if not isinstance(value, str) or not value:
        return value
    if value[0] in "\t\r\n":
        return "'" + value
    body = value.lstrip()
    if not body:
        return value
    head = unicodedata.normalize("NFKC", body[0])
    if head in ("=", "@"):
        return "'" + value
    if head in ("+", "-", "−") and not _PLAIN_NUMBER.match(unicodedata.normalize("NFKC", body).strip().replace("−", "-")):
        return "'" + value
    return value


def write_csv(path, rows, out_encoding="utf-8"):
    """rows を CSV に書く。書けたファイルの場所を返す。途中で失敗しても半端なファイルを残さない。"""
    codec = OUT_ENCODINGS.get(out_encoding.lower())
    if codec is None:
        raise RosterError("書き出しの文字コード「%s」には対応していません。utf-8 か cp932 を選んでください。" % out_encoding)
    rows = [[safe_cell(v) for v in row] for row in rows]
    check_encodable(rows, codec)
    path = unique_path(path)
    folder = os.path.dirname(os.path.abspath(path))
    os.makedirs(folder, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".roster-", suffix=".tmp", dir=folder)
    try:
        with os.fdopen(fd, "w", encoding=codec, newline="") as f:
            csv.writer(f, lineterminator="\r\n").writerows(rows)
        if os.path.exists(path):  # 書いている間に同じ名前ができたとき
            path = unique_path(path)
        os.rename(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise
    return path
