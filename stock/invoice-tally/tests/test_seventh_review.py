"""7回目の見直し（2026-12-04、外部の監査）で直した点の再発防止。

- まとめて作る CSV の置き換えは、全部か、1つも変えないか。置き換えの途中（2つ目）で失敗しても、
  前からあったファイルは全部前の中身のまま残り、一時ファイルと控えも残らない
"""
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from helpers import core

_real_replace = os.replace


def fail_on_nth_temp_replace(n):
    """一時ファイル（.tmp）で置き換える n 回目だけ失敗する os.replace。控えから戻す置き換えはそのまま通す。"""
    calls = {"count": 0}

    def fake(src, dst, *args, **kwargs):
        if str(src).endswith(".tmp"):
            calls["count"] += 1
            if calls["count"] == n:
                raise OSError(28, "No space left on device", str(dst))
        return _real_replace(src, dst, *args, **kwargs)

    return fake, calls


class ReplaceIsAllOrNothing(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)

    def jobs(self, names):
        return [(self.tmp / name, ["見出し"], [["新しい中身"]], True) for name in names]

    def test_second_replace_fails_all_files_keep_old_content(self):
        names = ["一覧.csv", "月別.csv", "取引先別.csv"]
        for name in names:
            (self.tmp / name).write_text(f"前の{name}", encoding="utf-8")
        fake, calls = fail_on_nth_temp_replace(2)
        with mock.patch.object(core.os, "replace", side_effect=fake):
            with self.assertRaises(OSError):
                core.write_csv_all(self.jobs(names))
        self.assertEqual(calls["count"], 2)
        for name in names:
            self.assertEqual((self.tmp / name).read_text(encoding="utf-8"), f"前の{name}", name)
        # 一時ファイル（.tmp）も控え（.bak）も残らない
        self.assertEqual(sorted(p.name for p in self.tmp.iterdir()), sorted(names))

    def test_new_files_are_removed_on_failure(self):
        # 前から無かったファイルは、失敗したら消す（新しいものだけが残らない）
        (self.tmp / "月別.csv").write_text("前の月別", encoding="utf-8")
        fake, _ = fail_on_nth_temp_replace(2)
        with mock.patch.object(core.os, "replace", side_effect=fake):
            with self.assertRaises(OSError):
                core.write_csv_all(self.jobs(["一覧.csv", "月別.csv", "取引先別.csv"]))
        self.assertEqual(sorted(p.name for p in self.tmp.iterdir()), ["月別.csv"])
        self.assertEqual((self.tmp / "月別.csv").read_text(encoding="utf-8"), "前の月別")

    def test_last_replace_fails(self):
        names = ["一覧.csv", "月別.csv"]
        for name in names:
            (self.tmp / name).write_text(f"前の{name}", encoding="utf-8")
        fake, _ = fail_on_nth_temp_replace(2)
        with mock.patch.object(core.os, "replace", side_effect=fake):
            with self.assertRaises(OSError):
                core.write_csv_all(self.jobs(names))
        for name in names:
            self.assertEqual((self.tmp / name).read_text(encoding="utf-8"), f"前の{name}")
        self.assertEqual(sorted(p.name for p in self.tmp.iterdir()), sorted(names))

    def test_backups_removed_on_success(self):
        names = ["一覧.csv", "月別.csv"]
        for name in names:
            (self.tmp / name).write_text("前", encoding="utf-8")
        core.write_csv_all(self.jobs(names))
        self.assertEqual(sorted(p.name for p in self.tmp.iterdir()), sorted(names))
        for name in names:
            self.assertIn("新しい中身", (self.tmp / name).read_text(encoding="utf-8-sig"))

    def test_backup_by_copy_when_hard_link_is_not_possible(self):
        # ハードリンクが作れない場所でも、中身を写した控えで前に戻せる
        names = ["一覧.csv", "月別.csv"]
        for name in names:
            (self.tmp / name).write_text(f"前の{name}", encoding="utf-8")
        fake, _ = fail_on_nth_temp_replace(2)
        with mock.patch.object(core.os, "link", side_effect=OSError(1, "Operation not permitted")), \
                mock.patch.object(core.os, "replace", side_effect=fake):
            with self.assertRaises(OSError):
                core.write_csv_all(self.jobs(names))
        for name in names:
            self.assertEqual((self.tmp / name).read_text(encoding="utf-8"), f"前の{name}")
        self.assertEqual(sorted(p.name for p in self.tmp.iterdir()), sorted(names))

    def test_rollback_failure_keeps_backup_and_says_where(self):
        # 前に戻すのにも失敗したら、控えを消さずに残し、その場所を知らせる
        names = ["一覧.csv", "月別.csv"]
        for name in names:
            (self.tmp / name).write_text(f"前の{name}", encoding="utf-8")

        def fake(src, dst, *args, **kwargs):
            if str(src).endswith(".tmp") and str(dst).endswith("月別.csv"):
                raise OSError(28, "No space left on device", str(dst))
            if str(src).endswith(".bak"):
                raise OSError(13, "Permission denied", str(dst))
            return _real_replace(src, dst, *args, **kwargs)

        with mock.patch.object(core.os, "replace", side_effect=fake):
            with self.assertRaises(OSError) as caught:
                core.write_csv_all(self.jobs(names))
        self.assertIn("控えに残っています", caught.exception.strerror)
        backups = [p for p in self.tmp.iterdir() if p.name.endswith(".bak")]
        self.assertEqual(len(backups), 1)
        self.assertEqual(backups[0].read_text(encoding="utf-8"), "前の一覧.csv")
        self.assertFalse([p for p in self.tmp.iterdir() if p.name.endswith(".tmp")])


if __name__ == "__main__":
    unittest.main()
