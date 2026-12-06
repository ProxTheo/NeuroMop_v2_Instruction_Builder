"""Resolve a pixel programming draft and serialize one command per configured pixel."""

import csv
import io
import json

from protocol import OPERATIONS, PIXEL_CODES, encode, pixel_address, unsigned

MODE_LABELS = tuple(option.split(" · ", 1)[1] for option in OPERATIONS[12].fields[1].options)
COLUMNS = ("global_pixel", "bank", "local_address", "address_bits", "pixel_mode",
           "pixel_op", "opcode", "operation", "instruction", "sv_literal")


def pixel_catalog():
    addresses = []
    for p in range(256):
        code, local = pixel_address(p)
        addresses.append({"global_pixel": p, "bank": "Left" if code == PIXEL_CODES[0] else "Right",
                          "local_address": local, "address_bits": f"{local:07b}", "opcode": f"{code:05b}"})
    return {"modes": MODE_LABELS, "pixels": addresses}


def resolve_draft(scope, default_mode, edits):
    """Return ascending (global ID, raw mode) pairs. An explicit mode zero is a write."""
    if scope not in ("full", "selected"):
        raise ValueError("Choose full-array or selected-pixels mode.")
    if not isinstance(edits, list) or len(edits) > 256:
        raise ValueError("Supply at most 256 pixel edits.")
    if scope == "full":
        unsigned(default_mode, 2, "Array default")
    elif default_mode is not None:
        raise ValueError("Selected-pixels mode has no default.")
    overrides = {}
    for entry in edits:
        if not isinstance(entry, list) or len(entry) != 2:
            raise ValueError("Each edit must contain a global pixel ID and a raw mode.")
        p = unsigned(entry[0], 8, "Global pixel")
        mode = unsigned(entry[1], 2, "Pixel mode")
        if p in overrides:
            raise ValueError(f"Duplicate entry for pixel {p}.")
        overrides[p] = mode
    if scope == "full":
        return [(p, overrides.get(p, default_mode)) for p in range(256)]
    if not overrides:
        raise ValueError("Set a mode on at least one pixel before exporting.")
    return sorted(overrides.items())


def export_pixels(req):
    fmt = req.get("format")
    if fmt not in ("csv", "mem", "json"):
        raise ValueError("Choose CSV, MEM, or JSON.")
    scope = req.get("scope")
    resolved = resolve_draft(scope, req.get("default_mode"), req.get("edits"))
    rows = []
    for p, mode in resolved:
        code, local = pixel_address(p)
        frame = encode(code, {"pixel_addr": local, "pixel_op": mode})
        rows.append(dict(global_pixel=p, bank=frame["target"].split()[0], local_address=local,
                         address_bits=frame["fields"][0]["bits"], pixel_mode=MODE_LABELS[mode],
                         pixel_op=frame["fields"][1]["bits"], opcode=frame["opcode"],
                         operation=frame["operation"], instruction=frame["instruction"],
                         sv_literal=frame["verilog"]))
    if fmt == "csv":
        stream = io.StringIO(newline="")
        writer = csv.DictWriter(stream, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
        body, mime = stream.getvalue(), "text/csv"
    elif fmt == "mem":
        body, mime = "".join(row["instruction"] + "\n" for row in rows), "text/plain"
    else:
        doc = {"scope": scope, "count": len(rows), "instruction_width": 14,
               "default_pixel_op": f"{req['default_mode']:02b}" if scope == "full" else None,
               "pixels": rows}
        body, mime = json.dumps(doc, indent=2) + "\n", "application/json"
    return f"neuromop_{scope}_{len(rows)}_pixels.{fmt}", body.encode("utf-8"), mime
