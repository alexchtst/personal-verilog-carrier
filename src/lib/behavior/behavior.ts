// Shared by the app and server/behavior.ts. The Behavior Inspector simulates one
// module by itself: these are the ways to drive its inputs, see trigger.ts for the
// modules that do it.

import {
  MAX_CYCLES,
  type RunSignal,
  type RunStatus,
  type Scope,
} from "../flow/flow-design.ts"
import type { Bench } from "./trigger.ts"

// The clock is what all others are counted with.
export const stimulusKinds = [
  "pulse",
  "constant",
  "counter",
  "list",
  "random",
  "memory",
  "valid",
  "done",
  "clock",
] as const
export type StimulusKind = (typeof stimulusKinds)[number]

// Starts when a signal gets a value, instead of at a cycle.
export type StartEvent = {
  signal: string
  width: number
  value: string
  wait: string // cycles until it starts
  again: boolean // every time, and not only the first time
}

// When it starts. With an event, `from` is the cycle from which that counts.
type Start = { from: string; after?: StartEvent }

// Words that come one after the other. Only a counter can leave all of this out.
export type Stream = Start & {
  every?: string // cycles from one word to the next, 1 when empty
  count?: string // words per start: all of them, or until the end, when empty
  ready?: string // a word stays until this signal is 1
  pauses?: string // see readPauses
  loop?: boolean // start over after the last word
}

// What drives one input. `clock` is the one at whose posedge it changes.
export type Stimulus = { clock?: string } & (
  | ({
      kind: "pulse"
      idle: string // the value before and after it
      value: string
      cycles: string // until the end when empty
      every: string // cycles until the next one, only once when empty
    } & Start)
  | ({
      kind: "constant"
      value: string
      idle: string // the value before that
    } & Start)
  | ({ kind: "counter"; start: string; step: string } & Stream)
  | ({ kind: "list"; values: string } & Stream)
  | ({ kind: "random"; seed: string } & Stream)
  | ({
      kind: "memory"
      file: string // memory/tb/program.mem
      radix: "hex" | "binary"
      size: number // words in the file
      bits: number // of the widest one
    } & Stream)
  // 1 together with every word of another output, or after the last one.
  | { kind: "valid" | "done"; of: string }
  | { kind: "clock"; mhz: string }
)

export type StreamStimulus = Extract<
  Stimulus,
  { kind: "counter" | "list" | "random" | "memory" }
>
export const isStream = (drive: Stimulus): drive is StreamStimulus =>
  ["counter", "list", "random", "memory"].includes(drive.kind)

// The last simulation of a module, in behavior/<module>.
export type BehaviorInfo = {
  module: string
  bench: Bench
  createdAt: string
  status: RunStatus
  clock: RunSignal[] // clk and cycle of every clock, the primary one first
  signals: RunSignal[]
  scopes: Scope[]
  skipped: string[] // couldn't be recorded
  files: Record<string, string> // the project's files with their versions
  generated: string[] // the Verilog files in its own folder
}

export const isClockName = (name: string) =>
  /(clk|clock)/i.test(name) &&
  !/(en|enable|div|sel|gate|ready|valid)$/i.test(name)
export const isResetName = (name: string) => /(rst|reset)/i.test(name)
export const isActiveLow = (name: string) =>
  /(_n|_ni|_b|rstn|resetn|_l)$/i.test(name) || /^n_?(rst|reset)/i.test(name)

export function newStimulus(
  kind: StimulusKind,
  name: string,
  index = 0
): Stimulus {
  switch (kind) {
    case "pulse": {
      const pulse = { kind, idle: "0", value: "1", every: "" }
      if (!isResetName(name)) return { ...pulse, from: "6", cycles: "1" }
      // A reset is on during the first cycles.
      const reset = { ...pulse, from: "0", cycles: "5" }
      return isActiveLow(name) ? { ...reset, idle: "1", value: "0" } : reset
    }
    case "constant":
      return { kind, value: "0", from: "0", idle: "0" }
    case "counter":
      return { kind, start: "0", step: "1", from: "0" }
    case "list":
      return { kind, values: "0, 1, 2, 3", from: "6", every: "1" }
    case "random":
      return { kind, seed: "1", from: "6", every: "1" }
    case "memory":
      return { kind, file: "", radix: "hex", size: 0, bits: 0, from: "6" }
    case "valid":
    case "done":
      return { kind, of: "" }
    case "clock":
      return { kind, mhz: index ? "60" : "100" }
  }
}

export const newEvent = (signal: string, width: number): StartEvent => ({
  signal,
  width,
  value: "1",
  wait: "0",
  again: true,
})

// The wide input that seems to belong to a valid: i_data or i_instr for i_valid.
export function dataOf(
  valid: string,
  inputs: { name: string; width: number }[]
) {
  if (!/valid|vld/i.test(valid)) return
  const wide = inputs.filter(
    ({ name, width }) => width > 1 && !isResetName(name)
  )
  const base = valid.replace(/_?(valid|vld)/i, "").toLowerCase()
  const isNamed = (name: string) =>
    [base, `${base}_data`, `${base}data`].includes(name.toLowerCase())
  return (
    wide.find(({ name }) => isNamed(name)) ??
    (wide.length === 1 ? wide[0] : undefined)
  )?.name
}

// The clock that a name seems to belong to: wclk for wdata, clk_rd for rd_en.
export function clockFor(name: string, clocks: string[]) {
  return clocks
    .map((clock) => ({
      clock,
      part: clock.replace(/_?a?(clk|clock)(_?i)?_?/i, "").toLowerCase(),
    }))
    .filter(({ part }) => part && name.toLowerCase().startsWith(part))
    .sort((a, b) => b.part.length - a.part.length)
    .at(0)?.clock
}

// "12", "-1", "0xff", "8'hff" or "0b1x" as Verilog. Undefined when it isn't a
// number or doesn't fit.
export function parseValue(text: string, width: number): string | undefined {
  const trimmed = text.trim().replaceAll("_", "").toLowerCase()
  if (/^-?\d+$/.test(trimmed)) {
    const value = BigInt(trimmed)
    const size = 1n << BigInt(width)
    if (value >= size || value < -(size >> 1n)) return
    return `${width}'h${BigInt.asUintN(width, value).toString(16)}`
  }
  const match = /^(?:0|\d*')([xhbd])([0-9a-fxz]+)$/.exec(trimmed)
  if (!match) return /^[xz]$/.test(trimmed) ? `${width}'b${trimmed}` : undefined
  const [, letter, digits] = match
  if (letter === "d") return parseValue(digits, width)
  const isHex = letter !== "b"
  if (!isHex && !/^[01xz]+$/.test(digits)) return
  const bits = [...digits]
    .map((digit) =>
      !isHex
        ? digit
        : /[xz]/.test(digit)
          ? digit.repeat(4)
          : parseInt(digit, 16).toString(2).padStart(4, "0")
    )
    .join("")
  const short = bits.replace(/^0+(?=.)/, "")
  // A leading hex digit can have more bits than are left: 7'hxx.
  const fits = short.length <= width || (isHex && /^[xz]+$/.test(short))
  if (!fits || short.length >= width + 4) return
  return `${width}'b${short.slice(-width)}`
}

const isCount = (text: string, least = 0) =>
  /^\d{1,9}$/.test(text.trim()) && Number(text) >= least

const MAX_LIST = 4096

// "1, 2, 0xff*3": the last one three times. Undefined when it isn't a list.
export function readList(text: string, width: number) {
  const values: string[] = []
  for (const item of text.split(/[\s,;]+/).filter(Boolean)) {
    const [, written, times = "1"] =
      /^([^*]+)(?:\*(\d{1,4}))?$/.exec(item) ?? []
    const value = written && parseValue(written, width)
    if (!value) return { values, wrong: item }
    values.push(...Array<string>(Number(times)).fill(value))
  }
  return { values }
}

export type Pause =
  | { from: number; to?: number } // stops in these cycles, until the end
  | { word: number; wait?: number } // more cycles after a word

// "20-30, @3+10": nothing new in cycles 20 to 30, and 10 cycles more after word 3.
// Without the second number it doesn't go on anymore.
export function readPauses(text = "") {
  const pauses: Pause[] = []
  for (const item of text.split(/[\s,;]+/).filter(Boolean)) {
    const cycles = /^(\d{1,9})-(\d{1,9})?$/.exec(item)
    const word = /^@(\d{1,9})(?:\+(\d{1,9}))?$/.exec(item)
    const second = (cycles ?? word)?.[2]
    const end = second === undefined ? undefined : Number(second)
    if (cycles && (end ?? Infinity) >= Number(cycles[1])) {
      pauses.push({ from: Number(cycles[1]), to: end })
    } else if (word) pauses.push({ word: Number(word[1]), wait: end })
    else return { pauses, wrong: item }
  }
  return { pauses }
}

function startError({ from, after }: Start) {
  if (!isCount(from)) return "Use a whole number for the first cycle."
  if (!after) return
  if (!after.signal) return "Choose the signal that starts it."
  if (parseValue(after.value, after.width) === undefined) {
    return `"${after.value}" isn't a value of ${after.signal}.`
  }
  if (!isCount(after.wait)) return "Use a whole number of cycles to wait."
}

function streamError(stream: Stream) {
  const { every = "", count = "", pauses } = stream
  if (every.trim() && !isCount(every, 1)) {
    return "A new word takes 1 cycle or more."
  }
  if (count.trim() && !isCount(count, 1)) return "Use 1 word or more."
  const { wrong } = readPauses(pauses)
  if (wrong) {
    return `"${wrong}" isn't a pause. Use 20-30 for cycles, or @3+10 for 10 cycles after word 3.`
  }
  return startError(stream)
}

export function stimulusError(
  stimulus: Stimulus,
  width: number
): string | undefined {
  const check = (text: string) =>
    parseValue(text, width) === undefined
      ? `"${text}" isn't a value of ${width} bit${width > 1 ? "s" : ""}.`
      : undefined
  switch (stimulus.kind) {
    case "clock": {
      const mhz = /^\d+(\.\d+)?$/.test(stimulus.mhz.trim())
        ? Number(stimulus.mhz)
        : 0
      if (width !== 1) return "A clock has 1 bit."
      return mhz >= 0.001 && mhz <= 100_000
        ? undefined
        : "Use 0.001 to 100000 MHz."
    }
    case "pulse": {
      const { idle, value, cycles, every } = stimulus
      const wrong = check(idle) ?? check(value)
      if (wrong) return wrong
      const late = startError(stimulus)
      if (late) return late
      if (cycles.trim() && !(isCount(cycles) && Number(cycles) >= 1)) {
        return "It takes 1 cycle or more. Leave it empty to stay until the end."
      }
      if (!every.trim()) return
      if (!cycles.trim()) return "It can't repeat when it stays until the end."
      return isCount(every) && Number(every) > Number(cycles)
        ? undefined
        : `Repeat it every ${Number(cycles) + 1} cycles or more.`
    }
    case "constant": {
      const { value, from, idle, after } = stimulus
      const wrong = check(value) ?? startError(stimulus)
      return wrong ?? (after || Number(from) ? check(idle) : undefined)
    }
    case "counter":
      return (
        check(stimulus.start) ?? check(stimulus.step) ?? streamError(stimulus)
      )
    case "list": {
      const { values, wrong } = readList(stimulus.values, width)
      if (wrong)
        return check(wrong.split("*")[0]) ?? `"${wrong}" isn't a value.`
      if (!values.length)
        return "Write one value or more, such as 1, 2, 0xff*3."
      if (values.length > MAX_LIST) {
        return `Use up to ${MAX_LIST} values. A .mem file can have more.`
      }
      return streamError(stimulus)
    }
    case "random":
      return isCount(stimulus.seed)
        ? streamError(stimulus)
        : "Use a whole number for the seed."
    case "memory": {
      const { file, size, bits } = stimulus
      if (!/^[\w./+-]+$/.test(file)) return "Choose a .mem file."
      if (!size) return `${file} can't be read.`
      if (bits > width) return `${file} has words of ${bits} bits.`
      return streamError(stimulus)
    }
    case "valid":
    case "done":
      if (width !== 1) return `A ${stimulus.kind} has 1 bit.`
      return stimulus.of ? undefined : "Choose the data that it belongs to."
  }
}

export function cyclesError(cycles: number) {
  if (!Number.isInteger(cycles) || cycles < 1 || cycles > MAX_CYCLES) {
    return `Choose 1 to ${MAX_CYCLES} cycles.`
  }
}
