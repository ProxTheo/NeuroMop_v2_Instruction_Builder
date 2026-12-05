# NeuroMoP v2 - Command & Operation Specification

This document defines the serial command protocol, subsystem operations, telemetry frame format, and physical mapping rules for the **NeuroMoP v2** ASIC.

Each external command received on the `SERIAL_IN` / `CONFIG_EN` pins consists of a fixed 5-bit **Header (Operation Code)** followed by an operation-dependent **Payload** (`0` to `12` bits).

---

## 1. Protocol Structure & External Framing

### Input Serial Command Protocol (`CONFIG_EN`, `SERIAL_IN`)

```text
+---------------------------+-----------------------------------------------+
|  Header: Operation Code   |               Payload (Data)                  |
|         (5 bits)          |         (Variable length: 0 to N bits)        |
+---------------------------+-----------------------------------------------+
```

- **Clocking & Reset:** Single global chip clock (`CLK`, ~8 MHz target, aligned with the internal SAR ADC clock) and global asynchronous active-low reset (`RST_N = 0` resets all subsystems).
- **Header (Opcode):** Fixed **5-bit** field shifted MSB-first (supports up to 32 operations).
- **Framing & Lead-in Timing:** `CONFIG_EN` asserts `HIGH` exactly **1 clock cycle before** `SERIAL_IN` begins transmitting the first bit of the 5-bit Opcode header (`SERIAL_IN = 0` during the lead-in cycle). This wakes `config_router` from `IDLE` and prepares header deserialization.
- **Payload & Master-Controlled Length:** Shifted MSB-first immediately following the 5-bit header while `CONFIG_EN` remains `HIGH`. For 0-bit commands (`OP_ADC_START`, `OP_DIGITAL_TEST`), `CONFIG_EN` deasserts immediately after the 5th opcode bit.
- **Framing-Driven Deserialization (No Subsystem Bit Counters):** Subsystem configuration controllers (`stim_config`, `amp_config`, `ntd_config`, `pixel_config`) do not count payload bits internally. They shift bits into an appropriately sized shift register (`12b` max in `stim_config`, `10b` in `amp_config`, `9b` in `pixel_config`, `2b` in `ntd_config`) continuously while their routed `CONFIG_EN_*` strobe is `HIGH`. On the falling edge of `CONFIG_EN_*`, the deserialized LSB-aligned bits are atomically latched into the target output registers.
  - *No Artificial Padding:* Variable-length shorter payloads reside naturally in the lower bits of the target shift register without zero-padding.

### Output Serial Framing (`SYNC`, `ADC_SERIAL_OUT[7:0]`, `SERIAL_OUT`)

- **ADC Serializer (`serializer.sv`, placed layout):** Generates a **1-cycle active-high `SYNC` lead-in pulse** (`SERIAL_OUT = 0` during that lead-in cycle), then drops `SYNC = 0` while shifting all **10 fixed ADC bits** MSB-first over the next `10` clock cycles.
- **Digital Telemetry (`digital_test_ctrl.sv`, current RTL):** Drives `SYNC = 1'b1` for **1 lead-in cycle** (`SERIAL_OUT = 0`) + **72 telemetry payload cycles** (`73` cycles total), mirroring `CONFIG_EN` in reverse. *(Whether `digital_test_ctrl` gets a dedicated pad instead of sharing `SYNC`, or aligns to a 1-cycle `SYNC` pulse, remains an **Open Question** pending team review.)*
- **Shared `SYNC` Pad & Hazard Warning:** The chip currently exposes a single shared `SYNC` IC pad muxed inside `digital_test_ctrl`:
  - During `OP_DIGITAL_TEST` readout (`73` cycles), telemetry owns `SYNC` (`1'b1`).
  - Otherwise, `SYNC` passes through the Left-bank `serializer` framing signal selected by `ADC_DONE_SEL[1:0]` (`ADC_SYNC[ADC_DONE_SEL]`, configured via `OP_AMP_SEL_ADC`).
  - Right-bank `serializer` `SYNC` outputs are unconnected at chip-top.
  - **Overlap Hazard:** Triggering `OP_DIGITAL_TEST` while Left ADC channel `ADC_DONE_SEL` is serializing will override `SYNC = 1'b1`. Host controllers must not issue `OP_DIGITAL_TEST` while an active ADC conversion readout is in progress on the selected channel.

---

## 2. Stimulation Subsystem Operations

The ASIC features **8 stimulation channels** physically partitioned into two symmetrical banks of 4 channels each:
- **Left Bank (Channels 0–3):** Controlled by `u_stim_config_left` (`stim_config`).
- **Right Bank (Channels 4–7):** Controlled by `u_stim_config_right` (`stim_config`).

> [!NOTE]
> **Analog Unit Terminology:** A "buffer" in the pixel/stimulation architecture refers to a combined analog neurotransmitter-detection (NTD) + stimulation unit.

Side selection is resolved at the **Opcode (Header) level** by `config_router`. Single-channel stimulation test block commands (`OP_STM_TEST_BUFFER` `5'd7` and `OP_STM_TEST_AMPLITUDE` `5'd26`) route through `config_router` to `stim_test_config`.

| Opcode (5-bit) | Operation Name | Target Subsystem | Description | Payload Data Fields | Payload Width | Bit Mapping & Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `5'b00001` (`5'd1`) | `OP_STM_L_ENABLE_MODE` | Stimulation (Left) | Enables Left channels and selects Current (`I`) vs. Voltage (`V`) mode. | `raw_i` + `raw_v` + `stim_en[3:0]` | **6 bits** | `[5]`: `raw_i` (1 = Current mode)<br>`[4]`: `raw_v` (1 = Voltage mode)<br>`[3:0]`: `stim_en[3:0]` (Channel 0–3 enables) |
| `5'b00010` (`5'd2`) | `OP_STM_R_ENABLE_MODE` | Stimulation (Right) | Enables Right channels and selects Current (`I`) vs. Voltage (`V`) mode. | `raw_i` + `raw_v` + `stim_en[3:0]` | **6 bits** | `[5]`: `raw_i` (1 = Current mode)<br>`[4]`: `raw_v` (1 = Voltage mode)<br>`[3:0]`: `stim_en[3:0]` (Channel 4–7 enables) |
| `5'b00011` (`5'd3`) | `OP_STM_L_CHARGE_BAL` | Stimulation (Left) | Configures auto and raw charge balancing for Left bank. | `auto_cb_en[3:0]` + `raw_cb_en` | **5 bits** | `[4:1]`: `auto_cb_en[3:0]`<br>`[0]`: `raw_cb_en` |
| `5'b00100` (`5'd4`) | `OP_STM_R_CHARGE_BAL` | Stimulation (Right) | Configures auto and raw charge balancing for Right bank. | `auto_cb_en[3:0]` + `raw_cb_en` | **5 bits** | `[4:1]`: `auto_cb_en[3:0]`<br>`[0]`: `raw_cb_en` |
| `5'b00101` (`5'd5`) | `OP_STM_L_SET_AMPLITUDE` | Stimulation (Left) | Sets 10-bit DAC stimulation amplitude for one Left bank channel. | `channel_addr[1:0]` + `amplitude[9:0]` | **12 bits** | `[11:10]`: `channel_addr[1:0]` (0..3 -> `STIM_IN_L[0..3]`)<br>`[9:0]`: `amplitude[9:0]` |
| `5'b00110` (`5'd6`) | `OP_STM_R_SET_AMPLITUDE` | Stimulation (Right) | Sets 10-bit DAC stimulation amplitude for one Right bank channel. | `channel_addr[1:0]` + `amplitude[9:0]` | **12 bits** | `[11:10]`: `channel_addr[1:0]` (0..3 -> `STIM_IN_R[0..3]`)<br>`[9:0]`: `amplitude[9:0]` |
| `5'b00111` (`5'd7`) | `OP_STM_TEST_BUFFER` | Stimulation Test (`stim_test_config`) | Sets grouped control/mode/enable bits for the single-channel stimulation test block (`STM_TEST_TASK = 1'b0`). | `raw_cb_en` + `stim_en` + `auto_cb_en` + `v_raw` + `i_raw` | **5 bits** | `[4]`: `RAW_CB_EN`<br>`[3]`: `STIM_EN`<br>`[2]`: `AUTO_CB_EN`<br>`[1]`: `V_RAW`<br>`[0]`: `I_RAW` |
| `5'b11010` (`5'd26`) | `OP_STM_TEST_AMPLITUDE` | Stimulation Test (`stim_test_config`) | Sets 10-bit DAC stimulation amplitude for the single-channel stimulation test block (`STM_TEST_TASK = 1'b1`). | `stim_in[9:0]` | **10 bits** | `[9:0]`: `STIM_IN[9:0]` |

---

## 3. Amplifier Subsystem Operations

The Left and Right banks each instantiate a symmetric `amp_config` controller wired in **tandem** (simultaneous broadcast from `config_router`) and a symmetric `amp_readout_control` block for 8x4 pixel scanning (`ROW_SELECT[7:0]`, `COL_SELECT[3:0]`, `STAGE_2_SAMPLING`, `STAGE_3_SAMPLING`).

| Opcode (5-bit) | Operation Name | Target Subsystem | Description | Payload Data Fields | Payload Width | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `5'b01000` (`5'd8`) | `OP_AMP_SET_GAIN` | Amplifier (Tandem L+R) | Sets individual gain switches and bypass enables for Stage 2 and Stage 3. | `stage_2_gain[3:0]` + `stage_3_gain[3:0]` + `stage_2_bypass` + `stage_3_bypass` | **10 bits** | `[9:6]`: `STAGE_2_GAIN[3:0]`, `[5:2]`: `STAGE_3_GAIN[3:0]`, `[1]`: `STAGE_2_BYPASS`, `[0]`: `STAGE_3_BYPASS`. Analog gain bit weights are **Analog-defined / TBD**. |
| `5'b01001` (`5'd9`) | `OP_AMP_TEST` | Standalone Test (Optional / Planned) | Reserved opcode for separate amplifier test module. | *TBD* | *TBD* | Routes to `TARGET_NONE` in `config_router` (`op_valid = 1`). |
| `5'b10011` (`5'd19`) | `OP_AMP_SEL_ADC` | Amplifier (Tandem L+R) & `SYNC` Mux | Selects which ADC channel completion strobe triggers `amp_readout_control` and which Left `serializer` drives `SYNC`. | `adc_done_sel[1:0]` | **2 bits** | Dual role: drives `amp_readout_control.ADC_DONE_SEL` on both banks AND Left `digital_test_ctrl` shared `SYNC` mux (`ADC_SYNC[ADC_DONE_SEL]`). |

> [!NOTE]
> `amp_readout_control.sv` default timing parameters are `ADC_DONE_CYCLES=1`, `ADC_SAMPLING_CYCLES=2`, `ADC_HOLD_CYCLES=10`, `STAGE_2_SAMPLE_CYCLES=7`, and `STAGE_2_AMPLIFY_CYCLES=6` (all `~8 MHz` `CLK` cycles). Exact analog amplifier switch capacitance/settling constraints remain **Analog-defined / TBD**.

---

## 4. Neurotransmitter Detection (NTD) Operations

Two `ntd_config` instances (`u_ntd_config_left`, `u_ntd_config_right`) operate in **tandem** across both banks. Each output pad serves 4 NTD units; the 2-bit select decodes in hardware to a **4-bit one-hot** vector (`NTD_OUTPUT_SEL[3:0]`, resetting to `4'b0001`).

| Opcode (5-bit) | Operation Name | Target Subsystem | Description | Payload Data Fields | Payload Width | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `5'b01010` (`5'd10`) | `OP_NTD_SET_GAIN` | NTD (Tandem L+R) | Sets gain sensitivity mode. | `low_gain` | **1 bit** | `1` = low gain sensitivity, `0` = high gain sensitivity. |
| `5'b01011` (`5'd11`) | `OP_NTD_TEST` | NTD Test (`ntd_test_config`) | Sets 3-bit NTD test configuration `{P1, P0, B}` routed via `config_router`. | `p1` + `p0` + `b` | **3 bits** | `[2]`: `P1`, `[1]`: `P0`, `[0]`: `B`. Atomically latched on `CONFIG_EN` falling edge. |
| `5'b10010` (`5'd18`) | `OP_NTD_SEL_OUTPUT` | NTD (Tandem L+R) | Selects which of 4 NTD units connects to the output pad. | `unit_sel[1:0]` | **2 bits** | Decoded to 4-bit one-hot: `2'b00->4'b0001`, `2'b01->4'b0010`, `2'b10->4'b0100`, `2'b11->4'b1000`. |

---

## 5. Pixel Array Subsystem Operations (`pixel_config` + `pixel_latch_array`)

The 256-pixel electrode array is partitioned into two symmetrical banks of **128 pixels each** (**4 ADC channels × 8 rows × 4 columns = 128 pixels/bank**), driven by `u_pixel_config_left` + `u_pixel_latch_array_left` and `u_pixel_config_right` + `u_pixel_latch_array_right`.

### Physical Interleaved Pixel Addressing (`p` in `0..255`)

Due to symmetric physical routing across the Left and Right column/row arrays:
- **Left Bank (`p[3] == 0`):** global pixels `0–7, 16–23, 32–39, ..., 240–247`
- **Right Bank (`p[3] == 1`):** global pixels `8–15, 24–31, 40–47, ..., 248–255`
- **In-bank 7-bit address:** `PIXEL_ADDR[6:0] = {p[7:4], p[2:0]}` (`0..127`)

### Pixel Operation Mode Encoding (`PIXEL_OP` / `[OP1_OUT, OP2_OUT]`)

| Mode `[OP1_OUT, OP2_OUT]` | Pixel Function |
| :--- | :--- |
| `2'b00` | Read pixel |
| `2'b01` | Stimulation mode |
| `2'b10` | Neurotransmitter detection (NTD) mode |
| `2'b11` | Connect pixel directly to pad |

> [!WARNING]
> **Critical Pre-Tapeout Bit-Order Verification (`OP1_OUT` / `OP2_OUT`):**
> `pixel_latch_array.sv` currently latches `OP1_OUT[i] <= PIXEL_OP[0]` (LSB) and `OP2_OUT[i] <= PIXEL_OP[1]` (MSB), whereas `{OP1_OUT, OP2_OUT}` assumes `OP1` = MSB and `OP2` = LSB (for example, `PIXEL_OP = 2'b01` produces `OP1_OUT=1, OP2_OUT=0`, which matches `{OP1_OUT, OP2_OUT}` only if `OP1` is LSB). RTL was intentionally preserved pending Cadence analog schematic review; **verify `OP1_OUT` vs `OP2_OUT` switch wiring inside the analog pixel cell before sending `OP_PIXEL_*_SET_SINGLE` patterns on silicon**.

### Pixel Array Operations Table

| Opcode (5-bit) | Operation Name | Target Subsystem | Description | Payload Data Fields | Payload Width | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `5'b01100` (`5'd12`) | `OP_PIXEL_L_SET_SINGLE` | Pixel Array (Left) | Programs mode of one Left-bank pixel (`p[3] == 0`). | `pixel_addr[6:0]` + `pixel_op[1:0]` | **9 bits** | `[8:2]`: `PIXEL_ADDR[6:0]`, `[1:0]`: `PIXEL_OP[1:0]`. Pulses 1-bit `PIXEL_WE_L` for 1 cycle into `pixel_latch_array`. |
| `5'b10001` (`5'd17`) | `OP_PIXEL_R_SET_SINGLE` | Pixel Array (Right) | Programs mode of one Right-bank pixel (`p[3] == 1`). | `pixel_addr[6:0]` + `pixel_op[1:0]` | **9 bits** | `[8:2]`: `PIXEL_ADDR[6:0]`, `[1:0]`: `PIXEL_OP[1:0]`. Pulses 1-bit `PIXEL_WE_R` for 1 cycle into `pixel_latch_array`. |
| `5'b01111` (`5'd15`) | `OP_SHORT_PIXELS` | Pixel Array (Broadcast L+R) | Broadcasts pixel shorting switch state to both banks. | `short_en` | **1 bit** | `1` = pixels shorted, `0` = normal operation. |
| `5'b10100` (`5'd20`) | `OP_PIXEL_L_SEL_BUFF` | Pixel Array (Left) | Selects which NTD unit inside each combined NTD+stim buffer (`0..3`) routes to output for readout. | `buff_sel_3[1:0]` + `buff_sel_2[1:0]` + `buff_sel_1[1:0]` + `buff_sel_0[1:0]` | **8 bits** | Drives `BUFF_SEL_L_0..3[1:0]`. |
| `5'b10101` (`5'd21`) | `OP_PIXEL_R_SEL_BUFF` | Pixel Array (Right) | Selects which NTD unit inside each combined NTD+stim buffer (`4..7`) routes to output for readout. | `buff_sel_3[1:0]` + `buff_sel_2[1:0]` + `buff_sel_1[1:0]` + `buff_sel_0[1:0]` | **8 bits** | Drives `BUFF_SEL_R_0..3[1:0]`. |

---

## 6. ADC Subsystem Operations (`adc_config` & `serializer`)

Two `adc_config` controllers (Left and Right) operate in **tandem** broadcast from `config_router`, while **8 dedicated `serializer` instances** stream the 10-bit parallel SAR ADC conversions (`ADC_OUT[9:0]`) out onto the 8 dedicated external IC pins `ADC_SERIAL_OUT[7:0]` (`[3:0]` = Left Ch0–3, `[7:4]` = Right Ch4–7) whenever each `ADC_COMPLETE` strobe fires.

| Opcode (5-bit) | Operation Name | Target Subsystem | Description | Payload Data Fields | Payload Width | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `5'b01101` (`5'd13`) | `OP_ADC_CONFIG` | ADC (Tandem L+R) | Shifts 8-bit `CONF_ADC[7:0]`, sequences `RST_N_ADC`, and pulses `CLK_START_ADC`. | `conf_word[7:0]` | **8 bits** | `CONF_ADC[7:0]` bit definitions are **Analog-defined / TBD**. |
| `5'b01110` (`5'd14`) | `OP_ADC_START` | ADC (Tandem L+R) | Immediately pulses `START_ADC_L` and `START_ADC_R` HIGH for 1 clock cycle. | *None (0-bit trigger)* | **0 bits** | Deassert `CONFIG_EN` immediately after the 5th opcode bit. |

> [!NOTE]
> **`RST_N_ADC` Polarity & Sequencing (Verified against Cadence SarADC):**
> `RST_N_ADC` is **active-low**: held `1'b0` during global `!RST_N` and held `1'b1` during normal operation (`IDLE`, `SHIFT_CONFIG`, `WAIT_START_PULSE`, `WAIT_CLK_START`, `PUSH_START`). During `OP_ADC_CONFIG`, `adc_config.sv` pulses `RST_N_ADC = 1'b0` for exact `RESET_HOLD_CYCLES` (`2` default) clock cycles while latching `CONF_ADC`, releases `RST_N_ADC = 1'b1` for `WAIT_START_CYCLES` (`1` default) cycle, and then pulses `CLK_START_ADC = 1'b1` for `CLK_START_CYCLES` (`1` default) cycle while `RST_N_ADC` remains HIGH.

---

## 7. Global / Digital Telemetry Operations (`digital_test_ctrl`)

To avoid routing long digital buses across the sensitive central analog electrode array, `digital_test_ctrl` captures state exclusively from **`config_router` and the Left-bank controllers** (`AMP_L`, `NTD_L`, `ADC_L`, `STL_L`, `STM_L`).

| Opcode (5-bit) | Operation Name | Target Subsystem | Description | Payload Data Fields | Payload Width | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `5'b10000` (`5'd16`) | `OP_DIGITAL_TEST` | Digital Telemetry (`digital_test_ctrl`) | Atomically snapshots all monitored Left-bank registers and serializes a **72-bit (9-byte)** MSB-first frame on `SERIAL_OUT`. | *None (0-bit trigger)* | **0 bits** | Drives `SYNC = 1` for 1 lead-in cycle (`SERIAL_OUT = 0`) + 72 payload cycles (`73` cycles total). Do not overlap with selected ADC channel conversions. |

### 72-Bit (9-Byte) Telemetry Frame Bitfield Mapping

```text
Upper 40 Bits [71:32]: Header, Router & Left Frontend / ADC
----------------------------------------------------------------------
[71:68] : 4'hA                  (4b  Sync preamble / frame lock nibble)
[67:63] : LAST_OPCODE[4:0]      (5b  Last decoded opcode from config_router)
[62]    : OP_VALID              (1b  1 = valid opcode recognized, 0 = decode error)
[61:58] : STAGE_2_GAIN_L[3:0]   (4b  Left Amplifier Stage 2 gain switches)
[57:54] : STAGE_3_GAIN_L[3:0]   (4b  Left Amplifier Stage 3 gain switches)
[53]    : STAGE_2_BYPASS_L      (1b  Left Amplifier Stage 2 bypass)
[52]    : STAGE_3_BYPASS_L      (1b  Left Amplifier Stage 3 bypass)
[51:50] : ADC_DONE_SEL[1:0]     (2b  Active ADC channel & SYNC mux select)
[49]    : LOW_GAIN_L            (1b  NTD Left low gain sensitivity mode)
[48:45] : NTD_OUTPUT_SEL_L[3:0] (4b  NTD Left 1-hot output pad unit select)
[44:37] : CONF_ADC_L[7:0]       (8b  Left ADC configuration word)
[36]    : RST_N_ADC_L           (1b  Left ADC reset output state)
[35:32] : 4'b0000               (4b  Reserved / spare)

Lower 32 Bits [31:0]: Pixel Array & Neural Stimulator (Left Bank)
----------------------------------------------------------------------
[31]    : SHORT_PIXELS_L        (1b  Pixel Array Left shorting switch enable)
[30:29] : PIXEL_OP_L[1:0]       (2b  Last programmed Left pixel operation mode)
[28:27] : BUFF_SEL_L_3[1:0]     (2b  Left Buffer 3 NTD unit select)
[26:25] : BUFF_SEL_L_2[1:0]     (2b  Left Buffer 2 NTD unit select)
[24:23] : BUFF_SEL_L_1[1:0]     (2b  Left Buffer 1 NTD unit select)
[22:21] : BUFF_SEL_L_0[1:0]     (2b  Left Buffer 0 NTD unit select)
[20:17] : STIM_EN_L[3:0]        (4b  Stimulator Left channel enables)
[16]    : RAW_I_L               (1b  Stimulator Left current mode)
[15]    : RAW_V_L               (1b  Stimulator Left voltage mode)
[14:11] : AUTO_CB_EN_L[3:0]     (4b  Stimulator Left auto charge balance enables)
[10]    : RAW_CB_EN_L           (1b  Stimulator Left raw charge balance discharge)
[9:0]   : STIM_IN_L_CH0[9:0]    (10b Stimulator Left Channel 0 DAC amplitude)
```

---

## 8. Resolved Architecture Notes & Pending Manual Checks

- **Clocking & Reset:** Single global chip `CLK` around **8 MHz** (aligned to the SAR ADC clock) and global active-low `RST_N`.
- **Cadence Physical Flow:** Each of the 10 active RTL modules (24 total instances) is synthesized and P&R'd individually in Cadence Genus / Innovus as a standalone cellview, then integrated manually at chip-top in Cadence Virtuoso. `rtl/neuromop_top.sv` is a 1-to-1 simulation and wiring reference wrapper.
- **`serializer.sv` Layout Freeze:** `serializer.sv` is already placed in layout with the **1-cycle active-high `SYNC` lead-in pulse** prior to fixed 10-bit `ADC_SERIAL_OUT` shifting.
- **`adc_config.sv` `RST_N_ADC` Polarity (Resolved):** Confirmed active-low against the Cadence SarADC block (`RSTN` held HIGH during operation). `adc_config.sv` holds `RST_N_ADC = 1'b0` during global `!RST_N`, pulses `1'b0` for exact `RESET_HOLD_CYCLES` (`2` default) cycles during `OP_ADC_CONFIG`, releases `1'b1` before `CLK_START_ADC`, and rests at `1'b1` during normal operation.
- **Pending Analog / Manual Reviews & Open Questions:**
  1. `pixel_latch_array.sv` `OP1_OUT` / `OP2_OUT` bit-order (`OP1_OUT <= PIXEL_OP[0]`, `OP2_OUT <= PIXEL_OP[1]`) vs analog schematic `[OP1_OUT, OP2_OUT]` convention.
  2. Analog-defined bit encodings for `CONF_ADC[7:0]` and `STAGE_2/3_GAIN[3:0]`.
  3. Standalone test modules (`TBD`) for `OP_STM_TEST_BUFFER` (`5'd7`), `OP_NTD_TEST` (`5'd11`), and optional `OP_AMP_TEST` (`5'd9`).
  4. `digital_test_ctrl` pad allocation & framing (`Open Question`): confirm whether `digital_test_ctrl` gets its own dedicated pad instead of sharing `SYNC` with `ADC_SYNC[ADC_DONE_SEL]`, and whether telemetry should keep its `1+72` cycle `SYNC` envelope or adopt `serializer`'s 1-cycle lead-in pulse.
