import type { XYPosition } from "@xyflow/react"

import {
  MONO,
  SANS,
  attributes,
  ink,
  pictureOf,
  textElement,
  widthOf,
} from "@/lib/capture/picture"
import { pathThrough } from "@/lib/flow/flow-wires"
import { wayText, type Machine } from "@/lib/waves/state-machine"

// The states below each other in the order of the code. A step to the next state is
// a straight arrow, a jump ahead goes around on the right and a way back on the left.
// Every jump leaves its state in a row of its own, so that the conditions never end
// up on top of each other.

const MARGIN = 20
const FONT = 11
const LINE = 14
const STATE_FONT = 13
const MIN_HEIGHT = 38
const LANE = 14 // between two vertical lines
const ARROW = 7
const WRAP = 38 // characters of a condition on one line

export type ConditionStyle = "full" | "short" | "none"
export type MachineOptions = { style: ConditionStyle; background?: string }

type Side = -1 | 1
type Jump = { from: number; to: number; side: Side; lines: string[] }
type Box = {
  text: string
  isAny: boolean
  top: number
  height: number
  // The heights of what leaves it and what arrives, per side.
  rows: Map<Jump, number>
  arrivals: Partial<Record<Side, number>>
}

function wrap(text: string) {
  const lines: string[] = []
  for (const part of text.split(/ (?=&& |\|\| )/)) {
    const last = lines.at(-1)
    if (last && last.length + part.length < WRAP) {
      lines[lines.length - 1] = `${last} ${part}`
    } else lines.push(part)
  }
  return lines
}

function linesOf(ways: Machine["transitions"][number]["ways"], style: string) {
  if (style === "none") return []
  const texts = ways.map((tests) => wayText(tests, style === "short"))
  // One that is always true needs no others.
  if (texts.includes("")) return []
  return [...new Set(texts)].flatMap((text, index) =>
    wrap(index ? `or ${text}` : text)
  )
}

const rowHeight = ({ lines }: Jump) => Math.max(lines.length, 1) * LINE + 8
const ARRIVAL = 18

export function machinePicture(
  { states, start, transitions }: Machine,
  { style, background }: MachineOptions
) {
  const hasAny = transitions.some(({ from }) => from === undefined)
  const names = [...states, ...(hasAny ? ["any state"] : [])]
  const jumps: Jump[] = []
  const steps = new Map<number, string[]>() // by the state that they leave
  for (const { from, to, ways } of transitions) {
    const source = from === undefined ? states.length : states.indexOf(from)
    const target = states.indexOf(to)
    const lines = linesOf(ways, style)
    if (target === source + 1) steps.set(source, lines)
    else {
      const side = target < source ? -1 : 1
      jumps.push({ from: source, to: target, side, lines })
    }
  }

  // The places of the boxes, and of the rows at their sides.
  let y = MARGIN + (start ? 34 : 0)
  const boxes = names.map((text, index): Box => {
    const rows = new Map<Jump, number>()
    const arrivals: Box["arrivals"] = {}
    const sides = ([-1, 1] as const).map((side) => {
      const leaving = jumps.filter(
        (jump) => jump.from === index && jump.side === side
      )
      const isArrival = jumps.some(
        (jump) => jump.to === index && jump.side === side
      )
      const size = leaving.reduce(
        (sum, jump) => sum + rowHeight(jump),
        isArrival ? ARRIVAL : 0
      )
      return { side, leaving, isArrival, size }
    })
    const height = Math.max(
      MIN_HEIGHT,
      ...sides.map(({ size }) => (size ? size + 12 : 0))
    )
    for (const { side, leaving, isArrival, size } of sides) {
      let at = y + (height - size) / 2
      if (isArrival) {
        arrivals[side] = at + ARRIVAL / 2
        at += ARRIVAL
      }
      for (const jump of leaving) {
        at += rowHeight(jump)
        rows.set(jump, at - 3) // the text is above the line
      }
    }
    const top = y
    const step = steps.get(index)
    y += height
    if (index < names.length - 1) {
      y += step ? Math.max(step.length * LINE + 26, 36) : 26
    }
    return { text, isAny: index === states.length, top, height, rows, arrivals }
  })
  const bottom = y + MARGIN

  const textWidth = (lines: string[]) =>
    Math.max(0, ...lines.map((line) => widthOf(line, MONO, FONT)))
  const half =
    Math.max(60, ...names.map((name) => widthOf(name, SANS, STATE_FONT, 700))) /
      2 +
    16

  // How far from the middle the vertical lines of a side are. Those to the same
  // state share one, and short ones are closer.
  const laneOf = new Map<string, number>()
  const reach = { [-1]: half, [1]: half }
  for (const side of [-1, 1] as const) {
    const own = jumps.filter((jump) => jump.side === side)
    const stepWidth =
      side === 1 ? 10 + Math.max(0, ...[...steps.values()].map(textWidth)) : 0
    const first =
      Math.max(
        half + Math.max(0, ...own.map(({ lines }) => textWidth(lines))) + 16,
        own.length ? stepWidth : 0
      ) + LANE
    const spans = [...new Set(own.map(({ to }) => to))]
      .map((to) => {
        const places = own
          .filter((jump) => jump.to === to)
          .map((jump) => boxes[jump.from].rows.get(jump)!)
          .concat(boxes[to].arrivals[side]!)
        return { to, low: Math.min(...places), high: Math.max(...places) }
      })
      .sort((a, b) => a.high - a.low - (b.high - b.low))
    const lanes: (typeof spans)[] = []
    for (const span of spans) {
      const isFree = (lane: typeof spans) =>
        lane.every(
          ({ low, high }) => span.low > high + LANE || span.high < low - LANE
        )
      let index = lanes.findIndex(isFree)
      if (index === -1) index = lanes.push([]) - 1
      lanes[index].push(span)
      laneOf.set(`${side} ${span.to}`, first + index * LANE)
    }
    reach[side] = own.length
      ? first + (lanes.length - 1) * LANE
      : Math.max(half, stepWidth)
  }

  const middle = MARGIN + reach[-1]
  const label = (
    lines: string[],
    x: number,
    last: number, // the middle of the last line
    anchor: string
  ) =>
    lines.map((line, index) =>
      textElement(line, x, last - (lines.length - 1 - index) * LINE, {
        "font-family": MONO,
        "font-size": FONT,
        "text-anchor": anchor,
        fill: ink.text,
      })
    )
  const line = (points: XYPosition[]) =>
    `<path${attributes({ d: pathThrough(points, 6), stroke: ink.line, fill: "none" })}/>`
  const downArrow = (from: number, to: number) => [
    line([
      { x: middle, y: from },
      { x: middle, y: to - ARROW },
    ]),
    `<path${attributes({ d: `M${middle} ${to}l-4 ${-ARROW}h8z`, fill: ink.line })}/>`,
  ]

  const content: string[] = []
  if (start) {
    content.push(
      ...downArrow(MARGIN + 5, boxes[0].top),
      `<circle${attributes({ cx: middle, cy: MARGIN + 5, r: 5, fill: ink.line })}/>`,
      ...label(["reset"], middle + 12, MARGIN + 6, "start")
    )
  }
  for (const jump of jumps) {
    const { from, to, side, lines } = jump
    const edge = middle + side * half
    const lane = middle + side * laneOf.get(`${side} ${to}`)!
    const leave = boxes[from].rows.get(jump)!
    const arrive = boxes[to].arrivals[side]!
    content.push(
      line([
        { x: edge, y: leave },
        { x: lane, y: leave },
        { x: lane, y: arrive },
        { x: edge + side * ARROW, y: arrive },
      ]),
      `<path${attributes({ d: `M${edge} ${arrive}l${side * ARROW} -4v8z`, fill: ink.line })}/>`,
      ...label(
        lines,
        edge + side * 10,
        leave - LINE / 2 - 1,
        side === 1 ? "start" : "end"
      )
    )
  }
  for (const [index, lines] of steps) {
    const from = boxes[index].top + boxes[index].height
    const to = boxes[index + 1].top
    const center = (from + to - ARROW) / 2
    content.push(
      ...downArrow(from, to),
      ...label(
        lines,
        middle + 10,
        center + ((lines.length - 1) * LINE) / 2,
        "start"
      )
    )
  }
  for (const { text, isAny, top, height } of boxes) {
    content.push(
      `<rect${attributes({
        x: middle - half,
        y: top,
        width: half * 2,
        height,
        rx: 10,
        fill: text === start ? ink.fill : "#ffffff",
        stroke: ink.line,
        "stroke-width": 1.5,
        ...(isAny && { "stroke-dasharray": "5 4" }),
      })}/>`,
      textElement(text, middle, top + height / 2, {
        "font-family": SANS,
        "font-size": STATE_FONT,
        "font-weight": isAny ? 400 : 700,
        "text-anchor": "middle",
        fill: ink.text,
      })
    )
  }
  return pictureOf(content, middle + reach[1] + MARGIN, bottom, background)
}
