import type { Node, XYPosition } from "@xyflow/react"

// Keeps the blocks on a canvas apart, with enough room for lines in between.

// As high as a pin, so that those of two blocks are level or a whole pin apart:
// never a line with a tiny step in it.
export const GRID: [x: number, y: number] = [8, 24]
// Room for the straight parts of the lines at the pins of both blocks.
const GAP = { x: 64, y: 24 }

type Axis = "x" | "y"
type Rect = { left: number; right: number; top: number; bottom: number }

export const toGrid = ({ x, y }: XYPosition): XYPosition => ({
  x: Math.round(x / GRID[0]) * GRID[0],
  y: Math.round(y / GRID[1]) * GRID[1],
})

// The moves that would put a block on top of, or too close to, another one.
function forbiddenMoves(node: Node, other: Node): Rect | undefined {
  const size = node.measured
  const otherSize = other.measured
  if (!size?.width || !size.height || !otherSize?.width || !otherSize.height) {
    return
  }
  const low = (axis: Axis, length: number) =>
    other.position[axis] - GAP[axis] - length - node.position[axis]
  const high = (axis: Axis, length: number) =>
    other.position[axis] + length + GAP[axis] - node.position[axis]
  return {
    left: low("x", size.width),
    right: high("x", otherSize.width),
    top: low("y", size.height),
    bottom: high("y", otherSize.height),
  }
}

// Moves the blocks together, as little as possible, until they are free.
function moveFree(moving: Node[], others: Node[]): XYPosition {
  const rects = moving.flatMap((node) =>
    others.flatMap((other) => forbiddenMoves(node, other) ?? [])
  )
  const isFree = (x: number, y: number) =>
    !rects.some(
      ({ left, right, top, bottom }) =>
        x > left && x < right && y > top && y < bottom
    )
  if (isFree(0, 0)) return { x: 0, y: 0 }

  // The nearest free place is always at the side of a rectangle, or where the
  // sides of two meet. Whole steps of the grid keep a block on it.
  const byDistance = (a: number, b: number) => Math.abs(a) - Math.abs(b)
  const sides = (low: number, high: number, step: number) => [
    Math.floor(low / step) * step,
    Math.ceil(high / step) * step,
  ]
  const xs = [
    0,
    ...rects.flatMap(({ left, right }) => sides(left, right, GRID[0])),
  ]
  const ys = [
    0,
    ...rects.flatMap(({ top, bottom }) => sides(top, bottom, GRID[1])),
  ]
  xs.sort(byDistance)
  ys.sort(byDistance)
  let best = { x: 0, y: 0, distance: Infinity }
  for (const x of xs) {
    if (Math.abs(x) >= best.distance) break
    for (const y of ys) {
      const distance = Math.hypot(x, y)
      if (distance >= best.distance) break
      if (isFree(x, y)) best = { x, y, distance }
    }
  }
  return { x: best.x, y: best.y }
}

const movedBy = (node: Node, { x, y }: XYPosition) => ({
  x: node.position.x + x,
  y: node.position.y + y,
})

// The nodes after a change, where the ones that were moved, added or got another
// size are put in the nearest free place.
export function keepApart<T extends Node>(before: T[], nodes: T[]): T[] {
  const old = new Map(before.map((node) => [node.id, node]))
  const moved: T[] = []
  const resized: T[] = []
  const placed: T[] = []
  for (const node of nodes) {
    const last = old.get(node.id)
    if (
      last?.measured?.width !== node.measured?.width ||
      last?.measured?.height !== node.measured?.height
    ) {
      resized.push(node)
    } else if (
      last?.position.x !== node.position.x ||
      last.position.y !== node.position.y
    ) {
      moved.push(node)
    } else {
      placed.push(node)
    }
  }
  if (!moved.length && !resized.length) return nodes

  const positions = new Map<string, XYPosition>()
  const place = (group: T[]) => {
    const offset = moveFree(group, placed)
    for (const node of group) {
      const position = movedBy(node, offset)
      positions.set(node.id, position)
      placed.push({ ...node, position })
    }
  }
  if (moved.length) place(moved)
  for (const node of resized) place([node])

  return nodes.map((node) => {
    const position = positions.get(node.id)
    return !position ||
      (position.x === node.position.x && position.y === node.position.y)
      ? node
      : { ...node, position }
  })
}
