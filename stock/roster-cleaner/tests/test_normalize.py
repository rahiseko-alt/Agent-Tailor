import sys

sys.dont_write_bytecode = True

import unittest  # noqa: E402

import support  # noqa: F401,E402
from roster_core.normalize import (Options, address_key, guess_type, kanji_to_int, normalize,  # noqa: E402
                                   resolve_type)

OPT = Options()


def n(kind, value, opt=OPT, header=""):
    return normalize(kind, value, opt, header)


class NameTest(unittest.TestCase):
    def test_spaces_and_width(self):
        r = n("name", "  山田 \u3000太郎 ")
        self.assertEqual(r.value, "山田\u3000太郎")
        self.assertEqual(r.key, "山田太郎")
        self.assertIn("空白を整えた", r.changes)
        self.assertEqual(n("name", "ﾔﾏﾀﾞ 太郎").value, "ヤマダ\u3000太郎")
        self.assertEqual(n("name", "John  Smith").value, "John Smith")
        self.assertEqual(n("name", "山田 太郎", Options(space="half")).value, "山田 太郎")

    def test_unchanged_has_no_changes(self):
        r = n("name", "山田\u3000太郎")
        self.assertEqual(r.value, "山田\u3000太郎")
        self.assertEqual(r.changes, [])
        self.assertEqual(n("name", "").value, "")

    def test_key_ignores_space_honorific_and_variant_kanji(self):
        self.assertEqual(n("name", "髙橋 一郎 様").key, n("name", "高橋一郎").key)
        self.assertEqual(n("name", "渡邊").key, n("name", "渡辺").key)

    def test_compat_ideograph_is_kept(self):
        # U+F929（互換漢字）は NFKC だと別の字に置き換わる。人名の字形を守る
        self.assertEqual(n("name", "\uf929子").value, "\uf929子")


class CompanyTest(unittest.TestCase):
    def test_legal_forms_keep_position(self):
        self.assertEqual(n("company", "㈱山田商事").value, "株式会社山田商事")
        self.assertEqual(n("company", "山田商事（株）").value, "山田商事株式会社")
        self.assertEqual(n("company", "(有) 佐藤工業").value, "有限会社佐藤工業")
        self.assertEqual(n("company", "（一社）日本名簿協会").value, "一般社団法人日本名簿協会")
        self.assertEqual(n("company", "株式会社 山田商事").value, "株式会社山田商事")

    def test_key_ignores_form_and_position(self):
        keys = {n("company", v).key for v in ("㈱山田商事", "山田商事株式会社", "株式会社\u3000山田商事", "山田商事")}
        self.assertEqual(keys, {"山田商事"})
        self.assertNotEqual(n("company", "山田商事").key, n("company", "山田物産").key)

    def test_latin_name(self):
        r = n("company", "ＡＢＣ\u3000Ｊａｐａｎ 株式会社")
        self.assertEqual(r.value, "ABC Japan 株式会社")
        self.assertEqual(r.key, "abcjapan")


class PhoneTest(unittest.TestCase):
    def test_formats(self):
        cases = {
            "0312345678": "03-1234-5678",
            "０３（１２３４）５６７８": "03-1234-5678",
            "09012345678": "090-1234-5678",
            "090 1234 5678": "090-1234-5678",
            "0466123456": "0466-12-3456",
            "0422515131": "0422-51-5131",
            "0120123456": "0120-123-456",
            "08001234567": "0800-123-4567",
            "0570000123": "0570-000-123",
            "05012345678": "050-1234-5678",
            "TEL:03-1234-5678": "03-1234-5678",
            "03ー1234ー5678": "03-1234-5678",
        }
        for raw, want in cases.items():
            with self.subTest(raw=raw):
                r = n("phone", raw)
                self.assertEqual(r.value, want)
                self.assertIsNone(r.issue)
                self.assertEqual(r.key, want.replace("-", ""))

    def test_already_good_is_unchanged(self):
        r = n("phone", "03-1234-5678")
        self.assertEqual((r.value, r.changes), ("03-1234-5678", []))
        self.assertEqual(n("phone", " 03-1234-5678 ").changes, ["前後の空白を消した"])
        self.assertEqual(n("postal", "100-0001 ").changes, ["前後の空白を消した"])

    def test_international(self):
        r = n("phone", "+81 90-1234-5678")
        self.assertEqual(r.value, "090-1234-5678")
        self.assertIn("+81 の番号を国内の書き方にした", r.changes)
        self.assertEqual(n("phone", "+81 (0)3 1234 5678").value, "03-1234-5678")

    def test_missing_leading_zero_is_fixed_and_flagged(self):
        r = n("phone", "312345678")
        self.assertEqual(r.value, "03-1234-5678")
        self.assertIn("先頭の0", r.issue)

    def test_unsure_keeps_original(self):
        for raw in ("03-1234-5678 内線12", "03-1234-5678/090-1111-2222", "12345", "+1 212 555 0100",
                    "0101234567", "FAX 03-1234-5678", "00123456789"):
            with self.subTest(raw=raw):
                r = n("phone", raw)
                self.assertEqual(r.value, raw)
                self.assertEqual(r.changes, [])
                self.assertTrue(r.issue)

    def test_blank(self):
        r = n("phone", "  ")
        self.assertEqual((r.value, r.key, r.issue), ("  ", "", None))


class PostalTest(unittest.TestCase):
    def test_formats(self):
        for raw in ("1000001", "100-0001", "〒100-0001", "１００－０００１", "〒 100 0001", "100ー0001"):
            with self.subTest(raw=raw):
                r = n("postal", raw)
                self.assertEqual(r.value, "100-0001")
                self.assertEqual(r.key, "1000001")
                self.assertIsNone(r.issue)

    def test_six_digits_flagged(self):
        r = n("postal", "600001")
        self.assertEqual(r.value, "060-0001")
        self.assertIn("0を補いました", r.issue)

    def test_unsure_keeps_original(self):
        for raw in ("123", "100-00011", "東京"):
            r = n("postal", raw)
            self.assertEqual(r.value, raw)
            self.assertTrue(r.issue)


class EmailTest(unittest.TestCase):
    def test_trim_width_domain(self):
        r = n("email", " Taro.Yamada@Example.CO.JP ")
        self.assertEqual(r.value, "Taro.Yamada@example.co.jp")
        self.assertEqual(r.key, "taro.yamada@example.co.jp")
        self.assertEqual(n("email", "ｔａｒｏ＠ｅｘａｍｐｌｅ．ｃｏｍ").value, "taro@example.com")
        self.assertEqual(n("email", "taro @ example.com").value, "taro@example.com")
        self.assertEqual(n("email", "mailto:taro@example.com").value, "taro@example.com")

    def test_invalid_keeps_original(self):
        for raw in ("taro@example,com", "taro.example.com", "a@b@example.com", "taro@example"):
            with self.subTest(raw=raw):
                r = n("email", raw)
                self.assertEqual(r.value, raw)
                self.assertTrue(r.issue)


class AddressTest(unittest.TestCase):
    def test_light_normalization(self):
        r = n("address", "東京都千代田区丸の内三丁目五番地二号")
        self.assertEqual(r.value, "東京都千代田区丸の内3丁目5番地2号")
        self.assertEqual(n("address", "大阪市北区梅田１ー２ー３").value, "大阪市北区梅田1-2-3")
        self.assertEqual(n("address", "大阪市北区梅田１－２－３\u3000梅田ビル\u3000５Ｆ").value, "大阪市北区梅田1-2-3 梅田ビル 5F")
        self.assertEqual(n("address", "札幌市中央区北一条西十二丁目").value, "札幌市中央区北一条西12丁目")

    def test_place_names_are_protected(self):
        self.assertEqual(n("address", "千代田区一番町1-2").value, "千代田区一番町1-2")
        self.assertEqual(n("address", "港区麻布十番一丁目2番3号").value, "港区麻布十番1丁目2番3号")
        self.assertEqual(n("address", "新宿区四谷三丁目").value, "新宿区四谷3丁目")

    def test_hyphen_style(self):
        opt = Options(address_style="hyphen")
        self.assertEqual(n("address", "新宿区西新宿2丁目8番1号", opt).value, "新宿区西新宿2-8-1")
        self.assertEqual(n("address", "岐阜市12番地の3", opt).value, "岐阜市12-3")
        self.assertEqual(n("address", "渋谷区1丁目2-3", opt).value, "渋谷区1-2-3")
        # 「3階」は階数なので番地につなげない
        self.assertNotIn("2-3階", n("address", "横浜市中区1丁目2番地3階", opt).value)
        self.assertEqual(n("address", "千代田区千代田1番地1", opt).value, "千代田区千代田1-1")
        self.assertEqual(n("address", "中区本町5番地3F", opt).value, "中区本町5番地3F")

    def test_key(self):
        self.assertEqual(address_key("東京都千代田区霞が関1丁目2番3号"), address_key("千代田区霞ヶ関1-2-3"))
        self.assertEqual(address_key("〒100-0001 東京都千代田区千代田１－１"), address_key("千代田区千代田1番地1"))
        self.assertNotEqual(address_key("千代田区1-2-3"), address_key("千代田区1-2-4"))

    def test_kanji_numbers(self):
        for k, v in {"三": 3, "十": 10, "十二": 12, "二十三": 23, "百五": 105, "二〇": 20}.items():
            self.assertEqual(kanji_to_int(k), v)


class KanaTest(unittest.TestCase):
    def test_half_width_and_style(self):
        self.assertEqual(n("kana", "ﾔﾏﾀﾞ ﾀﾛｳ").value, "ヤマダ\u3000タロウ")
        self.assertEqual(n("kana", "やまだ たろう").value, "ヤマダ\u3000タロウ")
        self.assertEqual(n("kana", "ヤマダ タロウ", header="ふりがな").value, "やまだ\u3000たろう")
        self.assertEqual(n("kana", "やまだ", Options(kana="keep")).value, "やまだ")
        self.assertEqual(n("kana", "やまだ たろう").key, n("kana", "ﾔﾏﾀﾞﾀﾛｳ").key)


class OtherTest(unittest.TestCase):
    def test_id_text_keep(self):
        self.assertEqual(n("id", "Ａ－００１").value, "A-001")
        self.assertEqual(n("id", "コード").value, "コード")
        self.assertEqual(n("text", "\u3000営業部  第一課 ").value, "営業部\u3000第一課")
        self.assertEqual(n("keep", " ﾃｽﾄ ").value, " ﾃｽﾄ ")

    def test_resolve_and_guess(self):
        self.assertEqual(resolve_type("電話"), "phone")
        self.assertEqual(resolve_type("Email"), "email")
        with self.assertRaises(ValueError):
            resolve_type("でんわ")
        guesses = {"顧客番号": "id", "電話番号": "phone", "携帯": "phone", "メールアドレス": "email",
                   "郵便番号": "postal", "フリガナ": "kana", "氏名カナ": "kana", "会社名": "company",
                   "氏名": "name", "会員名": "name", "住所1": "address", "備考": None, "部署名": None, "notes": None}
        for header, want in guesses.items():
            with self.subTest(header=header):
                self.assertEqual(guess_type(header), want)
        self.assertEqual(guess_type("連絡先", ["a@example.com", "b@example.com"]), "email")


if __name__ == "__main__":
    unittest.main()
