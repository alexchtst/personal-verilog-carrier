import {
  clockLabels,
  endOfCycle,
  indexAt,
  valueText,
  type Radix,
  type Vcd,
  type Wave,
} from "@/lib/waves/vcd"

// Simulation results for other programs.

export type CsvOptions = {
  waves: Wave[]
  clock: number // the index of the cycle signal in `waves` of the VCD
  from: number // the first and the last cycle
  to: number
  radix: Radix
  hasNames: boolean // of states, instead of their numbers
  // A row per cycle with a column per signal, or a row per change of a signal.
  layout: "cycles" | "changes"
}

const cell = (text: string) =>
  /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
const line = (cells: (string | number)[]) =>
  cells.map((item) => cell(String(item))).join(",") + "\n"

// Every line of the file, the names of the columns first.
export function csvLines(vcd: Vcd, options: CsvOptions) {
  return options.layout === "cycles"
    ? cycleLines(vcd, options)
    : changeLines(vcd, options)
}

// A clock has the same value in every cycle of its own, so it has no column.
export function columnsOf(vcd: Vcd, { waves, clock, layout }: CsvOptions) {
  const clocks = layout === "cycles" ? clockLabels(vcd) : undefined
  const counter = vcd.waves[clock]
  return waves.filter((wave) => wave !== counter && !clocks?.has(wave.label))
}

const nanoseconds = (vcd: Vcd, time: number) =>
  +((time * vcd.picoseconds) / 1000).toFixed(3)
const textOf = (wave: Wave, value: string, options: CsvOptions) =>
  valueText(
    options.hasNames ? wave : { ...wave, names: undefined },
    value,
    options.radix
  )

// The values at the end of every cycle: what the next posedge reads, like the
// table.
function cycleLines(vcd: Vcd, options: CsvOptions) {
  const counter = vcd.waves[options.clock]
  const waves = columnsOf(vcd, options)
  const lines = [line(["cycle", "time_ns", ...waves.map(({ label }) => label)])]
  // Only moves forward, so every value is looked at once.
  const start = endOfCycle(counter, options.from, vcd.end)
  const columns = waves.map((wave) => {
    const index = indexAt(wave.times, start)
    const text = index < 0 ? "" : textOf(wave, wave.values[index], options)
    return { wave, index, text }
  })
  for (let cycle = options.from; cycle <= options.to; cycle++) {
    const time = endOfCycle(counter, cycle, vcd.end)
    for (const column of columns) {
      const { times, values } = column.wave
      const before = column.index
      while (times[column.index + 1] <= time) column.index++
      if (column.index !== before) {
        column.text = textOf(column.wave, values[column.index], options)
      }
    }
    lines.push(
      line([
        cycle,
        nanoseconds(vcd, counter.times[cycle]),
        ...columns.map(({ text }) => text),
      ])
    )
  }
  return lines
}

// What every signal is at the start, then only what changes.
function changeLines(vcd: Vcd, options: CsvOptions) {
  const counter = vcd.waves[options.clock]
  const start = counter.times[options.from]
  const end = endOfCycle(counter, options.to, vcd.end)
  const changes: { time: number; wave: Wave; value: string }[] = []
  for (const wave of columnsOf(vcd, options)) {
    const { times, values } = wave
    const first = Math.max(indexAt(times, start), 0)
    for (let index = first; index < times.length; index++) {
      if (times[index] > end) break
      const time = Math.max(times[index], start)
      changes.push({ time, wave, value: values[index] })
    }
  }
  // Keeps the order of the signals for changes at the same time.
  changes.sort((a, b) => a.time - b.time)
  return [
    line(["time_ns", "cycle", "signal", "value"]),
    ...changes.map(({ time, wave, value }) =>
      line([
        nanoseconds(vcd, time),
        indexAt(counter.times, time),
        wave.label,
        textOf(wave, value, options),
      ])
    ),
  ]
}
