import type { XYPosition } from "@xyflow/react"

import type { FlowEdge, FlowNode } from "@/lib/flow/flow-design"
import {
  COST,
  LANE,
  MIN_GAP,
  STUB,
  findWay,
  isBlocked,
  rangesMeet,
  type Box,
  type Segment,
} from "@/lib/flow/flow-maze"

// Finds a path for every connection on the canvas. Lines of different signals
// never run on top of each other, they only cross. Connections that start at the
// same pin are the same signal, so those may share a line.

// The layout of the blocks in flow-nodes.tsx.
const FIRST_PIN = 73.5 // from the top of a block to the middle of its first pin
const PIN_HEIGHT = 24
const PORT_MIDDLE = 16
const PIN_RADIUS = 5

const MAX_LANES = 40
const MAGNET = 6 // a part that is dragged this close to another one joins it
const MAX_SEARCH = 400 // how far from the pointer a dragged part can end up

// A route is where the parts of a line are between its two pins, in turn the x of
// a vertical part and the y of a horizontal one. It starts and ends with an x. The
// first and last part are always horizontal, at the height of the pins, so a route
// stays valid when the blocks move.
export type Route = number[]

type Wire = {
  id: string
  net: string
  bundle: string
  from: XYPosition
  to: XYPosition
  route?: Route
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

// Where the line of a pin starts or ends, next to a measured block.
export function pinPosition(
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

const isRoute = (route: unknown): route is Route =>
  Array.isArray(route) && route.length % 2 === 1 && route.every(Number.isFinite)

export function pointsOf(from: XYPosition, to: XYPosition, route: Route) {
  const points = [from]
  let { y } = from
  for (let index = 0; index < route.length; index += 2) {
    const x = route[index]
    const next = route[index + 1] ?? to.y
    points.push({ x, y }, { x, y: next })
    y = next
  }
  points.push(to)
  return points
}

// The other way around, for corner points that take turns.
function routeOf([, ...corners]: XYPosition[]): Route {
  corners.pop()
  if (!corners.length) return []
  return corners.slice(0, -1).map(({ x, y }, index) => (index % 2 ? y : x))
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

const BLOCKED = 1e6
type Cost = { total: number; isBlocked: boolean; isClean: boolean }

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
    overlaps * COST.overlap +
    blocked * BLOCKED +
    untidy * COST.untidy +
    crossings * COST.crossing +
    length * COST.length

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
        if (gap >= MIN_GAP || (isSame && gap <= 0.1)) continue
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
      if (isBlocked(box, from, to)) blocked++
    }
  }
  if (total() >= limit) return
  return {
    total: total(),
    isBlocked: blocked > 0,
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

// The lines between measured blocks.
function wiresOf(nodes: FlowNode[], edges: FlowEdge[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return edges.flatMap((edge): Wire[] => {
    const from = pinPosition(byId.get(edge.source), edge.sourceHandle, "right")
    const to = pinPosition(byId.get(edge.target), edge.targetHandle, "left")
    if (!from || !to) return []
    return [
      {
        id: edge.id,
        net: `${edge.source} ${edge.sourceHandle}`,
        bundle: `${edge.source} ${edge.target}`,
        from,
        to,
        route: isRoute(edge.data?.route) ? edge.data.route : undefined,
      },
    ]
  })
}

const boxesOf = (nodes: FlowNode[]) =>
  nodes.flatMap((node) => boxOf(node) ?? [])

// The parts at the pins can't move, so the others have to avoid them.
const stubsOf = (wires: Wire[]): Segment[] =>
  wires.flatMap(({ net, from, to }) => [
    { net, from, to: { x: from.x + STUB, y: from.y } },
    { net, from: { x: to.x - STUB, y: to.y }, to },
  ])

// The route per edge id. Edges without one, because their blocks aren't measured
// yet, are left out.
export function routeWires(nodes: FlowNode[], edges: FlowEdge[]) {
  const wires = wiresOf(nodes, edges)
  // Lines going down start from the lowest one and lines going up from the
  // highest, so that the lines between two blocks nest instead of cross.
  const rank = ({ from, to }: Wire) =>
    to.x - from.x < 2 * STUB ? 3 : from.y === to.y ? 0 : to.y > from.y ? 1 : 2
  wires.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (rank(a) === 1 ? b.from.y - a.from.y : a.from.y - b.from.y)
  )

  const boxes = boxesOf(nodes)
  const placed = stubsOf(wires)
  const bundles = new Map<string, { size: number; used: number }>()
  for (const { bundle } of wires) {
    const item = bundles.get(bundle) ?? { size: 0, used: 0 }
    bundles.set(bundle, { ...item, size: item.size + 1 })
  }

  const routes = new Map<string, Route>()
  // The ones that were moved by hand come first, the others make way for them.
  // While there is a block on it, such a line is routed like the others.
  for (const { id, net, from, to, route } of wires) {
    if (!route) continue
    const points = pointsOf(from, to, route)
    if (costOf(net, points, [], boxes)?.isBlocked) continue
    placed.push(...segmentsOf(net, points))
    routes.set(id, route)
  }
  for (const wire of wires) {
    const { id, net, bundle, from, to } = wire
    if (routes.has(id)) continue
    const lines = bundles.get(bundle)!
    const middle = (from.x + to.x) / 2
    const start = middle + (lines.used++ - (lines.size - 1) / 2) * LANE

    const direct = directRoute(wire, start, placed, boxes)
    const points = direct?.cost.isClean
      ? direct.points
      : (findWay(net, from, to, placed, boxes) ?? direct?.points)
    if (!points) continue
    const route = routeOf(points)
    // Straight from pin to pin.
    if (!route.length) route.push(middle)
    placed.push(...segmentsOf(net, pointsOf(from, to, route)))
    routes.set(id, route)
  }
  return routes
}

// Removes the parts that have no length.
function tidy(from: XYPosition, to: XYPosition, route: Route) {
  const result = [...route]
  for (let index = 0; index < result.length; index++) {
    if (result.length < 3) break
    const next = index + 2 < result.length ? result[index + 2] : undefined
    if (index === 1 && result[1] === from.y) result.splice(0, 2)
    else if (index === result.length - 2 && result[index] === to.y) {
      result.splice(index, 2)
    } else if (result[index] === next) result.splice(index + 1, 2)
    else continue
    index = -1
  }
  return result
}

// Starts moving one part of a line: 0 is the one at the first pin. The returned
// function gives the route for a new place of that part, or for the nearest place
// where the line isn't behind a block or on top of another signal.
export function grabPart(
  nodes: FlowNode[],
  edges: FlowEdge[],
  id: string,
  shown: Route,
  part: number
) {
  const wires = wiresOf(nodes, edges)
  const wire = wires.find((item) => item.id === id)
  if (!wire) return
  const { net, from, to } = wire
  const boxes = boxesOf(nodes)
  const placed = stubsOf(wires)
  for (const other of wires) {
    if (other === wire || !other.route) continue
    const points = pointsOf(other.from, other.to, other.route)
    placed.push(...segmentsOf(other.net, points))
  }

  // The parts at the pins stay where they are, so those get a new part next to
  // them: with a few places for the part in between.
  const isFirst = part === 0
  const isLast = part === shown.length + 1
  const isStraight = shown.length === 1 && from.y === to.y
  const index = isFirst ? 1 : isLast ? shown.length : part - 1
  const bases: Route[] = []
  if (!isFirst && !isLast) bases.push(shown)
  for (let lane = 0; lane < 6 && (isFirst || isLast); lane++) {
    const start = from.x + STUB + lane * LANE
    const end = to.x - STUB - lane * LANE
    if (isStraight) bases.push([start, from.y, end])
    else if (isFirst) bases.push([start, from.y, ...shown])
    else bases.push([...shown, to.y, end])
  }
  const at = isStraight ? 1 : index
  const level = [
    ...(at % 2 ? [from.y, to.y] : []),
    ...bases.flatMap((base) => [base[at - 2], base[at + 2]]),
  ].filter((value) => value !== undefined)

  let last: Route | undefined
  return (value: number, isDone = false) => {
    const magnet = level.find((item) => Math.abs(item - value) <= MAGNET)
    const start = magnet ?? Math.round(value)
    let found: Route | undefined
    for (const mustBeClean of [true, false]) {
      for (let step = 0; step <= 2 * MAX_SEARCH && !found; step++) {
        for (const base of bases) {
          const route = [...base]
          route[at] = start + Math.ceil(step / 2) * (step % 2 ? 1 : -1)
          const cost = costOf(net, pointsOf(from, to, route), placed, boxes)
          if (cost?.isBlocked || (mustBeClean && !cost?.isClean)) continue
          found = route
          break
        }
      }
    }
    last = found ?? last
    return last && isDone ? tidy(from, to, last) : last
  }
}

// Lines that were moved by hand go along when both of their blocks move.
export function moveRoutes<
  T extends Pick<FlowEdge, "source" | "target" | "data">,
>(before: FlowNode[], nodes: FlowNode[], edges: T[]): T[] {
  if (!edges.some(({ data }) => data?.route)) return edges
  const old = new Map(before.map(({ id, position }) => [id, position]))
  const moves = new Map<string, XYPosition>()
  for (const { id, position } of nodes) {
    const last = old.get(id)
    if (!last || (last.x === position.x && last.y === position.y)) continue
    moves.set(id, { x: position.x - last.x, y: position.y - last.y })
  }
  if (moves.size < 2) return edges
  return edges.map((edge) => {
    const route = edge.data?.route
    const move = moves.get(edge.source)
    const other = moves.get(edge.target)
    if (!isRoute(route) || move?.x !== other?.x || move?.y !== other?.y) {
      return edge
    }
    if (!move) return edge
    return {
      ...edge,
      data: {
        ...edge.data,
        route: route.map(
          (value, index) => value + (index % 2 ? move.y : move.x)
        ),
      },
    }
  })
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
