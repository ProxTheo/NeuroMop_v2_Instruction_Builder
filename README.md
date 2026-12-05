## Launch

Extract the entire ZIP into a folder. Open a terminal in the folder containing "neuromop.py".

----------------- Windows ----------------

py -3 neuromop.py


----------------- Linux ----------------

python3 neuromop.py


Use Python 3.8 or later and a current desktop browser with JavaScript enabled. All Python dependencies are in the standard library. The launcher opens the GUI in the default browser through a loopback address. All assets ship with the project and work offline. Keep the terminal open during use and press "Ctrl+C" to quit. If the browser does not open, paste the printed address into its address bar. For a fixed port and manual launch, use "python3 neuromop.py --port 8765 --no-browser" (on Windows, use "py -3" in place of "python3").

## Make an instruction

1. Choose a subsystem and command in the left sidebar. Press search address to search by operation name, target, subsystem, or five-bit opcode. The bank label identifies the target of each command.
2. Edit the payload controls. The "P" labels show positions within the payload. Channel and switch masks expose each bit. Numeric entries accept decimal, hexadecimal with a "0x" prefix, and binary with a "0b" prefix. Inputs outside their field width disable copying and export.
3. Read "Encoded instruction" from left to right. The green field contains the five-bit opcode. The amber groups contain the payload in transmission order. "H[4:0]" indexes the header. "P[...]" indexes the payload independently.
4. Hover over or click a "Serial timing" column to inspect its pin levels and bit index. You can also tab to the diagram and use the arrow keys. Clock 0 is the lead-in. Each following column carries one bit. The release column shows where the host deasserts CONFIG_EN.
5. Use "Copy bits" for contiguous binary digits, "Copy SV literal" for an exact-width Verilog literal, or "Export" for the instruction and its pin schedule.

The initial view is a worked example with left channel 2 and DAC code 341. Other commands initially show zero-valued raw fields. These are editing defaults. The GUI issues no I/O to the chip. The browser remembers selections per operation for the current page session. Refreshing the page restores the starting example.

The landscape layout places the inputs and generated word side by side on a typical 16:9 monitor. Use a maximized browser window for the largest timing diagram. Smaller windows collapse the command library and stack the panels. Long commands can scroll vertically. The timing waveform keeps its proportions.

## Worked example

Select "Stimulation → Set stimulation amplitude → Left bank". Choose "Ch 2" and enter "341" ("0x155").

| Wire segment | Width | Value | Meaning |
| --- | ---: | --- | --- |
| Header H[4:0] | 5 | "00101" | OP_STM_L_SET_AMPLITUDE |
| Payload P[11:10] | 2 | "10" | Bank-local channel 2 |
| Payload P[9:0] | 10 | "0101010101" | DAC code 341 |

The resulting instruction is ""17'b00101100101010101"". Hold CONFIG_EN high for 18 clocks. Drive zero during clock 0, shift the opcode during clocks 1–5, then shift the payload during clocks 6–17. Drop CONFIG_EN immediately after the final payload bit. The lead-in and release are excluded from the copied word.

"Zero-payload example." OP_ADC_START copies as "5'b01110". The lead-in plus opcode take six asserted clocks. Release CONFIG_EN after the last opcode bit.

## Pixel addressing and switch order

For a single-pixel command, use the global ID, the bank-local address, or "Address map". The map arranges global IDs numerically in groups of 16. It illustrates address interleaving. Physical row and column coordinates are unspecified by this mapping.

- Global bit 3 chooses the bank. Zero selects left and one selects right. Editing the global ID automatically updates the opcode.
- The seven-bit transmitted address is "{p[7:4], p[2:0]}". Pixels 7 and 15 share local address 7 in different banks. Pixel 8 is right-bank local address 0. Pixel 16 is left-bank local address 8.
- The four displayed modes follow the specification table. The encoder transmits the selected raw PIXEL_OP bits. For example, selecting global pixel 8 and mode "01" produces "10001 0000000 01". The current RTL drives OP1_OUT high and OP2_OUT low for that code. Confirm the analog switch wiring before applying single-pixel patterns on silicon.

## Protocol-specific behavior

| Subsystem | GUI behavior |
| --- | --- |
| Stimulation | Global channel numbers and bank-local addresses appear together. Current and voltage controls are independent raw bits. DAC amplitudes are unsigned codes from 0 through 1023. |
| Amplifier | Stage 2 and 3 gain masks are raw four-bit switch patterns. The analog gain weights are TBD. ADC source selection also changes the shared SYNC mux. OP_AMP_TEST (01001) is marked reserved because its payload is TBD. |
| NTD | The output selector shows the decoded one-hot result for the two-bit input. Gain sensitivity and P1/P0/B test controls use their specified wire values. |
| Pixel array | Per-buffer selectors appear in descending local-buffer order, 3 down to 0. The right bank displays physical buffer IDs 7 down to 4. The shorting switch broadcasts to both banks. |
| ADC | Configuration accepts a raw eight-bit word. The analog bit definitions are TBD. The ADC start command broadcasts a zero-payload trigger. |
| Digital telemetry | The five-bit request triggers a separate 72-bit output snapshot. The current RTL holds SYNC high for one lead-in plus 72 data clocks. Wait until selected left-bank ADC readout has finished before requesting telemetry. |

"Protocol guide" opens framing and export details in the application. "Open the supplied architecture specification" opens the bundled source, including the complete telemetry output map, default internal timings, and open review items.

## Export formats

"Instruction JSON" includes the operation, target, field values and ranges, exact-width binary strings, SystemVerilog literal, number of asserted clocks, and cycle records. "Clock cycles CSV" uses the following columns.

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

- "neuromop.py" launches the local GUI and serves the encoding API.
- "protocol.py" defines the operation catalog, input validation, field packing, pixel mapping, and timing records. Testbenches can import "encode" directly.
- "ui/" contains the browser interface and timing renderer.
- "operations.md" is the supplied architecture specification.
- "tests/test_protocol.py" checks opcode names and widths against the specification, known vectors for all encodable commands, field placement, input validation, and every global pixel in every mode.

Run the tests from the extracted project folder.

---------------------------------
python -m unittest discover -s tests -v


An example Python call for generating a testbench vector follows.

----------------- Python ----------------
from protocol import encode

frame = encode(5, {"channel_addr": 2, "amplitude": 341})
print(frame["verilog"])  # 17'b00101100101010101


