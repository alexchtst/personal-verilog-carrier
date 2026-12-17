import type { Edge, XYPosition } from "@xyflow/react"

import type { FlowNode } from "@/lib/flow/flow-design"

// Finds a path for every connection on the canvas. Lines of different signals
// never run on top of each other, they only cross. Connections that start at the
// same pin are the same signal, so those may share a line.

// The layout of the blocks in flow-nodes.tsx.
const FIRST_PIN = 73.5 // from the top of a block to the middle of its first pin
const PIN_HEIGHT = 24
const PORT_MIDDLE = 16
const PIN_RADIUS = 5

const STUB = 16 // straight part at a pin, before the first corner
const LANE = 10 // between neighboring lines
const MIN_GAP = 7 // closer than this counts as on top of each other
const BLOCK_GAP = 4 // less than PIN_RADIUS, so a pin is outside its own block
const MAX_LANES = 40
const MAX_CHANNELS = 36

type Segment = { net: string; from: XYPosition; to: XYPosition }
type Box = { left: number; right: number; top: number; bottom: number }
type Wire = {
  id: string
  net: string
  bundle: string
  from: XYPosition
  to: XYPosition
}

function boxOf(node: FlowNode): Box | undefined {
  if (!node.measured?.width || !node.measured.height) return
  const { x, y } = node.position
  return {
    left: x,
    right: x + node.measured.width,
    top: y,
    bottom: y + node.measured.height,
  }
}

function pinPosition(
  node: FlowNode | undefined,
  handle: string | null | undefined,
  side: "left" | "right"
): XYPosition | undefined {
  const box = node && boxOf(node)
  if (!box) return
  const x = side === "left" ? box.left - PIN_RADIUS : box.right + PIN_RADIUS
  if (node.type === "port") return { x, y: box.top + PORT_MIDDLE }
  const row = node.data.ports
    .filter(({ direction }) => (direction === "output") === (side === "right"))
    .findIndex(({ name }) => name === handle)
  if (row === -1) return
  return { x, y: box.top + FIRST_PIN + row * PIN_HEIGHT }
}

function segmentsOf(net: string, points: XYPosition[]): Segment[] {
  return points.slice(1).map((to, index) => ({ net, from: points[index], to }))
}

// Whether two ranges have more in common than a point.
function rangesMeet(a1: number, a2: number, b1: number, b2: number, pad = 0) {
  return (
    Math.max(Math.min(a1, a2), Math.min(b1, b2)) <
    Math.min(Math.max(a1, a2), Math.max(b1, b2)) + pad
  )
}

// Whether a vertical line (v1 to v2) and a horizontal one (h1 to h2) cross.
function cross(v1: XYPosition, v2: XYPosition, h1: XYPosition, h2: XYPosition) {
  return (
    v1.x > Math.min(h1.x, h2.x) &&
    v1.x < Math.max(h1.x, h2.x) &&
    h1.y > Math.min(v1.y, v2.y) &&
    h1.y < Math.max(v1.y, v2.y)
  )
}

type Cost = { total: number; isClean: boolean }

// Nothing when the cost is sure to reach `limit`: most paths are given up early,
// which keeps dragging a block smooth.
function costOf(
  net: string,
  points: XYPosition[],
  placed: Segment[],
  boxes: Box[],
  limit = Infinity
): Cost | undefined {
  let overlaps = 0
  let blocked = 0
  let crossings = 0
  let untidy = 0
  let length = 0
  for (let index = 1; index < points.length; index++) {
    length +=
      Math.abs(points[index].x - points[index - 1].x) +
      Math.abs(points[index].y - points[index - 1].y)
  }
  const total = () =>
    overlaps * 1000 + blocked * 200 + untidy * 10 + crossings * 3 + length / 50

  for (let index = 1; index < points.length; index++) {
    if (total() >= limit) return
    const from = points[index - 1]
    const to = points[index]
    const vertical = from.x === to.x
    for (const other of placed) {
      const { from: a, to: b } = other
      if (vertical === (a.x === b.x)) {
        const gap = vertical ? Math.abs(from.x - a.x) : Math.abs(from.y - a.y)
        const isSame = other.net === net
        if (gap >= MIN_GAP || (isSame && !gap)) continue
        const meets = vertical
          ? rangesMeet(from.y, to.y, a.y, b.y, MIN_GAP)
          : rangesMeet(from.x, to.x, a.x, b.x, MIN_GAP)
        if (meets && isSame) untidy++
        else if (meets) overlaps++
      } else if (other.net === net) {
        continue
      } else if (vertical ? cross(from, to, a, b) : cross(a, b, from, to)) {
        crossings++
      }
    }
    for (const box of boxes) {
      if (
        Math.max(from.x, to.x) > box.left - BLOCK_GAP &&
        Math.min(from.x, to.x) < box.right + BLOCK_GAP &&
        Math.max(from.y, to.y) > box.top - BLOCK_GAP &&
        Math.min(from.y, to.y) < box.bottom + BLOCK_GAP
      ) {
        blocked++
      }
    }
  }
  if (total() >= limit) return
  return {
    total: total(),
    isClean: !overlaps && !blocked,
  }
}

// Branches of one signal prefer the line that is already there.
function lanesOf(net: string, placed: Segment[]) {
  return placed
    .filter((item) => item.net === net && item.from.x === item.to.x)
    .map((item) => item.from.x)
}

// From left to right with one vertical part: the usual case.
function directRoute(
  wire: Wire,
  start: number,
  placed: Segment[],
  boxes: Box[]
) {
  const { net, from, to } = wire
  const min = from.x + STUB
  const max = to.x - STUB
  if (max < min) return
  let best: { points: XYPosition[]; cost: Cost } | undefined

  for (const step of [LANE, LANE * 0.75]) {
    const first = Math.min(Math.max(start, min), max)
    const lanes = lanesOf(net, placed)
    for (let index = 0; index < MAX_LANES; index++) {
      const away = Math.ceil(index / 2) * step
      lanes.push(index % 2 ? first + away : first - away)
    }
    for (const x of lanes) {
      if (x < min || x > max) continue
      const points = [from, { x, y: from.y }, { x, y: to.y }, to]
      const extra = Math.abs(x - first) / 20
      const limit = best && best.cost.total - extra
      const cost = costOf(net, points, placed, boxes, limit)
      if (!cost) continue
      cost.total += extra
      best = { points, cost }
    }
    if (best?.cost.isClean) break
  }
  return best
}

// Around blocks, backwards, or where two signals swap places: first to a free
// height, then along it, then to the pin.
function detour(wire: Wire, placed: Segment[], boxes: Box[]) {
  const { net, from, to } = wire
  const middle = (from.y + to.y) / 2
  const channels = [middle, middle - 12, middle + 12]
  const left = Math.min(from.x, to.x) - 100
  const right = Math.max(from.x, to.x) + 100
  for (const box of boxes) {
    if (box.right < left || box.left > right) continue
    for (let lane = 0; lane < 6; lane++) {
      channels.push(box.top - STUB - lane * LANE)
      channels.push(box.bottom + STUB + lane * LANE)
    }
  }
  const distance = (y: number) => Math.abs(y - from.y) + Math.abs(y - to.y)
  channels.sort((a, b) => distance(a) - distance(b))

  const shared = lanesOf(net, placed)
  // The cheapest lane next to one of the two pins.
  function laneAt(pin: XYPosition, direction: 1 | -1, y: number) {
    let best = { x: pin.x, total: Infinity }
    const lanes = shared.filter(
      (x) =>
        (x - pin.x) * direction >= STUB && (x - pin.x) * direction < 16 * LANE
    )
    for (let index = 0; index < 16; index++) {
      lanes.push(pin.x + direction * (STUB + index * LANE))
    }
    for (const x of lanes) {
      const points = [pin, { x, y: pin.y }, { x, y }]
      const cost = costOf(net, points, placed, boxes, best.total)
      if (cost) best = { x, total: cost.total }
    }
    return best.x
  }

  let best: { points: XYPosition[]; cost: Cost } | undefined
  for (const y of channels.slice(0, MAX_CHANNELS)) {
    // The channels are sorted, so the rest can only be longer.
    if (best && distance(y) / 50 >= best.cost.total) break
    const x1 = laneAt(from, 1, y)
    const x2 = laneAt(to, -1, y)
    const points = [
      from,
      { x: x1, y: from.y },
      { x: x1, y },
      { x: x2, y },
      { x: x2, y: to.y },
      to,
    ]
    const cost = costOf(net, points, placed, boxes, best?.cost.total)
    if (cost) best = { points, cost }
  }
  return best
}

// The corner points per edge id. Edges without a path, because their blocks
// aren't measured yet, are left out.
export function routeWires(nodes: FlowNode[], edges: Edge[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const wires: Wire[] = []
  for (const edge of edges) {
    const from = pinPosition(byId.get(edge.source), edge.sourceHandle, "right")
    const to = pinPosition(byId.get(edge.target), edge.targetHandle, "left")
    if (!from || !to) continue
    wires.push({
      id: edge.id,
      net: `${edge.source} ${edge.sourceHandle}`,
      bundle: `${edge.source} ${edge.target}`,
      from,
      to,
    })
  }

  // Lines going down start from the lowest one and lines going up from the
  // highest, so that the lines between two blocks nest instead of cross.
  const rank = ({ from, to }: Wire) =>
    to.x - from.x < 2 * STUB ? 3 : from.y === to.y ? 0 : to.y > from.y ? 1 : 2
  wires.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (rank(a) === 1 ? b.from.y - a.from.y : a.from.y - b.from.y)
  )

  const blocks = nodes.map(boxOf).filter((box) => box !== undefined)
  // The parts at the pins can't move, so the others have to avoid them.
  const placed = wires.flatMap(({ net, from, to }) => [
    { net, from, to: { x: from.x + STUB, y: from.y } },
    { net, from: { x: to.x - STUB, y: to.y }, to },
  ])
  const bundles = new Map<string, { size: number; used: number }>()
  for (const { bundle } of wires) {
    const item = bundles.get(bundle) ?? { size: 0, used: 0 }
    bundles.set(bundle, { ...item, size: item.size + 1 })
  }

  const routes = new Map<string, XYPosition[]>()
  for (const wire of wires) {
    const { id, net, bundle, from, to } = wire
    const lines = bundles.get(bundle)!
    const middle = (from.x + to.x) / 2
    const start = middle + (lines.used++ - (lines.size - 1) / 2) * LANE

    const direct = directRoute(wire, start, placed, blocks)
    let points = direct?.points
    if (!direct?.cost.isClean) {
      const around = detour(wire, placed, blocks)
      if (around && (!direct || around.cost.total < direct.cost.total)) {
        points = around.points
      }
    }
    if (!points) continue
    placed.push(...segmentsOf(net, points))
    routes.set(id, points)
  }
  return routes
}

// An SVG path through the points, with rounded corners.
export function pathThrough(points: XYPosition[], radius = 5) {
  const corners = points.filter(
    (point, index) =>
      index === 0 ||
      point.x !== points[index - 1].x ||
      point.y !== points[index - 1].y
  )
  let path = `M ${corners[0].x} ${corners[0].y}`
  for (let index = 1; index < corners.length - 1; index++) {
    const corner = corners[index]
    // The point just before or after the corner, towards a neighbor.
    const near = (other: XYPosition) => {
      const size = Math.hypot(other.x - corner.x, other.y - corner.y)
      const part = Math.min(radius, size / 2) / size
      const x = corner.x + (other.x - corner.x) * part
      const y = corner.y + (other.y - corner.y) * part
      return `${x} ${y}`
    }
    path += ` L ${near(corners[index - 1])} Q ${corner.x} ${corner.y} ${near(corners[index + 1])}`
  }
  const last = corners[corners.length - 1]
  return `${path} L ${last.x} ${last.y}`
}
