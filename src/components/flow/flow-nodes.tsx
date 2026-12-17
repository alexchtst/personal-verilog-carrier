import * as React from "react"
import {
  Handle,
  Position,
  useUpdateNodeInternals,
  type NodeProps,
} from "@xyflow/react"
import { cn } from "cn"
import { TriangleAlertIcon } from "lucide-react"

import { BlockMenu } from "@/components/flow/flow-block-menu"
import { InspectContext, PrimaryClockContext } from "@/lib/flow/flow-inspect"
import { toggleProbe } from "@/lib/flow/flow-store"
import {
  PORT_HANDLE,
  rangeOf,
  type ModuleNode,
  type Port,
  type PortNode,
} from "@/lib/flow/flow-design"

const boxClass = "rounded-lg border bg-card text-card-foreground shadow-xs"
const selectedClass = "border-foreground ring-2 ring-foreground/20"

// The name at a pin. While inspecting it's a button that adds or removes the
// signal.
function PinName({
  node,
  pin,
  name,
  width,
}: {
  node: string
  pin: string
  name: string
  width: number
}) {
  const { inspecting, isInspected } = React.useContext(InspectContext)
  const inspected = isInspected(node, pin)
  const content = (
    <>
      <span>{name}</span>
      <span className={inspected ? undefined : "text-muted-foreground"}>
        {rangeOf(width)}
      </span>
    </>
  )
  const className = cn(
    "flex items-center gap-1",
    inspected && "font-medium text-sky-600 dark:text-sky-400"
  )
  if (!inspecting) return <span className={className}>{content}</span>
  return (
    <button
      type="button"
      title={inspected ? "Stop inspecting" : "Inspect"}
      aria-pressed={inspected}
      className={cn(
        className,
        "nodrag nokey rounded-sm outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      )}
      onClick={() => toggleProbe({ node, scope: "", name: pin })}
    >
      {content}
    </button>
  )
}

function Pin({
  node,
  port,
  side,
}: {
  node: string
  port: Port
  side: "left" | "right"
}) {
  return (
    <div
      className={cn(
        "relative flex h-6 items-center gap-1 px-3",
        side === "right" && "justify-end"
      )}
    >
      {/* Drivers are sources, everything that is driven is a target. */}
      <Handle
        id={port.name}
        type={side === "left" ? "target" : "source"}
        position={side === "left" ? Position.Left : Position.Right}
        title={`${port.direction} ${port.name}, ${port.width} bit${port.width > 1 ? "s" : ""}`}
        className="size-2.5!"
      />
      <PinName
        node={node}
        pin={port.name}
        name={port.name}
        width={port.width}
      />
    </div>
  )
}

export function ModuleBlock({ id, data, selected }: NodeProps<ModuleNode>) {
  const isPrimaryClock = React.useContext(PrimaryClockContext) === id
  return (
    <BlockFrame
      id={id}
      ports={data.ports}
      title={data.name}
      error={data.error && "Has errors, see Settings"}
      selected={selected}
      menu={<BlockMenu id={id} data={data} />}
    >
      {data.module}
      {isPrimaryClock && <span className="text-foreground"> · Primary</span>}
    </BlockFrame>
  )
}

// A block with the pins of a module, also used by the Behavior Inspector. The
// lines rely on its layout, see flow-wires.ts.
export function BlockFrame({
  id,
  ports,
  title,
  error,
  selected,
  menu,
  footer,
  children,
}: {
  id: string
  ports: Port[]
  title: string
  error?: string
  selected?: boolean
  menu: React.ReactNode
  footer?: React.ReactNode
  children: React.ReactNode // one line below the title
}) {
  const updateNodeInternals = useUpdateNodeInternals()
  const left = ports.filter(({ direction }) => direction !== "output")
  const right = ports.filter(({ direction }) => direction === "output")

  // React Flow measures where the pins are, so it has to know when they change.
  const pins = ports.map((port) => `${port.direction} ${port.name}`).join()
  React.useEffect(() => {
    updateNodeInternals(id)
  }, [id, pins, updateNodeInternals])

  return (
    <div
      className={cn(
        boxClass,
        "min-w-44",
        error && "border-destructive",
        selected && selectedClass
      )}
    >
      <div className="relative border-b py-2 pr-10 pl-3">
        <div className="flex items-center gap-1.5 text-sm font-medium">
          {error && (
            <TriangleAlertIcon
              aria-label={error}
              className="size-3.5 text-destructive"
            />
          )}
          {title}
        </div>
        <div className="text-xs text-muted-foreground">{children}</div>
        {menu}
      </div>
      <div className="flex justify-between gap-6 py-2 font-mono text-xs">
        <div>
          {left.map((port) => (
            <Pin key={port.name} node={id} port={port} side="left" />
          ))}
        </div>
        <div>
          {right.map((port) => (
            <Pin key={port.name} node={id} port={port} side="right" />
          ))}
        </div>
      </div>
      {footer && <div className="border-t p-1">{footer}</div>}
    </div>
  )
}

export function PortBlock({ id, data, selected }: NodeProps<PortNode>) {
  const updateNodeInternals = useUpdateNodeInternals()
  const isOutput = data.direction === "output"
  React.useEffect(() => {
    updateNodeInternals(id)
  }, [id, isOutput, updateNodeInternals])

  return (
    <div
      title={data.direction}
      className={cn(
        boxClass,
        "flex h-8 items-center gap-1 rounded-full bg-muted px-4 font-mono text-xs",
        selected && selectedClass
      )}
    >
      <Handle
        key={data.direction}
        id={PORT_HANDLE}
        type={isOutput ? "target" : "source"}
        position={isOutput ? Position.Left : Position.Right}
        className="size-2.5!"
      />
      <PinName
        node={id}
        pin={PORT_HANDLE}
        name={data.name}
        width={data.width}
      />
    </div>
  )
}
