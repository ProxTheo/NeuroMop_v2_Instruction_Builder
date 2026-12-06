# NeuroMoP v2 Instruction Builder

Build an input transaction for the NeuroMoP v2 ASIC, inspect every transmitted bit, and copy a width-qualified instruction directly into a SystemVerilog testbench. All 21 commands with defined payloads are implemented. The command library also documents the reserved amplifier-test opcode.

## Launch

Extract the entire ZIP into a folder. Open a terminal in the folder containing `neuromop.py`.

**Windows**
```powershell
py -3 neuromop.py
```

**macOS or Linux**
```sh
python3 neuromop.py
```

Use Python 3.8 or later and a current desktop browser with JavaScript enabled. All Python dependencies are in the standard library. The launcher opens the GUI in the default browser through a loopback address. All assets ship with the project and work offline. Keep the terminal open during use and press **Ctrl+C** to quit. If the browser does not open, paste the printed address into its address bar. For a fixed port and manual launch, use `python3 neuromop.py --port 8765 --no-browser` (on Windows, use `py -3` in place of `python3`).

## Make an instruction

1. Choose a subsystem and command in the left sidebar. Press **/** to search by operation name, target, subsystem, or five-bit opcode. The bank label identifies the target of each command.
2. Edit the payload controls. The **P** labels show positions within the payload. Channel and switch masks expose each bit. Numeric entries accept decimal, hexadecimal with a `0x` prefix, and binary with a `0b` prefix. Inputs outside their field width disable copying and export.
3. Read **Encoded instruction** from left to right. The green field contains the five-bit opcode. The amber groups contain the payload in transmission order. **H[4:0]** indexes the header. **P[...]** indexes the payload independently.
4. Hover over or click a **Serial timing** column to inspect its pin levels and bit index. You can also tab to the diagram and use the arrow keys. Clock 0 is the lead-in. Each following column carries one bit. The release column shows where the host deasserts CONFIG_EN.
5. Use **Copy bits** for contiguous binary digits, **Copy SV literal** for an exact-width Verilog literal, or **Export** for the instruction and its pin schedule.

The initial view is a worked example with left channel 2 and DAC code 341. Other commands initially show zero-valued raw fields. These are editing defaults. The GUI issues no I/O to the chip. The browser remembers selections per operation for the current page session. Refreshing the page restores the starting example.

The landscape layout places the inputs and generated word side by side on a typical 16:9 monitor. Use a maximized browser window for the largest timing diagram. Smaller windows collapse the command library and stack the panels. Long commands can scroll vertically. The timing waveform keeps its proportions.

## Worked example

Select **Stimulation → Set stimulation amplitude → Left bank**. Choose **Ch 2** and enter **341** (`0x155`).

| Wire segment | Width | Value | Meaning |
| --- | ---: | --- | --- |
| Header H[4:0] | 5 | `00101` | OP_STM_L_SET_AMPLITUDE |
| Payload P[11:10] | 2 | `10` | Bank-local channel 2 |
| Payload P[9:0] | 10 | `0101010101` | DAC code 341 |

The resulting instruction is **`17'b00101100101010101`**. Hold CONFIG_EN high for 18 clocks. Drive zero during clock 0, shift the opcode during clocks 1–5, then shift the payload during clocks 6–17. Drop CONFIG_EN immediately after the final payload bit. The lead-in and release are excluded from the copied word.

**Zero-payload example.** OP_ADC_START copies as `5'b01110`. The lead-in plus opcode take six asserted clocks. Release CONFIG_EN after the last opcode bit.

## Pixel addressing and switch order

For a single-pixel command, use the global ID, the bank-local address, or **Address map**. The map arranges global IDs numerically in groups of 16. It illustrates address interleaving. Physical row and column coordinates are unspecified by this mapping.

- Global bit 3 chooses the bank. Zero selects left and one selects right. Editing the global ID automatically updates the opcode.
- The seven-bit transmitted address is `{p[7:4], p[2:0]}`. Pixels 7 and 15 share local address 7 in different banks. Pixel 8 is right-bank local address 0. Pixel 16 is left-bank local address 8.
- The four displayed modes follow the specification table. The encoder transmits the selected raw PIXEL_OP bits. For example, selecting global pixel 8 and mode `01` produces `10001 0000000 01`. The current RTL drives OP1_OUT high and OP2_OUT low for that code. Confirm the analog switch wiring before applying single-pixel patterns on silicon.

## Protocol-specific behavior

| Subsystem | GUI behavior |
| --- | --- |
| Stimulation | Global channel numbers and bank-local addresses appear together. Current and voltage controls are independent raw bits. DAC amplitudes are unsigned codes from 0 through 1023. |
| Amplifier | Stage 2 and 3 gain masks are raw four-bit switch patterns. The analog gain weights are TBD. ADC source selection also changes the shared SYNC mux. OP_AMP_TEST (01001) is marked reserved because its payload is TBD. |
| NTD | The output selector shows the decoded one-hot result for the two-bit input. Gain sensitivity and P1/P0/B test controls use their specified wire values. |
| Pixel array | Per-buffer selectors appear in descending local-buffer order, 3 down to 0. The right bank displays physical buffer IDs 7 down to 4. The shorting switch broadcasts to both banks. |
| ADC | Configuration accepts a raw eight-bit word. The analog bit definitions are TBD. The ADC start command broadcasts a zero-payload trigger. |
| Digital telemetry | The five-bit request triggers a separate 72-bit output snapshot. The current RTL holds SYNC high for one lead-in plus 72 data clocks. Wait until selected left-bank ADC readout has finished before requesting telemetry. |

**Protocol guide** opens framing and export details in the application. **Open the supplied architecture specification** opens the bundled source, including the complete telemetry output map, default internal timings, and open review items.

## Export formats

**Instruction JSON** includes the operation, target, field values and ranges, exact-width binary strings, SystemVerilog literal, number of asserted clocks, and cycle records. **Clock cycles CSV** uses the following columns.

| Column | Contents |
| --- | --- |
| cycle | Zero-based clock-period index. |
| config_en | Host enable level, 1 or 0. |
| serial_in | Host data level, 1 or 0. The release row has an empty cell because the level is unspecified. JSON uses null. |
| phase | Lead-in, Opcode, Payload, or Release. |
| field | Source field for each transmitted bit. Empty for framing rows. |
| bit | Header-relative or payload-relative bit index. Empty for framing rows. |

The release column marks deassertion. Its width in the diagram does not establish a minimum delay before the next transaction. The diagram describes pin levels per clock period without assuming an undocumented sampling edge.

## Project layout and verification

- `neuromop.py` launches the local GUI and serves the encoding API.
- `protocol.py` defines the operation catalog, input validation, field packing, pixel mapping, and timing records. Testbenches can import `encode` directly.
- `ui/` contains the browser interface and timing renderer.
- `operations.md` is the supplied architecture specification.
- `tests/test_protocol.py` checks opcode names and widths against the specification, known vectors for all encodable commands, field placement, input validation, and every global pixel in every mode.

Run the tests from the extracted project folder.

```sh
python -m unittest discover -s tests -v
```

An example Python call for generating a testbench vector follows.

```python
from protocol import encode

frame = encode(5, {"channel_addr": 2, "amplitude": 341})
print(frame["verilog"])  # 17'b00101100101010101
```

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
