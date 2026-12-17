import {
  BaseEdge,
  getSmoothStepPath,
  type Edge,
  type EdgeProps,
  type XYPosition,
} from "@xyflow/react"

import { pathThrough } from "@/lib/flow/flow-wires"

// `points` is the path from flow-wires.ts, the label is in the middle of its longest
// part.
export type WireEdge = Edge<
  { points?: XYPosition[]; isInspected?: boolean; label?: string },
  "wire"
>

// Measured pins are never exactly at the same height.
const isNear = (a: number, b: number) => Math.abs(a - b) < 1

function middleOf(points: XYPosition[]) {
  let longest = { size: -1, x: 0, y: 0 }
  let start = points[0]
  for (let index = 1; index < points.length; index++) {
    const end = points[index]
    const next = points.at(index + 1)
    // A straight line can have points in the middle of it.
    if (
      next &&
      ((isNear(start.x, end.x) && isNear(end.x, next.x)) ||
        (isNear(start.y, end.y) && isNear(end.y, next.y)))
    ) {
      continue
    }
    const size = Math.abs(start.x - end.x) + Math.abs(start.y - end.y)
    if (size > longest.size) {
      longest = { size, x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
    }
    start = end
  }
  return longest
}

export function Wire(props: EdgeProps<WireEdge>) {
  const { id, data, sourceX, sourceY, targetX, targetY, style, markerEnd } =
    props
  let path: string
  let label: { x: number; y: number }
  if (data?.points) {
    // Starts and ends exactly at the measured pins.
    const points = data.points.map((point) => ({ ...point }))
    const last = points.length - 1
    points[0] = { x: sourceX, y: sourceY }
    points[1].y = sourceY
    points[last] = { x: targetX, y: targetY }
    points[last - 1].y = targetY
    path = pathThrough(points)
    label = middleOf(points)
  } else {
    const [smooth, x, y] = getSmoothStepPath(props)
    path = smooth
    label = { x, y }
  }
  // Narrow enough to click the line you mean when they are close together.
  return (
    <BaseEdge
      id={id}
      path={path}
      style={style}
      markerEnd={markerEnd}
      className={data?.isInspected ? "stroke-sky-500! stroke-2!" : undefined}
      interactionWidth={10}
      label={data?.label}
      labelX={label.x}
      labelY={label.y}
      labelStyle={{ fill: "var(--foreground)", fontSize: 12 }}
      labelBgStyle={{ fill: "var(--background)" }}
      labelBgPadding={[4, 2]}
    />
  )
}
