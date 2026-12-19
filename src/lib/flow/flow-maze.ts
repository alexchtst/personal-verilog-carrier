import type { XYPosition } from "@xyflow/react"

// Finds the cheapest way for a line around the blocks. It never goes through one,
// and only runs on top of another signal when there is no other way.

export type Segment = { net: string; from: XYPosition; to: XYPosition }
export type Box = { left: number; right: number; top: number; bottom: number }

export const STUB = 16 // straight part at a pin, before the first corner
export const LANE = 10 // between neighboring lines
export const MIN_GAP = 7 // closer than this counts as on top of each other
// From a block to a line above, below or at a pin: less than PIN_RADIUS, so that
// a pin is outside its own block. Lines that pass the pins need more room.
const BLOCK_GAP = 4
const PINS_GAP = 12

export const COST = {
  overlap: 1000,
  untidy: 10, // almost on the line of the same signal
  crossing: 3,
  corner: 1.5,
  length: 1 / 50,
}
// Along the line of the same signal, so that branches share it.
const SHARED = 0.4
const LANES = 6 // at every side of a block
const SPACING = 3 // between two places on the grid

// Whether two ranges have more in common than a point.
export function rangesMeet(
  a1: number,
  a2: number,
  b1: number,
  b2: number,
  pad = 0
) {
  return (
    Math.max(Math.min(a1, a2), Math.min(b1, b2)) <
    Math.min(Math.max(a1, a2), Math.max(b1, b2)) + pad
  )
}

export function isBlocked(
  { left, right, top, bottom }: Box,
  from: XYPosition,
  to: XYPosition
) {
  const gap = from.x === to.x && from.y !== to.y ? PINS_GAP : BLOCK_GAP
  return (
    Math.max(from.x, to.x) > left - gap &&
    Math.min(from.x, to.x) < right + gap &&
    Math.max(from.y, to.y) > top - BLOCK_GAP &&
    Math.min(from.y, to.y) < bottom + BLOCK_GAP
  )
}

const rounded = (value: number) => Math.round(value * 10) / 10

// The places on one side of the grid: all that are needed, and the others only
// where there is nothing close by yet, because every place takes time.
function placesOf(needed: number[], others: number[]) {
  const places = [...new Set(needed.map(rounded))].sort((a, b) => a - b)
  const result: number[] = []
  let next = 0
  for (const value of others.map(rounded).sort((a, b) => a - b)) {
    while (places[next] <= value) result.push(places[next++])
    const last = result.at(-1) ?? -Infinity
    const isFree = value - last >= SPACING
    if (isFree && !(places[next] - value < SPACING)) result.push(value)
  }
  return [...result, ...places.slice(next)]
}

// The lowest number first.
class Queue {
  private items: { key: number; cost: number }[] = []

  push(key: number, cost: number) {
    const { items } = this
    let index = items.length
    items.push({ key, cost })
    while (index) {
      const parent = (index - 1) >> 1
      if (items[parent].cost <= cost) break
      items[index] = items[parent]
      index = parent
    }
    items[index] = { key, cost }
  }

  pop() {
    const { items } = this
    const first = items[0]
    const last = items.pop()
    if (!last || !items.length) return first
    let index = 0
    for (;;) {
      let child = index * 2 + 1
      if (child >= items.length) break
      if (items[child + 1]?.cost < items[child].cost) child++
      if (items[child].cost >= last.cost) break
      items[index] = items[child]
      index = child
    }
    items[index] = last
    return first
  }
}

// What a line meets on one column (or row) of the grid: `along` is the direction
// of the line, `across` the other one.
type Line = {
  blocked: [number, number][]
  others: [number, number][] // signals that are too close
  near: [number, number][] // the same signal, almost on this line
  shared: [number, number][] // the same signal
}

function linesOf(
  values: number[],
  along: "x" | "y",
  net: string,
  placed: Segment[],
  boxes: Box[]
) {
  const across = along === "x" ? "y" : "x"
  const room = along === "x" ? BLOCK_GAP : PINS_GAP
  const parallel = placed.filter(({ from, to }) => from[across] === to[across])
  return values.map((value): Line => {
    const line: Line = { blocked: [], others: [], near: [], shared: [] }
    for (const { left, right, top, bottom } of boxes) {
      const [low, high] = along === "x" ? [top, bottom] : [left, right]
      if (value <= low - room || value >= high + room) continue
      line.blocked.push(along === "x" ? [left, right] : [top, bottom])
    }
    for (const { net: other, from, to } of parallel) {
      const gap = Math.abs(from[across] - value)
      if (gap >= MIN_GAP) continue
      const range: [number, number] = [from[along], to[along]]
      if (other !== net) line.others.push(range)
      else if (gap > 0.1) line.near.push(range)
      else line.shared.push(range)
    }
    return line
  })
}

// The lines of other signals between every two neighboring columns (or rows).
function crossingsOf(
  values: number[],
  along: "x" | "y",
  net: string,
  placed: Segment[]
) {
  const across = along === "x" ? "y" : "x"
  const found = values.map((): [number, number][] => [])
  for (const { net: other, from, to } of placed) {
    if (other === net || from[along] !== to[along]) continue
    if (from[across] === to[across]) continue
    const index = values.findIndex((value) => value >= from[along])
    if (index > 0) found[index].push([from[across], to[across]])
  }
  return found
}

// The corner points, with both pins. Nothing when the pins are shut in.
export function findWay(
  net: string,
  from: XYPosition,
  to: XYPosition,
  placed: Segment[],
  boxes: Box[]
): XYPosition[] | undefined {
  const needed = { x: [from.x, to.x], y: [from.y, to.y] }
  const others: typeof needed = { x: [], y: [] }
  for (let lane = 0; lane < LANES; lane++) {
    const away = STUB + lane * LANE
    others.x.push(from.x + away, to.x - away)
    for (const { left, right, top, bottom } of boxes) {
      others.x.push(left - 5 - away, right + 5 + away)
      others.y.push(top - away, bottom + away)
    }
  }
  // Next to the lines that are already there, and on those of the same signal.
  for (const { net: other, from: a, to: b } of placed) {
    const axis = a.x === b.x ? "x" : "y"
    if (other === net) needed[axis].push(a[axis])
    else others[axis].push(a[axis] - LANE, a[axis] + LANE)
  }
  const columns = placesOf(needed.x, others.x)
  const rows = placesOf(needed.y, others.y)
  const find = (values: number[], value: number) =>
    values.indexOf(rounded(value))

  const horizontal = linesOf(rows, "x", net, placed, boxes)
  const vertical = linesOf(columns, "y", net, placed, boxes)
  const acrossColumns = crossingsOf(columns, "x", net, placed)
  const acrossRows = crossingsOf(rows, "y", net, placed)

  // The cost of the step that ends at values[index], infinite when it's blocked.
  function stepCost(
    { blocked, others, near, shared }: Line,
    crossing: [number, number][],
    start: number,
    end: number,
    at: number
  ) {
    for (const [low, high] of blocked) {
      if (end > low - BLOCK_GAP && start < high + BLOCK_GAP) return Infinity
    }
    let cost = (end - start) * COST.length
    const meets = ([a, b]: [number, number]) =>
      rangesMeet(start, end, a, b, MIN_GAP)
    const covers = ([a, b]: [number, number]) =>
      Math.min(a, b) <= start && Math.max(a, b) >= end
    if (shared.some(covers)) cost *= SHARED
    if (others.some(meets)) cost += COST.overlap
    if (near.some(meets)) cost += COST.untidy
    for (const [a, b] of crossing) {
      if (at > Math.min(a, b) && at < Math.max(a, b)) cost += COST.crossing
    }
    return cost
  }

  // A state is a place on the grid with the direction of the line there.
  const width = columns.length
  const keyOf = (column: number, row: number, isVertical: boolean) =>
    (row * width + column) * 2 + (isVertical ? 1 : 0)
  const goal = { column: find(columns, to.x), row: find(rows, to.y) }
  const first = keyOf(find(columns, from.x), find(rows, from.y), false)
  const last = keyOf(goal.column, goal.row, false)
  const costs = new Float64Array(width * rows.length * 2).fill(Infinity)
  const previous = new Int32Array(costs.length).fill(-1)
  const queue = new Queue()
  // At least this much more: the distance, and two corners to another height.
  const left = (column: number, row: number, isVertical: boolean) =>
    (Math.abs(columns[column] - to.x) + Math.abs(rows[row] - to.y)) *
      COST.length +
    (isVertical ? 1 : row === goal.row ? 0 : 2) * COST.corner
  // Of the step to this place from the one before it, in both directions.
  const steps = new Float64Array(costs.length).fill(-1)
  costs[first] = 0
  queue.push(first, 0)

  for (let item = queue.pop(); item; item = queue.pop()) {
    const { key } = item
    if (key === last) break
    const isVertical = key % 2 === 1
    const column = (key >> 1) % width
    const row = Math.floor((key >> 1) / width)
    if (item.cost > costs[key] + left(column, row, isVertical) + 1e-9) continue

    const reach = (x: number, y: number, vertically: boolean, cost: number) => {
      const next = keyOf(x, y, vertically)
      const total = costs[key] + cost
      if (total >= costs[next] - 1e-9) return
      costs[next] = total
      previous[next] = key
      queue.push(next, total + left(x, y, vertically))
    }
    // Lines leave a pin to the right and arrive at one from the left.
    const isPin = key === first
    if (!isPin && !(column === goal.column && row === goal.row)) {
      reach(column, row, !isVertical, COST.corner)
    }
    for (const step of isPin ? [1] : [1, -1]) {
      const x = isVertical ? column : column + step
      const y = isVertical ? row + step : row
      if (x < 0 || y < 0 || x >= width || y >= rows.length) continue
      const isGoal = x === goal.column && y === goal.row
      if (isGoal && (isVertical || step === -1)) continue
      const end = keyOf(Math.max(column, x), Math.max(row, y), isVertical)
      if (steps[end] === -1) {
        steps[end] = isVertical
          ? stepCost(
              vertical[x],
              acrossRows[Math.max(row, y)],
              rows[Math.min(row, y)],
              rows[Math.max(row, y)],
              columns[x]
            )
          : stepCost(
              horizontal[y],
              acrossColumns[Math.max(column, x)],
              columns[Math.min(column, x)],
              columns[Math.max(column, x)],
              rows[y]
            )
      }
      if (steps[end] < Infinity) reach(x, y, isVertical, steps[end])
    }
  }
  if (costs[last] === Infinity) return

  const points = [to]
  let before = last
  for (let key = previous[last]; key !== -1; key = previous[key]) {
    // Only where it turns.
    if (key % 2 !== before % 2) {
      const column = (key >> 1) % width
      const row = Math.floor((key >> 1) / width)
      points.push({ x: columns[column], y: rows[row] })
    }
    before = key
  }
  points.push(from)
  return points.reverse()
}
