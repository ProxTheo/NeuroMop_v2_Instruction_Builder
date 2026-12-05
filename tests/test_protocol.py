import re
import unittest
from pathlib import Path

from protocol import OPERATIONS, encode, global_address, pixel_address


class ProtocolTests(unittest.TestCase):
    def test_catalog_matches_attached_spec(self):
        spec = (Path(__file__).resolve().parents[1] / "operations.md").read_text(encoding="utf-8")
        seen = set()
        for row in spec.splitlines():
            if not row.startswith("| `5'b"):
                continue
            cells = row.split("|")
            binary, decimal = re.search(r"5'b([01]{5}).*5'd(\d+)", cells[1]).groups()
            code = int(decimal)
            op = OPERATIONS[code]
            self.assertEqual(int(binary, 2), code)
            self.assertEqual(op.name, cells[2].strip(" `"))
            self.assertEqual(op.reserved, "TBD" in cells[6])
            if not op.reserved:
                width = int(re.search(r"\d+", cells[6]).group())
                self.assertEqual(sum(f.width for f in op.fields), width)
            seen.add(code)
        self.assertEqual(seen, set(OPERATIONS))

    def test_independent_payload_vectors(self):
        vectors = [
            (1, dict(raw_i=1, raw_v=0, stim_en=9), "101001"),
            (2, dict(raw_i=0, raw_v=1, stim_en=6), "010110"),
            (3, dict(auto_cb_en=10, raw_cb_en=1), "10101"),
            (4, dict(auto_cb_en=5, raw_cb_en=0), "01010"),
            (5, dict(channel_addr=2, amplitude=341), "10" "0101010101"),
            (6, dict(channel_addr=3, amplitude=512), "11" "1000000000"),
            (7, dict(raw_cb_en=1, stim_en=0, auto_cb_en=0, v_raw=1, i_raw=0), "10010"),
            (26, dict(stim_in=513), "1000000001"),
            (8, dict(stage_2_gain=10, stage_3_gain=5, stage_2_bypass=1, stage_3_bypass=0), "1010" "0101" "10"),
            (19, dict(adc_done_sel=2), "10"),
            (10, dict(low_gain=1), "1"),
            (11, dict(p1=1, p0=1, b=0), "110"),
            (18, dict(unit_sel=3), "11"),
            (12, dict(pixel_addr=35, pixel_op=1), "0100011" "01"),
            (17, dict(pixel_addr=127, pixel_op=2), "1111111" "10"),
            (15, dict(short_en=1), "1"),
            (20, dict(buff_sel_3=3, buff_sel_2=2, buff_sel_1=1, buff_sel_0=0), "11100100"),
            (21, dict(buff_sel_3=0, buff_sel_2=1, buff_sel_1=2, buff_sel_0=3), "00011011"),
            (13, dict(conf_word=165), "10100101"),
            (14, {}, ""), (16, {}, ""),
        ]
        self.assertEqual({code for code, _, _ in vectors}, set(OPERATIONS) - {9})
        for code, values, payload in vectors:
            with self.subTest(code=code):
                # Reverse insertion order to catch accidental dependence on GUI or JSON ordering.
                r = encode(code, dict(reversed(list(values.items()))))
                self.assertEqual(r["payload"], payload)
                self.assertEqual(r["instruction"], f"{code:05b}" + payload)
                self.assertEqual(r["verilog"], f"{5 + len(payload)}'b{code:05b}{payload}")
                c = r["cycles"]
                self.assertEqual((c[0]["config_en"], c[0]["serial_in"]), (1, 0))
                self.assertEqual((c[-1]["config_en"], c[-1]["serial_in"]), (0, None))
                self.assertEqual(sum(i["config_en"] for i in c), 6 + len(payload))
                self.assertEqual("".join(str(i["serial_in"]) for i in c[1:-1]), r["instruction"])
                self.assertEqual([i["bit"] for i in c[1:6]], list(range(4, -1, -1)))
                self.assertEqual([i["bit"] for i in c[6:-1]], list(reversed(range(len(payload)))))

    def test_field_positions(self):
        for op in OPERATIONS.values():
            if op.reserved:
                continue
            defaults = {f.key: 0 for f in op.fields}
            for field in op.fields:
                for bit in range(field.width):
                    values = dict(defaults, **{field.key: 1 << bit})
                    r = encode(op.code, values)
                    part = next(p for p in r["fields"] if p["key"] == field.key)
                    self.assertEqual(int(r["payload"], 2), 1 << (part["lo"] + bit))
                    self.assertEqual(part["hi"] - part["lo"] + 1, field.width)
                    self.assertEqual(next(c["field"] for c in r["cycles"] if c["phase"] == "Payload" and c["serial_in"]), field.key)

    def test_global_pixel_routing(self):
        for p in range(256):
            bank = 12 if p % 16 < 8 else 17
            addr = (p // 16) * 8 + p % 8
            self.assertEqual(pixel_address(p), (bank, addr))
            self.assertEqual(global_address(bank, addr), p)
            for raw_mode in range(4):
                r = encode(12, {"pixel_addr": 0, "pixel_op": raw_mode}, global_pixel=p)
                self.assertEqual(r["instruction"], f"{bank:05b}{addr:07b}{raw_mode:02b}")
                self.assertEqual(r["global_pixel"], p)

    def test_rejects_invalid_fields(self):
        for args in [(0, {}), (9, {}), (22, {}), (True, {}), (14, {"pad": 0}),
                     (5, {"amplitude": 123}), (26, {"stim_in": 1024}), (26, {"stim_in": -1}),
                     (13, {"conf_word": True}), (13, {"conf_word": 1.5}),
                     (15, {"short_en": "1"}), (14, {}, 5),
                     (12, {"pixel_addr": 0, "pixel_op": 0}, 256)]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                encode(*args)


if __name__ == "__main__":
    unittest.main()
