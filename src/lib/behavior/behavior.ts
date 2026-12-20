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
export const stimulusKinds = ["pulse", "constant", "counter", "clock"] as const
export type StimulusKind = (typeof stimulusKinds)[number]

// What drives one input. `clock` is the one at whose posedge it changes.
export type Stimulus = { clock?: string } & (
  | {
      kind: "pulse"
      idle: string // the value before and after it
      value: string
      from: string // its first cycle
      cycles: string // until the end when empty
      every: string // cycles until the next one, only once when empty
    }
  | {
      kind: "constant"
      value: string
      from: string // its first cycle
      idle: string // the value before that
    }
  | { kind: "counter"; start: string; step: string; from: string }
  | { kind: "clock"; mhz: string }
)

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
    case "clock":
      return { kind, mhz: index ? "60" : "100" }
  }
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

const isCount = (text: string) => /^\d{1,9}$/.test(text.trim())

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
      const { idle, value, from, cycles, every } = stimulus
      const wrong = check(idle) ?? check(value)
      if (wrong) return wrong
      if (!isCount(from)) return "Use a whole number for the first cycle."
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
      const { value, from, idle } = stimulus
      const wrong = check(value)
      if (wrong) return wrong
      if (!isCount(from)) return "Use a whole number for the first cycle."
      return Number(from) ? check(idle) : undefined
    }
    case "counter":
      return (
        check(stimulus.start) ??
        check(stimulus.step) ??
        (isCount(stimulus.from)
          ? undefined
          : "Use a whole number for the first cycle.")
      )
  }
}

export function cyclesError(cycles: number) {
  if (!Number.isInteger(cycles) || cycles < 1 || cycles > MAX_CYCLES) {
    return `Choose 1 to ${MAX_CYCLES} cycles.`
  }
}
