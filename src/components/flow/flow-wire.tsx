import * as React from "react"
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type XYPosition,
} from "@xyflow/react"
import { cn } from "cn"
import { RotateCcwIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { WireEditContext } from "@/lib/flow/flow-wire-edit"
import {
  grabPart,
  pathThrough,
  pointsOf,
  type Route,
} from "@/lib/flow/flow-wires"

// The route is from flow-wires.ts, or moved by hand. The label is in the middle of
// its longest part.
export type WireEdge = Edge<
  {
    route?: Route
    isCustom?: boolean
    isInspected?: boolean
    label?: string
  },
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

// What can be grabbed: an invisible wide line over each part, with a dot in the
// middle that shows up when the line is pointed at or selected.
function Parts({
  id,
  points,
  route,
  selected,
}: {
  id: string
  points: XYPosition[]
  route: Route
  selected?: boolean
}) {
  const edit = React.useContext(WireEditContext)
  const { screenToFlowPosition } = useReactFlow()
  if (!edit) return null
  const { nodes, edges, onRoute } = edit

  function handlePointerDown(event: React.PointerEvent, part: number) {
    if (event.button !== 0) return
    const move = grabPart(nodes, edges, id, route, part)
    if (!move) return
    const start = { x: event.clientX, y: event.clientY }
    const isVertical = part % 2 === 1
    let isDragging = false
    const controller = new AbortController()
    const { signal } = controller
    const place = ({ clientX, clientY }: PointerEvent, isDone = false) => {
      const { x, y } = screenToFlowPosition(
        { x: clientX, y: clientY },
        { snapToGrid: false }
      )
      const next = move(isVertical ? x : y, isDone)
      if (next) onRoute(id, next)
    }
    // On the window, because the parts change while one of them is dragged.
    window.addEventListener(
      "pointermove",
      (next) => {
        // A click selects the line, it doesn't move it.
        isDragging ||=
          Math.hypot(next.clientX - start.x, next.clientY - start.y) > 3
        if (isDragging) place(next)
      },
      { signal }
    )
    window.addEventListener(
      "pointerup",
      (next) => {
        controller.abort()
        if (isDragging) place(next, true)
      },
      { signal }
    )
    window.addEventListener("pointercancel", () => controller.abort(), {
      signal,
    })
  }

  return points.slice(1).map((to, part) => {
    const from = points[part]
    const size = Math.abs(to.x - from.x) + Math.abs(to.y - from.y)
    if (size < 1) return null
    const isVertical = part % 2 === 1
    return (
      <g
        key={part}
        className={cn(
          "group/part nopan",
          isVertical ? "cursor-ew-resize" : "cursor-ns-resize"
        )}
        onPointerDown={(event) => handlePointerDown(event, part)}
      >
        <line
          x1={from.x}
          y1={from.y}
          x2={to.x}
          y2={to.y}
          stroke="transparent"
          strokeWidth={10}
          data-part={part}
        />
        {size >= 24 && (
          <circle
            cx={(from.x + to.x) / 2}
            cy={(from.y + to.y) / 2}
            r={3.5}
            className={cn(
              "fill-background stroke-foreground opacity-0 group-hover/part:opacity-100",
              selected && "opacity-100"
            )}
          />
        )}
      </g>
    )
  })
}

export function Wire(props: EdgeProps<WireEdge>) {
  const { id, data, selected, style, markerEnd } = props
  const edit = React.useContext(WireEditContext)
  let path: string
  let label: { x: number; y: number }
  let points: XYPosition[] | undefined
  if (data?.route) {
    // Starts and ends exactly at the measured pins.
    points = pointsOf(
      { x: props.sourceX, y: props.sourceY },
      { x: props.targetX, y: props.targetY },
      data.route
    )
    path = pathThrough(points)
    label = middleOf(points)
  } else {
    const [smooth, x, y] = getSmoothStepPath(props)
    path = smooth
    label = { x, y }
  }
  // Narrow enough to click the line you mean when they are close together.
  return (
    <>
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
      {data?.route && points && (
        <Parts id={id} points={points} route={data.route} selected={selected} />
      )}
      {edit && selected && data?.isCustom && (
        <EdgeLabelRenderer>
          <Button
            variant="outline"
            size="icon-xs"
            title="Automatic path"
            className="nodrag nopan pointer-events-auto absolute bg-background dark:bg-background"
            style={{
              transform: `translate(-50%, -50%) translate(${label.x + 20}px, ${label.y - 20}px)`,
            }}
            onClick={() => edit.onRoute(id)}
          >
            <RotateCcwIcon />
            <span className="sr-only">Automatic path</span>
          </Button>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
