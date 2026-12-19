import * as React from "react"
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeTypes,
  type Node,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react"
import { cn } from "cn"
import { PlusIcon } from "lucide-react"

import { NameForm } from "@/components/common/name-form"
import { Wire, type WireEdge } from "@/components/flow/flow-wire"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { Diagram, DiagramBlock } from "@/lib/docs/doc"
import type { PortNode } from "@/lib/flow/flow-design"
import { GRID, keepApart } from "@/lib/flow/flow-layout"
import { routeWires } from "@/lib/flow/flow-wires"

type BlockNode = Node<{ name: string; isEditable: boolean }, "block">

// The middle of a port in flow-wires.ts.
const PIN = { top: 16 }
const GAP = 110 // room for what is on a line

function Block({ data, selected }: NodeProps<BlockNode>) {
  return (
    <div
      className={cn(
        "flex h-8 max-w-64 min-w-28 items-center justify-center rounded-lg border bg-card px-3 text-card-foreground shadow-xs",
        selected && "border-foreground ring-2 ring-foreground/20"
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={PIN}
        isConnectable={data.isEditable}
        className={cn("size-2.5!", !data.isEditable && "opacity-0")}
      />
      <Handle
        type="source"
        position={Position.Right}
        style={PIN}
        isConnectable={data.isEditable}
        className={cn("size-2.5!", !data.isEditable && "opacity-0")}
      />
      <span title={data.name} className="truncate text-sm">
        {data.name}
      </span>
    </div>
  )
}

const nodeTypes: NodeTypes = { block: Block }
const edgeTypes: EdgeTypes = { wire: Wire }

// For the routes: a block has one pin on each side, like a port.
const asPort = ({ id, position, measured }: BlockNode): PortNode => ({
  id,
  type: "port",
  position,
  measured,
  data: { name: "", direction: "inout", width: 1 },
})

// The blocks of a module and what goes between them. Can only be looked at without
// `onChange`.
export function DocDiagram(props: {
  diagram: Diagram
  onChange?: (diagram: Diagram) => void
}) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}

const selectedIn = (items: { id: string; selected?: boolean }[]) =>
  items.flatMap(({ id, selected }) => (selected ? [id] : []))

type Open = { kind: "new" } | { kind: "block" | "line"; id: string }

function Canvas({
  diagram,
  onChange,
}: {
  diagram: Diagram
  onChange?: (diagram: Diagram) => void
}) {
  const [measured, setMeasured] = React.useState<
    Record<string, BlockNode["measured"]>
  >({})
  const [selectedBlocks, setSelectedBlocks] = React.useState<string[]>([])
  const [selectedLines, setSelectedLines] = React.useState<string[]>([])
  const [open, setOpen] = React.useState<Open>()
  const { fitView } = useReactFlow()
  const isEditable = !!onChange
  const { blocks, lines } = diagram

  const nodes = blocks.map(({ id, name, position }): BlockNode => ({
    id,
    type: "block",
    position,
    measured: measured[id],
    selected: selectedBlocks.includes(id),
    data: { name, isEditable },
  }))
  const routes = routeWires(
    nodes.map(asPort),
    lines.map(({ id, source, target }) => ({ id, source, target }))
  )
  const edges = lines.map(({ id, source, target, label }): WireEdge => ({
    id,
    source,
    target,
    type: "wire",
    selected: selectedLines.includes(id),
    markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
    data: { route: routes.get(id), label },
  }))

  function addBlock(name: string) {
    let number = blocks.length + 1
    while (blocks.some(({ id }) => id === `n${number}`)) number++
    const last = blocks.at(-1)
    const block: DiagramBlock = {
      id: `n${number}`,
      name,
      position: last
        ? {
            x: last.position.x + (measured[last.id]?.width ?? 112) + GAP,
            y: last.position.y,
          }
        : { x: 0, y: 0 },
    }
    onChange?.({ ...diagram, blocks: [...blocks, block] })
    // Once its size is known.
    setTimeout(() => fitView({ maxZoom: 1, duration: 200 }), 100)
  }

  const openName =
    open?.kind === "block"
      ? blocks.find(({ id }) => id === open.id)?.name
      : open?.kind === "line"
        ? lines.find(({ id }) => id === open.id)?.label
        : undefined

  function handleName(name: string) {
    if (open?.kind === "new") addBlock(name)
    if (open?.kind === "block") {
      onChange?.({
        ...diagram,
        blocks: blocks.map((block) =>
          block.id === open.id ? { ...block, name } : block
        ),
      })
    }
    if (open?.kind === "line") {
      onChange?.({
        ...diagram,
        lines: lines.map((line) =>
          line.id === open.id ? { ...line, label: name } : line
        ),
      })
    }
    setOpen(undefined)
  }

  return (
    <div className="relative h-80 overflow-hidden rounded-lg border">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable={isEditable}
        nodesConnectable={isEditable}
        elementsSelectable={isEditable}
        onNodesChange={(changes) => {
          const changed = changes.applyTo(nodes)
          const next = onChange ? keepApart(nodes, changed) : changed
          setMeasured(
            Object.fromEntries(next.map(({ id, measured }) => [id, measured]))
          )
          setSelectedBlocks(selectedIn(next))
          const places = new Map(next.map((node) => [node.id, node.position]))
          const isSame = blocks.every(({ id, position: { x, y } }) => {
            const place = places.get(id)
            return place?.x === x && place.y === y
          })
          if (!onChange || isSame) return
          onChange({
            blocks: blocks.flatMap((block) => {
              const position = places.get(block.id)
              return position ? [{ ...block, position }] : []
            }),
            lines: lines.filter(
              ({ source, target }) => places.has(source) && places.has(target)
            ),
          })
        }}
        onEdgesChange={(changes) => {
          const next = changes.applyTo(edges)
          setSelectedLines(selectedIn(next))
          const left = new Set(next.map(({ id }) => id))
          if (left.size === lines.length) return
          onChange?.({
            // Together with a block its lines are already gone.
            ...diagram,
            lines: lines.filter(({ id }) => left.has(id)),
          })
        }}
        onConnect={({ source, target }) =>
          onChange?.({
            ...diagram,
            lines: [...lines, { id: `${source}-${target}`, source, target }],
          })
        }
        isValidConnection={({ source, target }) =>
          source !== target &&
          !lines.some(
            (line) => line.source === source && line.target === target
          )
        }
        onNodeDoubleClick={(event, { id }) => {
          const target = event.target as Element
          if (isEditable && !target.closest(".react-flow__handle")) {
            setOpen({ kind: "block", id })
          }
        }}
        onEdgeDoubleClick={(_, { id }) =>
          isEditable && setOpen({ kind: "line", id })
        }
        zoomOnDoubleClick={false}
        // The page itself still scrolls with the mouse on the diagram.
        zoomOnScroll={false}
        preventScrolling={false}
        deleteKeyCode={isEditable ? ["Backspace", "Delete"] : null}
        zIndexMode="manual"
        snapToGrid
        snapGrid={GRID}
        fitView
        fitViewOptions={{ maxZoom: 1 }}
        minZoom={0.1}
      >
        <Background />
        <Controls showInteractive={false} className="m-3" />
        {isEditable && (
          <>
            <Panel
              position="top-left"
              className="pointer-events-none m-3 text-xs text-muted-foreground"
            >
              {blocks.length
                ? "Double click a block or a line to name it, Delete removes it."
                : "Add the blocks inside the module, then connect them."}
            </Panel>
            <Panel position="bottom-right" className="nokey m-4">
              <Button
                type="button"
                size="icon"
                title="Add Block"
                className="size-10 rounded-full shadow-lg"
                onClick={() => setOpen({ kind: "new" })}
              >
                <PlusIcon />
                <span className="sr-only">Add Block</span>
              </Button>
            </Panel>
          </>
        )}
      </ReactFlow>
      <Dialog
        open={!!open}
        onOpenChange={(isOpen) => !isOpen && setOpen(undefined)}
      >
        <DialogContent className="nokey">
          <DialogHeader>
            <DialogTitle>
              {open?.kind === "new"
                ? "Add Block"
                : open?.kind === "line"
                  ? "Name Line"
                  : "Rename Block"}
            </DialogTitle>
            <DialogDescription>
              {open?.kind === "line"
                ? "What goes from one block to the other."
                : "A part of the module, like its memory or a counter."}
            </DialogDescription>
          </DialogHeader>
          <NameForm
            key={open && "id" in open ? open.id : "new"}
            initialName={openName}
            placeholder={
              open?.kind === "line"
                ? "e.g. write address"
                : "e.g. Write pointer"
            }
            submitLabel={open?.kind === "new" ? "Add" : "Save"}
            onSubmit={handleName}
            onCancel={() => setOpen(undefined)}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
