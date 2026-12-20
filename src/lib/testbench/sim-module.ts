// The parts of a testbench that the app can make, as modules in tb: a reader that
// puts the words of a .mem file on a port, and a streamer that drives inputs the way
// the triggers of the Behavior Inspector do. Their settings are kept in the file
// itself, so that it can be changed again later.

import {
  isClockName,
  isResetName,
  newStimulus,
  parseValue,
} from "../behavior/behavior.ts"
import {
  clockNames,
  completeBench,
  newTrigger,
  triggerErrors,
  triggerVerilog,
  type Output,
  type Trigger,
} from "../behavior/trigger.ts"
import { withRange, type Port } from "../flow/flow-design.ts"
import { moduleNameError } from "../project/verilog.ts"

// When the reader stops, and when it goes on where it was. Never when that's empty.
export type Pause =
  | { by: "cycle"; stop: string; resume: string } // both are cycles
  | { by: "address"; stop: string; resume: string } // after a word, for cycles

export type MemoryReader = {
  kind: "memory"
  name: string // without sim_mod_
  module: string // what it's for, empty when it isn't for one
  file: string // memory/tb/program.mem
  radix: "hex" | "binary"
  width: number
  size: number // words in the file
  count: string // how many of them it reads, all when empty
  clock: string
  data: string // the names of its ports, without one it isn't there
  valid: string
  done: string
  run: string // an input that stops it while it's 0
  from: string // the cycle of the first word
  every: string // cycles from one word to the next
  loop: boolean // starts over after the last word
  pauses: Pause[]
}

export type Streamer = {
  kind: "trigger"
  name: string // without sim_trig_
  module: string
  clocks: string[] // inputs, when it doesn't make its own
  outputs: Output[]
}

export type SimSettings = MemoryReader | Streamer

const prefixes = { memory: "sim_mod_", trigger: "sim_trig_" }
export const simModule = ({ kind, name }: Pick<SimSettings, "kind" | "name">) =>
  prefixes[kind] + name
export const isSimModule = (name: string) =>
  Object.values(prefixes).some((prefix) => name.startsWith(prefix))

// After the reset of clk_rst_gen, which takes 10 cycles.
const START = "12"

export const newReader = (): MemoryReader => ({
  kind: "memory",
  name: "",
  module: "",
  file: "",
  radix: "hex",
  width: 8,
  size: 0,
  count: "",
  clock: "clk",
  data: "o_data",
  valid: "o_valid",
  done: "o_done",
  run: "",
  from: START,
  every: "1",
  loop: false,
  pauses: [],
})

export const newStreamer = (): Streamer => ({
  kind: "trigger",
  name: "",
  module: "",
  clocks: ["clk"],
  outputs: [],
})

// --- The settings in a file ---

const SETTINGS = "// Settings: "

export function readSettings(code: string): SimSettings | undefined {
  const line = code.split(/\r?\n/, 5).find((item) => item.startsWith(SETTINGS))
  if (!line) return
  try {
    const found = JSON.parse(line.slice(SETTINGS.length)) as SimSettings
    if (found.kind === "memory") return { ...newReader(), ...found }
    if (found.kind === "trigger") return { ...newStreamer(), ...found }
  } catch {
    // Changed by hand.
  }
}

// --- For a module ---

const inputsOf = (ports: Port[]) =>
  ports.filter(({ direction }) => direction === "input")
const clocksOf = (ports: Port[]) =>
  inputsOf(ports).filter(({ name, width }) => width === 1 && isClockName(name))

// The inputs that a memory can go to, the likely one first.
export function dataInputs(ports: Port[]) {
  const isLikely = ({ name }: Port) => /data|instr|din|word/i.test(name)
  return inputsOf(ports)
    .filter((port) => !isClockName(port.name) && !isResetName(port.name))
    .sort(
      (a, b) =>
        Number(b.width > 1) - Number(a.width > 1) ||
        Number(isLikely(b)) - Number(isLikely(a)) ||
        b.width - a.width
    )
}

// The same names as the inputs that it drives, so that they connect by themselves.
export function readerFor(
  settings: MemoryReader,
  module: string,
  ports: Port[]
): MemoryReader {
  const data = dataInputs(ports).at(0)
  const valid = inputsOf(ports).find(
    ({ name, width }) => width === 1 && /valid|vld/i.test(name)
  )
  return {
    ...settings,
    module,
    name: module,
    clock: clocksOf(ports).at(0)?.name ?? "clk",
    data: data?.name ?? "o_data",
    width: data?.width ?? settings.width,
    valid: valid?.name ?? "o_valid",
  }
}

// Every input except the clocks and resets, those come from clk_rst_gen.
export function streamerFor(
  settings: Streamer,
  module: string,
  ports: Port[]
): Streamer {
  const inputs = inputsOf(ports)
  const clocks = clocksOf(ports).map(({ name }) => name)
  const { outputs } = newTrigger(inputs, completeBench(), () => false)
  return {
    ...settings,
    module,
    name: module,
    clocks: clocks.length ? clocks : ["clk"],
    outputs: outputs
      .filter(({ name, drive }) => drive.kind !== "clock" && !isResetName(name))
      .map((output) => ({
        ...output,
        drive:
          output.drive.kind === "pulse"
            ? { ...output.drive, from: START }
            : output.drive,
      })),
  }
}

export const newOutput = (name: string, width: number): Output => ({
  name,
  width,
  drive: newStimulus("constant", name),
})

// --- The memory file ---

// What is in a .mem file: every word with its address.
export function readMemory(text: string) {
  const words: string[] = []
  let address = 0
  const code = text.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, " ")
  for (const item of code.split(/\s+/)) {
    if (!item) continue
    if (item.startsWith("@")) {
      address = parseInt(item.slice(1), 16)
      // Far more than any memory of the app.
      if (!(address < 1 << 20)) throw new Error(`${item} isn't an address.`)
      continue
    }
    const word = item.replaceAll("_", "").toLowerCase()
    if (!/^[0-9a-fxz]+$/.test(word)) {
      throw new Error(`"${item.slice(0, 40)}" isn't a word of a .mem file.`)
    }
    words[address++] = word
  }
  if (!words.length) throw new Error("There are no words in this file.")
  const longest = words.reduce((most, word) => Math.max(most, word.length), 0)
  const canBeBinary = words.every((word) => /^[01xz]+$/.test(word))
  return {
    words,
    // "00" and "01" can be both, then it's a short hexadecimal word.
    radix: canBeBinary && longest > 2 ? "binary" : "hex",
    digits: longest,
  } as const
}
export type MemoryFile = ReturnType<typeof readMemory>

// The widest word, in bits.
function bitsOf({ words }: MemoryFile, radix: MemoryReader["radix"]) {
  let most = 1
  for (const word of words) {
    const digits = word?.replace(/^0+(?=.)/, "")
    if (!digits) continue
    const first = /[xz]/.test(digits[0])
      ? 1
      : parseInt(digits[0], 16).toString(2).length
    const bits =
      radix === "binary" ? digits.length : (digits.length - 1) * 4 + first
    most = Math.max(most, bits)
  }
  return most
}

// --- Mistakes ---

const isCount = (text: string, least = 0) =>
  /^\d{1,9}$/.test(text.trim()) && Number(text) >= least

function nameErrors(settings: SimSettings, errors: Record<string, string>) {
  if (!settings.name) errors.name = "Choose a module or enter a name."
  else {
    const error = moduleNameError(simModule(settings))
    if (error) errors.name = error
  }
}

// By field. `memory` is the file, when it could be read.
export function readerErrors(reader: MemoryReader, memory?: MemoryFile) {
  const errors: Record<string, string> = {}
  nameErrors(reader, errors)
  if (!/^[\w./+-]+$/.test(reader.file)) errors.file = "Choose a .mem file."
  if (!Number.isInteger(reader.width) || reader.width < 1) {
    errors.width = "Use 1 bit or more."
  } else if (memory) {
    const bits = bitsOf(memory, reader.radix)
    if (reader.radix === "binary" && memory.radix !== "binary") {
      if (memory.words.some((word) => /[^01xz]/.test(word ?? ""))) {
        errors.radix = "This file isn't binary."
      }
    }
    if (!errors.radix && bits > reader.width) {
      errors.width = `The file has words of ${bits} bits.`
    }
  }
  const { count, size } = reader
  if (count.trim() && !(isCount(count, 1) && Number(count) <= size)) {
    errors.count = `Use 1 to ${size} words, or leave it empty for all.`
  }
  const names = new Set<string>()
  for (const key of ["clock", "run", "data", "valid", "done"] as const) {
    const name = reader[key]
    if (!name && key !== "clock" && key !== "data") continue
    if (key === "done" && reader.loop) continue
    if (moduleNameError(name)) errors[key] = "This isn't a name for a port."
    else if (names.has(name)) errors[key] = `There are two ports named ${name}.`
    names.add(name)
  }
  if (!isCount(reader.from, 1)) errors.from = "Use cycle 1 or later."
  if (!isCount(reader.every, 1)) errors.every = "Use 1 cycle or more."
  const addresses = new Set<string>()
  reader.pauses.forEach(({ by, stop, resume }, index) => {
    const key = `pause ${index}`
    const isCycle = by === "cycle"
    if (!isCount(stop)) {
      errors[key] = `Use a whole number for the ${by}.`
    } else if (!isCycle && Number(stop) >= size) {
      errors[key] = `The last address is ${size - 1}.`
    } else if (!isCycle && addresses.has(String(Number(stop)))) {
      errors[key] = `It already stops after address ${Number(stop)}.`
    } else if (resume.trim() && !isCount(resume, 1)) {
      errors[key] = "Use 1 or more, or leave it empty to stop until the end."
    } else if (isCycle && resume.trim() && Number(resume) <= Number(stop)) {
      errors[key] = "It has to continue after the cycle in which it stops."
    }
    if (!isCycle) addresses.add(String(Number(stop)))
  })
  return errors
}

const asTrigger = (streamer: Streamer): Trigger => ({
  id: "",
  name: simModule(streamer),
  position: { x: 0, y: 0 },
  outputs: streamer.outputs,
})

// Its own clocks, or else the ones that it gets.
export function streamerClocks(streamer: Streamer) {
  const own = clockNames([asTrigger(streamer)])
  return own.length ? own : streamer.clocks
}

export function streamerErrors(streamer: Streamer) {
  const errors = triggerErrors(
    asTrigger(streamer),
    streamerClocks(streamer),
    []
  )
  delete errors.name // about the whole name of the module
  nameErrors(streamer, errors)
  if (!streamer.outputs.length)
    errors.outputs = "It doesn't drive anything yet."
  return errors
}

// --- Verilog, only for settings without errors ---

export function simVerilog(settings: SimSettings) {
  const about =
    settings.kind === "memory"
      ? `// Puts the words of ${settings.file} on ${settings.data}.`
      : `// Drives ${settings.outputs.map(({ name }) => name).join(", ")}.`
  const code =
    settings.kind === "memory"
      ? readerVerilog(settings)
      : triggerVerilog(asTrigger(settings), streamerClocks(settings))
  return `${SETTINGS}${JSON.stringify(settings)}\n${about}\n${code}`
}

function readerVerilog(reader: MemoryReader) {
  const { width, size, data, valid, run, loop, pauses, clock } = reader
  const done = loop ? "" : reader.done
  const module = simModule(reader)
  const count = Number(reader.count) || size
  const every = Number(reader.every)
  const taken = new Set([module, clock, run, data, valid, done])
  function free(name: string) {
    while (taken.has(name)) name += "_"
    taken.add(name)
    return name
  }
  const [memory, cycle, next, address, gap, stopped, waitAfter] = [
    "memory",
    "cycle",
    "next",
    "address",
    "gap",
    "stopped",
    "wait_after",
  ].map(free)

  const ports = [
    `input wire ${clock}`,
    ...(run ? [`input wire ${run}`] : []),
    `output reg ${withRange(width, data)}`,
    ...(valid ? [`output reg ${valid}`] : []),
    ...(done ? [`output reg ${done}`] : []),
  ]
  const zero = parseValue("0", width)
  const sections = [
    `    reg ${withRange(width, memory)} [0:${size - 1}];
    initial $readmem${reader.radix === "hex" ? "h" : "b"}("${reader.file}", ${memory});`,
    `    // The cycles of ${clock}: 0 before its first posedge
    reg [31:0] ${cycle} = 0;
    wire [31:0] ${next} = ${cycle} + 1;
    always @(posedge ${clock}) ${cycle} <= ${next};`,
  ]

  const byCycle = pauses.filter(({ by }) => by === "cycle")
  if (byCycle.length) {
    const parts = byCycle.map(({ stop, resume }) =>
      resume.trim()
        ? `(${next} >= ${Number(stop)} && ${next} < ${Number(resume)})`
        : `(${next} >= ${Number(stop)})`
    )
    sections.push(`    // It stops in these cycles, then it goes on where it was
    wire ${stopped} =
        ${parts.join("\n        || ")};`)
  }
  const byAddress = pauses.filter(({ by }) => by === "address")
  if (byAddress.length) {
    const lines = byAddress.map(({ stop, resume }) => {
      const cycles = resume.trim()
        ? `32'd${Number(resume) + every - 1}`
        : "32'hffff_ffff"
      return `            32'd${Number(stop)}: ${waitAfter} = ${cycles};`
    })
    sections.push(`    // How long it waits after the word at an address
    function [31:0] ${waitAfter}(input [31:0] at);
        case (at)
${lines.join("\n")}
            default: ${waitAfter} = 32'd${every - 1};
        endcase
    endfunction`)
  }

  const needsGap = every > 1 || byAddress.length > 0
  const conditions = [
    `${next} >= ${Number(reader.from)}`,
    ...(byCycle.length ? [`!${stopped}`] : []),
    // Also goes on when nothing is connected to it.
    ...(run ? [`${run} !== 1'b0`] : []),
  ]
  const step = `${address} + 1`
  const put = [
    `${data} <= ${memory}[${address}];`,
    ...(valid ? [`${valid} <= 1'b1;`] : []),
    `${address} <= ${loop ? `${address} == ${count - 1} ? 0 : ${step}` : step};`,
    ...(needsGap
      ? [
          `${gap} <= ${byAddress.length ? `${waitAfter}(${address})` : every - 1};`,
        ]
      : []),
  ].map((line) => `                ${line}`)
  const when = loop ? "" : `if (${address} < ${count}) `
  sections.push(
    `    reg [31:0] ${address} = 0;  // of the next word` +
      (needsGap
        ? `
    reg [31:0] ${gap} = 0;  // cycles until the next word`
        : ""),
    `    initial begin
        ${data} = ${zero};${valid ? `\n        ${valid} = 1'b0;` : ""}${done ? `\n        ${done} = 1'b0;` : ""}
    end`,
    `    always @(posedge ${clock}) begin${valid ? `\n        ${valid} <= 1'b0;` : ""}
        if (${conditions.join(" && ")}) begin
            ${needsGap ? `if (${gap} != 0) ${gap} <= ${gap} - 1;\n            else ` : ""}${when}begin
${put.join("\n")}
            end
        end${done ? `\n        if (${address} == ${count}) ${done} <= 1'b1;` : ""}
    end`
  )

  return `\`timescale 1ns / 1ps

module ${module} (
${ports.map((port) => `    ${port}`).join(",\n")}
);

${sections.join("\n\n")}

endmodule
`
}
