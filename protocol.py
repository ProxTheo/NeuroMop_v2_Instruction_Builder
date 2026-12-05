"""Command definitions and MSB-first encoding for the NeuroMoP v2 interface."""

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class Field:
    key: str
    width: int
    title: str
    control: str
    help: str
    options: tuple = ()


@dataclass(frozen=True)
class Operation:
    code: int
    name: str
    group: str
    target: str
    title: str
    description: str
    fields: tuple
    notes: tuple = ()
    reserved: bool = False


def flag(key, title, help_text, options=("Off", "On")):
    return Field(key, 1, title, "choice", help_text, tuple(options))


def select(key, width, title, help_text, options):
    return Field(key, width, title, "choice", help_text, tuple(options))


def mask(key, width, title, help_text, labels):
    # Labels follow bit significance, starting with bit zero.
    return Field(key, width, title, "mask", help_text, tuple(labels))


def number(key, width, title, help_text, control="number"):
    return Field(key, width, title, control, help_text)


OPERATIONS = {}


def add(code, name, group, target, title, description, fields=(), notes=(), reserved=False):
    OPERATIONS[code] = Operation(code, "OP_" + name, group, target, title, description,
                                 tuple(fields), tuple(notes), reserved)


STIM = "Stimulation"
AMP = "Amplifier"
PIX = "Pixel array"
NTD = "NTD"
ADC = "ADC"
DIG = "Telemetry"
TANDEM = "Both banks"
TEST = "Test block"
PIXEL_NOTE = ("Verify pixel switch wiring",
              "The mode table uses [OP1_OUT, OP2_OUT]. The current RTL drives OP1_OUT "
              "from PIXEL_OP[0] and OP2_OUT from PIXEL_OP[1]. Confirm the analog cell "
              "wiring before applying a single-pixel pattern on silicon. The builder sends "
              "the selected two-bit code verbatim.")
amplitude = number("amplitude", 10, "DAC amplitude", "Unsigned 10-bit DAC code, from 0 to 1023.", "slider")

for index, side in enumerate(("Left", "Right")):
    s = side[0]
    bank = side + " bank"
    base = 4 * index
    channels = tuple(f"Ch {base + i}" for i in range(4))
    add(1 + index, f"STM_{s}_ENABLE_MODE", STIM, bank, "Enable channels & set mode",
        f"Set the raw current and voltage controls and enable individual {side.lower()}-bank stimulation channels.",
        [flag("raw_i", "Raw current mode", "Assert raw_i to select the current-mode control."),
         flag("raw_v", "Raw voltage mode", "Assert raw_v to select the voltage-mode control."),
         mask("stim_en", 4, "Channel enables", f"Bit 0 controls channel {base}. Set a bit to enable its channel.", channels)],
        [("Mode controls", "The interface exposes raw_i and raw_v as independent bits. The specification does not define the analog behavior of asserting both.")])
    add(3 + index, f"STM_{s}_CHARGE_BAL", STIM, bank, "Set charge balancing",
        f"Set per-channel automatic charge balancing and the shared raw discharge control for the {side.lower()} bank.",
        [mask("auto_cb_en", 4, "Auto charge balance", f"Each enabled bit selects automatic balancing for its channel. Bit 0 maps to channel {base}.", channels),
         flag("raw_cb_en", "Raw charge balance", "Set the bank's raw charge-balancing discharge bit.")])
    add(5 + index, f"STM_{s}_SET_AMPLITUDE", STIM, bank, "Set stimulation amplitude",
        f"Program the 10-bit DAC code for one stimulation channel in the {side.lower()} bank.",
        [select("channel_addr", 2, "Stimulation channel",
                f"Global channels {base}–{base + 3} map to local addresses 0–3 in STIM_IN_{s}.", channels),
         amplitude])
    add(12 if index == 0 else 17, f"PIXEL_{s}_SET_SINGLE", PIX, bank, "Program a single pixel",
        "Select a global electrode or a bank-local address and program its two switch-control bits.",
        [number("pixel_addr", 7, "Pixel address", "Global pixel bit 3 selects the bank. The remaining seven bits form the transmitted address.", "pixel"),
         select("pixel_op", 2, "Pixel mode", "Labels follow the mode table. Each option sends the displayed raw code.",
                ("00 · Read pixel", "01 · Stimulation", "10 · NTD", "11 · Direct to pad"))], [PIXEL_NOTE])
    buffers = [select(f"buff_sel_{i}", 2, f"Buffer {base + i}", f"Select the NTD unit on BUFF_SEL_{s}_{i}[1:0].",
                      tuple(f"Unit {j}" for j in range(4))) for i in reversed(range(4))]
    add(20 + index, f"PIXEL_{s}_SEL_BUFF", PIX, bank, "Select buffer outputs",
        f"Route one of four NTD units to the output of each {side.lower()}-bank buffer. Each buffer combines stimulation and NTD.", buffers)

add(7, "STM_TEST_BUFFER", STIM, TEST, "Configure test buffer",
    "Set the five grouped control bits for the single-channel stimulation test block (STM_TEST_TASK = 0).",
    [flag("raw_cb_en", "Raw charge balance", "Drive RAW_CB_EN."),
     flag("stim_en", "Stimulation enable", "Drive STIM_EN."),
     flag("auto_cb_en", "Auto charge balance", "Drive AUTO_CB_EN."),
     flag("v_raw", "Raw voltage mode", "Drive V_RAW."),
     flag("i_raw", "Raw current mode", "Drive I_RAW.")],
    [("Integration note", "The router and bit layout are defined. The standalone analog test module is listed for review.")])
add(26, "STM_TEST_AMPLITUDE", STIM, TEST, "Set test amplitude",
    "Load the DAC code for the single-channel stimulation test block (STM_TEST_TASK = 1).",
    [number("stim_in", 10, "Test DAC amplitude", "Drive STIM_IN[9:0] with an unsigned DAC code.", "slider")])
add(8, "AMP_SET_GAIN", AMP, TANDEM, "Configure gain switches",
    "Broadcast the stage 2 and stage 3 gain-switch masks and bypass bits to both amplifier controllers.",
    [mask(f"stage_{i}_gain", 4, f"Stage {i} gain switches", f"Set individual bits of STAGE_{i}_GAIN[3:0].",
          tuple(f"Bit {b}" for b in range(4))) for i in (2, 3)] +
    [flag(f"stage_{i}_bypass", f"Stage {i} bypass", f"Set the bypass control for stage {i}.") for i in (2, 3)],
    [("Analog gain weights pending", "Each mask is a raw switch pattern. The analog gain associated with each bit is TBD.")])
add(9, "AMP_TEST", AMP, TEST, "Standalone amplifier test",
    "The router recognizes this opcode (op_valid = 1) and routes it to TARGET_NONE. "
    "Its payload and width are TBD, so there is no defined instruction to copy or export.",
    reserved=True)
add(19, "AMP_SEL_ADC", AMP, TANDEM, "Select ADC completion source",
    "Select the local ADC completion strobe for both readout controllers and the left-bank serializer that drives shared SYNC.",
    [select("adc_done_sel", 2, "Local ADC channel",
            "Both banks use the same local channel index. Only the left serializer connects to the shared SYNC pad.",
            tuple(f"Ch {i}" for i in range(4)))])
add(10, "NTD_SET_GAIN", NTD, TANDEM, "Set NTD gain sensitivity",
    "Program the sensitivity mode of both neurotransmitter-detection controllers.",
    [flag("low_gain", "Sensitivity", "LOW_GAIN = 0 selects high gain. LOW_GAIN = 1 selects low gain.", ("High gain", "Low gain"))])
add(11, "NTD_TEST", NTD, TEST, "Configure NTD test pins",
    "Shift the three raw test controls in P1, P0, B order. The falling configuration strobe latches them together.",
    [flag(k.lower(), k, f"Drive the {k} bit of the NTD test configuration.") for k in ("P1", "P0", "B")],
    [("Integration note", "The digital routing and bit order are defined. The standalone test module is listed for review.")])
add(18, "NTD_SEL_OUTPUT", NTD, TANDEM, "Select NTD output",
    "Select one NTD unit per output pad. Both banks decode the two transmitted bits to a four-bit one-hot select.",
    [select("unit_sel", 2, "NTD unit", "The hardware reset value of the decoded select is 0001.", tuple(f"Unit {i}" for i in range(4)))])
add(15, "SHORT_PIXELS", PIX, TANDEM, "Set pixel shorting switch",
    "Broadcast the pixel-shorting switch state to both pixel banks.",
    [flag("short_en", "Shorting switch", "A set bit connects the shorting switch on both banks.", ("Normal", "Pixels shorted"))])
add(13, "ADC_CONFIG", ADC, TANDEM, "Configure ADCs",
    "Latch the eight-bit configuration word and sequence the active-low ADC reset and clock-start pulse on both banks.",
    [number("conf_word", 8, "ADC configuration word", "Enter a raw 8-bit value in decimal, 0x hexadecimal, or 0b binary.")],
    [("Analog bit definitions pending", "CONF_ADC[7:0] is analog-defined. The bit functions are TBD."),
     ("Default internal sequence", "Hold RST_N_ADC low for 2 clocks, release it for 1 clock, then assert CLK_START_ADC for 1 clock with reset released.")])
add(14, "ADC_START", ADC, TANDEM, "Start ADC conversion",
    "Pulse START_ADC_L and START_ADC_R high for one clock cycle. Release CONFIG_EN immediately after opcode bit 0.",
    notes=[("ADC output framing", "Each ADC serializer emits a one-clock SYNC lead-in followed by ten MSB-first data bits on its dedicated output. The shared pad passes the selected left-bank SYNC when telemetry is idle.")])
add(16, "DIGITAL_TEST", DIG, "Router + left bank", "Capture digital telemetry",
    "Request a snapshot of the router and left-bank state. The five-bit input instruction triggers a separate 72-bit MSB-first output frame.",
    notes=[("Shared SYNC overlap", "Issue this command only after the selected left ADC readout has finished. Telemetry takes over the shared SYNC pad."),
           ("Current RTL framing", "SYNC stays high for one lead-in clock (SERIAL_OUT = 0) and 72 data clocks. The dedicated-pad and pulse-framing alternatives remain under review.")])

GROUPS = (STIM, AMP, NTD, PIX, ADC, DIG)
PIXEL_CODES = (12, 17)


def catalog():
    return {"groups": GROUPS, "operations": [asdict(op) for op in sorted(OPERATIONS.values(), key=lambda item: item.code)]}


def unsigned(value, width, name):
    if type(value) is not int or not 0 <= value < (1 << width):
        raise ValueError(f"{name} must be an integer from 0 to {(1 << width) - 1}.")
    return value


def pixel_address(p):
    unsigned(p, 8, "Global pixel")
    return PIXEL_CODES[(p >> 3) & 1], ((p >> 4) << 3) | (p & 7)


def global_address(code, addr):
    unsigned(addr, 7, "Local pixel address")
    return ((addr >> 3) << 4) | (PIXEL_CODES.index(code) << 3) | (addr & 7)


def encode(code, values, global_pixel=None):
    """Pack one instruction. Ranges in the field list are payload-relative."""
    if type(code) is not int or code not in OPERATIONS:
        raise ValueError("Select a defined five-bit opcode.")
    op = OPERATIONS[code]
    if op.reserved:
        raise ValueError(f"{op.name} has an unspecified payload.")
    if not isinstance(values, dict) or set(values) != {f.key for f in op.fields}:
        raise ValueError(f"Supply exactly the fields defined for {op.name}.")
    values = {f.key: unsigned(values[f.key], f.width, f.key) for f in op.fields}
    if global_pixel is not None:
        if code not in PIXEL_CODES:
            raise ValueError("A global pixel applies only to single-pixel operations.")
        code, values["pixel_addr"] = pixel_address(global_pixel)
        op = OPERATIONS[code]

    width = sum(f.width for f in op.fields)
    remaining = width
    fields = []
    owners = []
    for field in op.fields:
        high = remaining - 1
        remaining -= field.width
        bits = format(values[field.key], f"0{field.width}b")
        fields.append(dict(key=field.key, value=values[field.key], bits=bits, hi=high, lo=remaining))
        owners.extend([field.key] * field.width)

    header = format(code, "05b")
    payload = "".join(f["bits"] for f in fields)
    word = header + payload
    cycles = [dict(cycle=0, config_en=1, serial_in=0, phase="Lead-in", field=None, bit=None)]
    for i, digit in enumerate(word):
        is_header = i < 5
        cycles.append(dict(cycle=i + 1, config_en=1, serial_in=int(digit),
                           phase="Opcode" if is_header else "Payload",
                           field="opcode" if is_header else owners[i - 5],
                           bit=4 - i if is_header else len(word) - 1 - i))
    cycles.append(dict(cycle=len(word) + 1, config_en=0, serial_in=None, phase="Release", field=None, bit=None))

    detail = ""
    if code in PIXEL_CODES:
        raw = values["pixel_op"]
        p = global_address(code, values["pixel_addr"])
        detail = (f"Global pixel {p} → {op.target.lower()} → local {values['pixel_addr']}. "
                  f"Wire PIXEL_OP = {raw:02b}. Current RTL drives OP1_OUT = {raw & 1}, OP2_OUT = {raw >> 1}.")
    elif code in (5, 6):
        addr = values["channel_addr"]
        side = "L" if code == 5 else "R"
        detail = f"Channel {addr + (4 if code == 6 else 0)} → STIM_IN_{side}[{addr}] = {values['amplitude']}."
    elif code == 18:
        sel = values["unit_sel"]
        detail = f"Unit {sel} → NTD_OUTPUT_SEL[3:0] = {1 << sel:04b} on each bank."
    elif code == 19:
        sel = values["adc_done_sel"]
        detail = f"ADC_DONE_SEL = {sel:02b} on both banks. Shared SYNC source = left ADC_SYNC[{sel}] when telemetry is idle."
    return dict(code=code, operation=op.name, target=op.target, values=values, fields=fields,
                opcode=header, payload=payload, instruction=word, width=len(word),
                verilog=f"{len(word)}'b{word}", asserted_clocks=len(word) + 1, cycles=cycles,
                global_pixel=global_address(code, values["pixel_addr"]) if code in PIXEL_CODES else None,
                detail=detail)
