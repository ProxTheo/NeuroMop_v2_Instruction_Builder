# NeuroMoP v2 Pixel Programmer

Configure the 256 electrodes by global pixel ID. The programmer opens directly on a 16 × 16 address grid with a per-pixel inspector. The package also includes the original single-instruction builder, accessible from the top navigation.

## Run

Extract the ZIP. In the folder containing `pixel_programmer.py`, run the appropriate command.

```powershell
# Windows
py -3 pixel_programmer.py
```

```sh
# macOS or Linux
python3 pixel_programmer.py
```

Use Python 3.8+ and a current browser. The standard library is sufficient. The app serves its files on the local loopback interface and works offline. Keep the terminal open while editing. Press Ctrl+C when finished. If the browser does not open, paste the displayed address into the browser. To use a fixed port, run `python pixel_programmer.py --port 8765`. Open the URL ending in `/pixels`.

## Two programming scopes

| Action | Full array | Selected pixels |
| --- | --- | --- |
| Starting state | All 256 pixels inherit Read pixel (`00`). | All 256 cells are unconfigured, marked with a dash. |
| Click a cell | Inspect its global ID, local address, mode and serial word. | Inspect it. Its membership stays as it was. |
| Choose a mode in the inspector | Pin an override on that pixel. A corner mark identifies it. | Add this pixel to the queue. Editing it again updates its existing entry. Choosing `00` also queues a write. |
| Change the array default | Update every pixel that still inherits its setting. Explicit overrides survive, including overrides that match the new default. | Each queued pixel has its own explicit mode. |
| Cancel a per-pixel edit | **Use array default** restores inheritance. | **Remove from export** deletes that entry. |
| Export | One command for each of the 256 global IDs. | One command per queued ID. The button shows the current count and is disabled when the queue is empty. |

Switching scopes preserves both drafts independently. Refreshing the same tab restores the drafts when browser session storage is available. Export a file to keep a durable copy.

## Reading the map

Each cell shows its decimal global ID and raw two-bit mode. The 16 rows group consecutive addresses and do not imply physical electrode coordinates. Use the arrow keys for neighboring pixels, Home/End for row edges, and Ctrl+Home/End for pixels 0 and 255.

| Raw PIXEL_OP | Mode |
| --- | --- |
| 00 | Read pixel |
| 01 | Stimulation |
| 10 | Neurotransmitter detection (NTD) |
| 11 | Connect directly to pad |

The first eight pixels in each row select the left bank, the next eight the right. Bit 3 of the global ID chooses the bank. Removing this bit gives the transmitted 7-bit local address, `{p[7:4],p[2:0]}`. The left opcode is `01100` and the right opcode is `10001`. Every serial word is `opcode[4:0] + pixel_addr[6:0] + pixel_op[1:0]`, MSB first.

The inspector displays the current RTL outputs. OP1_OUT receives PIXEL_OP[0] and OP2_OUT receives PIXEL_OP[1]. The mode names follow the supplied architecture table and the raw bits are transmitted verbatim. Confirm the analog switch wiring before applying single-pixel patterns on silicon.

## Example selected export

Choose **Selected pixels**, click pixel **8**, and choose **Read pixel (00)**. Then click pixel **16** and choose **NTD (10)**. Inspecting other pixels keeps the queue at two. **Export 2 pixels** produces exactly these words, in ascending global ID order.

| Global ID | Bank | Local address | Mode | Instruction |
| ---: | --- | --- | --- | --- |
| 8 | Right | 0000000 | 00 | `10001000000000` |
| 16 | Left | 0001000 | 10 | `01100000100010` |

**CSV table** includes the global ID, bank, decimal and binary local address, mode name and bits, binary opcode, operation name, instruction bits, and sized SystemVerilog literal. When importing CSV into a spreadsheet, set binary-string columns to Text to retain leading zeros.

**MEM words** writes one 14-bit binary instruction per line, suitable for `$readmemb` into a 14-bit-wide command memory. Each memory entry is the next command in the export sequence. The command itself contains its destination pixel.

**JSON** preserves exact-width strings and includes the scope, command count, shared default (full-array mode) and individual pixel records.

Each word is a separate configuration transaction. For each word, hold CONFIG_EN high for one lead-in clock with SERIAL_IN = 0, then for the 14 data clocks. Deassert CONFIG_EN after the final mode bit before starting another transaction. The files contain command data. The app only prepares configurations and does not drive the chip.

## Verification

Run `python -m unittest discover -s tests -v` from the extracted folder. The tests check every ID in all four modes, global-to-local mapping, both full and sparse export behavior, and the underlying single-command encoder against the bundled specification.
