import type { RunInfo, RunSignal } from "@/lib/flow/flow-design"

// Reads the VCD file of a simulation, and writes its values as text.

export type Wave = {
  label: string
  isCycle: boolean // counts the cycles of a clock, always a normal number
  width: number
  // The value is values[i] from times[i] on. One character per bit: 0 1 x z.
  times: number[]
  values: string[]
  names?: Map<string, string> // of its values, such as the states of a machine
}

// `picoseconds` is the length of one time step.
export type Vcd = { waves: Wave[]; end: number; picoseconds: number }

const units = { s: 1e12, ms: 1e9, us: 1e6, ns: 1e3, ps: 1, fs: 1e-3 }

// `isComplete` is false when the simulation was ended halfway: then the last
// line can be cut off.
function readVcd(
  text: string,
  clock: RunSignal[], // clk, cycle, clk, cycle, ...
  signals: RunSignal[],
  isComplete: boolean
): Vcd {
  const lines = text.split("\n")
  if (!isComplete) lines.pop()
  const byPath = new Map(
    [...clock, ...signals].map(({ label, path }, index): [string, Wave] => {
      const isCycle = index < clock.length && index % 2 === 1
      return [path, { label, isCycle, width: 1, times: [], values: [] }]
    })
  )
  const scale = /\$timescale\s+(\d+)\s*([munpf]?s)/.exec(text.slice(0, 2000))
  const picoseconds = scale
    ? Number(scale[1]) * units[scale[2] as keyof typeof units]
    : 1

  // The header: which code stands for which signals.
  const byCode = new Map<string, Wave[]>()
  const scopes: string[] = []
  let index = 0
  for (; index < lines.length; index++) {
    const words = lines[index].trim().split(/\s+/)
    if (words[0] === "$enddefinitions") break
    if (words[0] === "$scope") scopes.push(words[2])
    else if (words[0] === "$upscope") scopes.pop()
    else if (words[0] === "$var") {
      // $var reg 4 $ ptr [3:0] $end. The first scope is the testbench.
      const name = words[4].replace(/^\\/, "")
      const wave = byPath.get([...scopes.slice(1), name].join("."))
      if (!wave) continue
      wave.width = words[1] === "real" ? 0 : Number(words[2])
      byCode.set(words[3], [...(byCode.get(words[3]) ?? []), wave])
    }
  }

  let time = 0
  for (index++; index < lines.length; index++) {
    const line = lines[index]
    const first = line[0]
    if (first === "#") {
      time = Number(line.slice(1))
      continue
    }
    if (!first || first === "$") continue
    const space = line.indexOf(" ")
    const isLong = first === "b" || first === "r"
    const code = isLong ? line.slice(space + 1) : line.slice(1)
    const found = byCode.get(code)
    if (!found) continue
    for (const wave of found) {
      const value = isLong ? line.slice(1, space) : first
      add(wave, time, first === "r" ? value : fill(value, wave.width))
    }
  }

  // What happens at the very end belongs to a cycle that wasn't simulated.
  const waves = [...byPath.values()]
  for (const { times, values } of waves) {
    while (times.length > 1 && times[times.length - 1] >= time) {
      times.pop()
      values.pop()
    }
  }
  return { waves, end: time, picoseconds }
}

// Undefined when it was ended before the first cycle.
export function vcdOf(
  text: string,
  { clock, signals, status }: Pick<RunInfo, "clock" | "signals" | "status">
) {
  if (!text) return
  const vcd = readVcd(text, clock, signals, status === "done")
  return vcd.waves[1].times.length ? vcd : undefined
}

function add({ times, values }: Wave, time: number, value: string) {
  const last = times.length - 1
  if (times[last] === time) values[last] = value
  else if (values[last] !== value) {
    times.push(time)
    values.push(value)
  }
}

// A VCD file leaves out leading bits: "x" for 8 bits is xxxxxxxx, "1" is 00000001.
function fill(value: string, width: number) {
  return value.padStart(width, value[0] === "1" ? "0" : value[0])
}

// The index of the value at a time, -1 before the first one.
export function indexAt(times: number[], time: number) {
  let low = 0
  let high = times.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (times[middle] <= time) low = middle + 1
    else high = middle
  }
  return low - 1
}

// The last moment of a cycle: its values are what the next posedge reads.
export const endOfCycle = ({ times }: Wave, cycle: number, end: number) =>
  Math.max((times[cycle + 1] ?? end) - 1, times[cycle])

// Every signal that is a clock, also inside another module.
export function clockLabels({ waves }: Vcd) {
  const clocks = waves.filter((_, index) => waves[index + 1]?.isCycle)
  const isClock = ({ times }: Wave) =>
    clocks.some(
      (clock) =>
        times.length === clock.times.length &&
        times.every((time, index) => time === clock.times[index])
    )
  return new Set(waves.filter(isClock).map(({ label }) => label))
}

export const radixes = ["Hex", "Unsigned", "Signed", "Binary"] as const
export type Radix = (typeof radixes)[number]

export function formatValue(value: string, width: number, radix: Radix) {
  if (width <= 1 || radix === "Binary") return value
  if (radix === "Hex") {
    const digits = Math.ceil(width / 4)
    const bits = value.padStart(digits * 4, value[0] === "1" ? "0" : value[0])
    return bits.replace(/..../g, (four) =>
      four.includes("x")
        ? "x"
        : four.includes("z")
          ? four === "zzzz"
            ? "z"
            : "x"
          : parseInt(four, 2).toString(16)
    )
  }
  if (/x/.test(value)) return "x"
  if (/z/.test(value)) return /^z+$/.test(value) ? "z" : "x"
  const number = BigInt(`0b${value}`)
  return String(radix === "Signed" ? BigInt.asIntN(width, number) : number)
}

export function textAt(wave: Wave, time: number, radix: Radix) {
  const index = indexAt(wave.times, time)
  if (index < 0) return ""
  return valueText(wave, wave.values[index], radix)
}

// Names take the place of numbers, except in binary.
export function valueText(wave: Wave, value: string, radix: Radix) {
  const name = radix === "Binary" ? undefined : wave.names?.get(value)
  return (
    name ?? formatValue(value, wave.width, wave.isCycle ? "Unsigned" : radix)
  )
}

export const valueColor = (text: string) =>
  /^[\da-fxz]*x[\da-fxz]*$/.test(text)
    ? "text-destructive"
    : /^z+$/.test(text)
      ? "text-amber-600 dark:text-amber-400"
      : undefined

// "u_fifo.wfull" -> "u_fifo." and "wfull".
export function splitLabel(label: string) {
  const start = label.lastIndexOf(".") + 1
  return { block: label.slice(0, start), name: label.slice(start) }
}
