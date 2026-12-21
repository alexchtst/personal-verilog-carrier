import {
  MONO,
  SANS,
  attributes,
  ink,
  pictureOf,
  textElement,
  widthOf,
} from "@/lib/capture/picture"
import {
  endOfCycle,
  indexAt,
  splitLabel,
  valueText,
  type Radix,
  type Vcd,
  type Wave,
} from "@/lib/waves/vcd"
import type { WaveRow } from "@/lib/waves/wave-rows"

const ROW = 28
const RULER = 28
const PADDING = 12
const FONT = 12
const CHARACTER = widthOf("0", MONO, FONT)

export type WaveOptions = {
  from: number // the first and the last cycle
  to: number
  cycleWidth: number
  radix: Radix
  isShort: boolean // names without their block
  hasGrid: boolean
  background?: string
}

export function wavePicture(vcd: Vcd, rows: WaveRow[], options: WaveOptions) {
  const { from, to, cycleWidth, radix, isShort, hasGrid, background } = options
  const cycles = vcd.waves[1]
  const nameOf = ({ label }: Wave) => (isShort ? splitLabel(label).name : label)
  const names = rows.map((row) =>
    "wave" in row
      ? widthOf(nameOf(row.wave), MONO, FONT)
      : widthOf(row.name, SANS, FONT, 700)
  )
  const left = PADDING + Math.max(...names, widthOf("cycle", SANS, FONT)) + 12
  const right = left + (to - from + 1) * cycleWidth
  const bottom = PADDING + RULER + rows.length * ROW
  const start = cycles.times[from]
  const end = endOfCycle(cycles, to, vcd.end) + 1
  const xOf = (time: number) =>
    left + ((time - start) / (end - start)) * (right - left)

  const content: string[] = []
  // The cycle numbers, as many as fit.
  const wanted = (String(to).length * CHARACTER + 12) / cycleWidth
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((n) => n >= wanted)!
  const middle = PADDING + RULER / 2 - 2
  content.push(
    textElement("cycle", left - 12, middle, {
      "font-family": SANS,
      "font-size": FONT,
      "text-anchor": "end",
      fill: ink.muted,
    })
  )
  for (let cycle = from; cycle <= to; cycle++) {
    const x = xOf(cycles.times[cycle])
    // Cycle 0 ends at the first posedge, so it can be shorter.
    const next = xOf(Math.min(cycles.times[cycle + 1] ?? end, end))
    const isNumbered = cycle % step === 0
    if (hasGrid || isNumbered) {
      content.push(
        `<path${attributes({
          d: `M${x.toFixed(2)} ${PADDING + RULER - 6}V${hasGrid ? bottom : PADDING + RULER}`,
          stroke: ink.grid,
        })}/>`
      )
    }
    if (!isNumbered) continue
    content.push(
      textElement(String(cycle), (x + next) / 2, middle, {
        "font-family": MONO,
        "font-size": FONT - 1,
        "text-anchor": "middle",
        fill: ink.muted,
      })
    )
  }

  rows.forEach((row, index) => {
    const top = PADDING + RULER + index * ROW
    if ("group" in row) {
      content.push(
        `<rect${attributes({ x: PADDING, y: top + 3, width: right - PADDING, height: ROW - 6, fill: ink.fill })}/>`,
        textElement(row.name, PADDING + 4, top + ROW / 2, {
          "font-family": SANS,
          "font-size": FONT,
          "font-weight": 700,
          fill: ink.text,
        })
      )
      return
    }
    content.push(
      textElement(nameOf(row.wave), left - 12, top + ROW / 2, {
        "font-family": MONO,
        "font-size": FONT,
        "text-anchor": "end",
        fill: ink.text,
      }),
      ...waveElements(row.wave, start, end, xOf, top, radix)
    )
  })
  return pictureOf(content, right + PADDING, bottom + PADDING, background)
}

// One wave between two times.
function waveElements(
  wave: Wave,
  from: number,
  to: number,
  xOf: (time: number) => number,
  rowTop: number,
  radix: Radix
) {
  const { times, values, width } = wave
  const top = rowTop + 6
  const bottom = rowTop + ROW - 6
  const middle = (top + bottom) / 2
  const at = (x: number, y: number) => `${x.toFixed(2)} ${y}`
  const shapes: string[] = []
  const texts: string[] = []
  let line = "" // of a single bit, as one path
  let before: number | undefined // the height of the line so far

  for (
    let index = Math.max(indexAt(times, from), 0);
    index < times.length && times[index] < to;
    index++
  ) {
    const start = xOf(Math.max(times[index], from))
    const stop = xOf(Math.min(times[index + 1] ?? to, to))
    const value = values[index]
    const isUnknown = value.includes("x")
    if (/^z+$/.test(value)) {
      shapes.push(
        `<path${attributes({ d: `M${at(start, middle)}H${stop.toFixed(2)}`, stroke: ink.open, fill: "none" })}/>`
      )
      before = undefined
      continue
    }
    if (width === 1 && !isUnknown) {
      const level = value === "1" ? top : bottom
      line += before === undefined ? `M${at(start, level)}` : `V${level}`
      line += `H${stop.toFixed(2)}`
      before = level
      continue
    }
    before = undefined
    const slope = Math.min(3, (stop - start) / 2)
    // Open at the sides where the value goes on outside of the picture.
    const isCutLeft = times[index] < from
    const isCutRight = (times[index + 1] ?? Infinity) > to
    const [left, right] = [start + slope, stop - slope]
    const upper = `M${isCutLeft ? at(start, top) : `${at(start, middle)}L${at(left, top)}`}L${isCutRight ? at(stop, top) : `${at(right, top)}L${at(stop, middle)}`}`
    const lower = `M${isCutLeft ? at(start, bottom) : `${at(start, middle)}L${at(left, bottom)}`}L${isCutRight ? at(stop, bottom) : `${at(right, bottom)}L${at(stop, middle)}`}`
    if (isUnknown) {
      shapes.push(
        `<rect${attributes({ x: start, y: top, width: stop - start, height: bottom - top, fill: ink.unknown, "fill-opacity": 0.12 })}/>`
      )
    }
    const color = isUnknown ? ink.unknown : ink.line
    shapes.push(
      `<path${attributes({ d: upper + lower, stroke: color, fill: "none" })}/>`
    )
    const text = valueText(wave, value, radix)
    const room = Math.floor((stop - start - 6) / CHARACTER)
    const shown =
      room >= text.length
        ? text
        : room >= 3
          ? `${text.slice(0, room - 1)}…`
          : ""
    if (shown) {
      texts.push(
        textElement(shown, (start + stop) / 2, middle, {
          "font-family": MONO,
          "font-size": FONT - 1,
          "text-anchor": "middle",
          fill: color,
        })
      )
    }
  }
  if (line) {
    shapes.push(
      `<path${attributes({ d: line, stroke: ink.line, fill: "none" })}/>`
    )
  }
  return [...shapes, ...texts]
}
