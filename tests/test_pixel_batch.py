import csv
import io
import json
import unittest

from pixel_batch import export_pixels, resolve_draft


class PixelBatchTests(unittest.TestCase):
    def test_full_array_all_defaults_and_addresses(self):
        for raw in range(4):
            req = dict(scope="full", default_mode=raw, edits=[], format="json")
            name, data, _ = export_pixels(req)
            doc = json.loads(data)
            self.assertEqual(doc["count"], 256)
            self.assertIn("full_256", name)
            for p, row in enumerate(doc["pixels"]):
                bank = "Left" if p % 16 < 8 else "Right"
                addr = (p // 16) * 8 + p % 8
                head = "01100" if bank == "Left" else "10001"
                self.assertEqual((row["global_pixel"], row["bank"], row["local_address"]), (p, bank, addr))
                self.assertEqual(row["instruction"], f"{head}{addr:07b}{raw:02b}")
                self.assertEqual(row["sv_literal"], "14'b" + row["instruction"])

    def test_inherit_and_override(self):
        req = dict(scope="full", default_mode=3, edits=[[255, 0], [8, 2]], format="csv")
        name, body, _ = export_pixels(req)
        rows = list(csv.DictReader(io.StringIO(body.decode())))
        self.assertEqual(len(rows), 256)
        self.assertEqual(rows[8]["instruction"], "10001" "0000000" "10")
        self.assertEqual(rows[7]["instruction"], "01100" "0000111" "11")
        self.assertEqual(rows[255]["instruction"], "10001" "1111111" "00")
        self.assertEqual(name, "neuromop_full_256_pixels.csv")

    def test_sparse_sort_and_explicit_zero_all_exports(self):
        req = dict(scope="selected", default_mode=None, edits=[[255, 3], [8, 0], [16, 2]])
        expected = ["10001" "0000000" "00", "01100" "0001000" "10", "10001" "1111111" "11"]
        for fmt in ("mem", "json", "csv"):
            name, body, _ = export_pixels(dict(req, format=fmt))
            self.assertEqual(name, "neuromop_selected_3_pixels." + fmt)
            if fmt == "mem":
                self.assertEqual(body.decode().splitlines(), expected)
            else:
                rows = json.loads(body)["pixels"] if fmt == "json" else list(csv.DictReader(io.StringIO(body.decode())))
                self.assertEqual([int(row["global_pixel"]) for row in rows], [8, 16, 255])
                self.assertEqual([row["instruction"] for row in rows], expected)

    def test_invalid_drafts(self):
        for args in [("selected", None, []), ("sparse", None, []), ("full", 4, []),
                     ("full", True, []), ("selected", 0, [[0, 0]]), ("selected", None, [[256, 2]]),
                     ("selected", None, [[10, -1]]), ("full", 1, [[7, 0], [7, 2]]),
                     ("selected", None, [[0, 0]] * 257)]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                resolve_draft(*args)
