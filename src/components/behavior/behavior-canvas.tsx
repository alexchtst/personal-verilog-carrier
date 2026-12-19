import * as React from "react"
import { useNavigate, useParams } from "@tanstack/react-router"
import {
  Background,
  ControlButton,
  Controls,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeTypes,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react"
import {
  EllipsisVerticalIcon,
  PencilIcon,
  PlusIcon,
  RouteIcon,
  ScanEyeIcon,
  Settings2Icon,
  Trash2Icon,
} from "lucide-react"

import { ParamInput } from "@/components/flow/flow-block-menu"
import { BlockFrame } from "@/components/flow/flow-nodes"
import { MODULE_DRAG_TYPE } from "@/components/flow/flow-sidebar"
import { Wire, type WireEdge } from "@/components/flow/flow-wire"
import { TriggerPanel } from "@/components/behavior/trigger-panel"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  addTrigger,
  changeEdges,
  changeNodes,
  clearRoutes,
  connect,
  deleteTrigger,
  errorsOf,
  nodesOf,
  setEditing,
  setParam,
  setRoute,
  showNotice,
  useBehavior,
} from "@/lib/behavior/behavior-store"
import {
  connectionProblem,
  type ModuleInfo,
  type ModuleNode,
} from "@/lib/flow/flow-design"
import { useFlow } from "@/lib/flow/flow-store"
import { GRID } from "@/lib/flow/flow-layout"
import { WireEditContext } from "@/lib/flow/flow-wire-edit"
import { routeWires } from "@/lib/flow/flow-wires"
import {
  INSTANCE,
  freeInputs,
  type Bench,
  type Trigger,
} from "@/lib/behavior/trigger"

const nodeTypes: NodeTypes = { module: BenchBlock }
const edgeTypes: EdgeTypes = { wire: Wire }

function useOpenPage() {
  const navigate = useNavigate()
  const { id = "" } = useParams({ strict: false })
  return (module: string, view?: string) =>
    navigate({
      to: "/project/$id/behavior/{-$module}/{-$view}",
      params: { id, module, view },
    })
}

// A module from the sidebar can be dropped here. There is only one under test, so
// it takes the place of the one before, which keeps its own canvas.
function DropArea({ children }: { children: React.ReactNode }) {
  const openPage = useOpenPage()
  return (
    <div
      className="relative min-h-0 min-w-0 flex-1"
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(MODULE_DRAG_TYPE)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = "copy"
      }}
      onDrop={(event) => {
        const module = event.dataTransfer.getData(MODULE_DRAG_TYPE)
        if (!module) return
        event.preventDefault()
        openPage(module)
      }}
    >
      {children}
    </div>
  )
}

export function EmptyCanvas() {
  return (
    <DropArea>
      <ReactFlow nodes={[]} edges={[]}>
        <Background />
        <Panel
          position="top-center"
          className="m-3 text-center text-sm leading-7 text-muted-foreground"
        >
          Drag the module that you want to test from the sidebar to here, or
          click it.
        </Panel>
      </ReactFlow>
    </DropArea>
  )
}

export function BehaviorCanvas({
  info,
  bench,
}: {
  info: ModuleInfo
  bench: Bench
}) {
  const { editing } = useBehavior()
  const trigger = bench.triggers.find(({ id }) => id === editing)
  return (
    <div className="relative flex min-h-0 flex-1">
      <ReactFlowProvider>
        <DropArea>
          <Canvas info={info} bench={bench} isEditing={!!trigger} />
        </DropArea>
      </ReactFlowProvider>
      {trigger && (
        <TriggerPanel
          key={trigger.id}
          trigger={trigger}
          info={info}
          bench={bench}
        />
      )}
    </div>
  )
}

function Canvas({
  info,
  bench,
  isEditing,
}: {
  info: ModuleInfo
  bench: Bench
  isEditing: boolean
}) {
  const openPage = useOpenPage()
  const { fitView } = useReactFlow()
  const { modules } = useFlow()
  const { screen, selectedEdges, notice, result } = useBehavior()
  const nodes = nodesOf({ info, bench, screen })
  const { triggers } = bench
  const design = { nodes, edges: bench.edges, probes: [], cycles: bench.cycles }
  const routes = routeWires(nodes, bench.edges)
  const edges = bench.edges.map((edge): WireEdge => ({
    ...edge,
    type: "wire",
    selected: selectedEdges.includes(edge.id),
    data: { route: routes.get(edge.id), isCustom: !!edge.data?.route },
  }))
  const free = freeInputs(info.ports, bench).map(({ name }) => name)

  // There is less room next to the helper, and a new trigger can be outside of it.
  const count = triggers.length
  React.useEffect(() => {
    const timer = setTimeout(() => fitView({ maxZoom: 1, duration: 200 }), 50)
    return () => clearTimeout(timer)
  }, [fitView, count, isEditing])

  return (
    <WireEditContext value={{ nodes, edges: bench.edges, onRoute: setRoute }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={changeNodes}
        onEdgesChange={changeEdges}
        onConnect={connect}
        isValidConnection={(connection) =>
          !connectionProblem(design, {
            ...connection,
            sourceHandle: connection.sourceHandle ?? null,
            targetHandle: connection.targetHandle ?? null,
          })
        }
        onConnectStart={() => showNotice()}
        onNodeClick={(event, { id }) => {
          showNotice()
          // Not for its pins, its buttons, and what is in its dialogs.
          const target = event.target as Element
          if (
            !event.currentTarget.contains(target) ||
            target.closest("button, .react-flow__handle")
          ) {
            return
          }
          if (id !== INSTANCE) setEditing(id)
          else if (result?.vcd) openPage(info.name, "signals")
        }}
        onEdgeClick={() => showNotice()}
        onPaneClick={() => showNotice()}
        // Says why a connection was refused.
        onConnectEnd={(_, { isValid, fromHandle, toHandle }) => {
          if (isValid || !fromHandle || !toHandle) return
          if (fromHandle.type === toHandle.type) {
            showNotice(
              fromHandle.type === "source"
                ? "Both of these drive a signal. Connect an output to an input."
                : "Neither of these drives a signal. Connect an output to an input."
            )
            return
          }
          const [source, target] =
            fromHandle.type === "source"
              ? [fromHandle, toHandle]
              : [toHandle, fromHandle]
          showNotice(
            connectionProblem(design, {
              source: source.nodeId,
              sourceHandle: source.id ?? null,
              target: target.nodeId,
              targetHandle: target.id ?? null,
            })
          )
        }}
        deleteKeyCode={["Backspace", "Delete"]}
        // Lines stay behind the blocks, also when a block is selected.
        zIndexMode="manual"
        snapToGrid
        snapGrid={GRID}
        fitView
        fitViewOptions={{ maxZoom: 1 }}
        minZoom={0.1}
      >
        <Background />
        <Controls showInteractive={false} className="m-3">
          {bench.edges.some(({ data }) => data?.route) && (
            <ControlButton
              title="Automatic paths for all lines"
              aria-label="Automatic paths for all lines"
              onClick={clearRoutes}
            >
              <RouteIcon className="fill-none!" />
            </ControlButton>
          )}
        </Controls>
        {notice && (
          <Panel
            position="bottom-center"
            role="status"
            className="m-3 max-h-40 max-w-md overflow-y-auto rounded-lg border bg-popover px-3 py-2 text-sm whitespace-pre-wrap text-popover-foreground shadow-sm"
          >
            {notice}
          </Panel>
        )}
        <Panel
          position="top-left"
          className="nokey m-3 flex max-w-sm flex-col items-start gap-2 text-xs text-muted-foreground"
        >
          <Button
            variant={count ? "outline" : "default"}
            size="sm"
            onClick={() => addTrigger(modules)}
          >
            <PlusIcon />
            New Trigger
          </Button>
          {free.length > 0 && (
            <p className="line-clamp-3 wrap-anywhere" title={free.join(", ")}>
              {count
                ? "Nothing drives "
                : "Make a trigger, a module of your own that drives "}
              <span className="font-mono">{free.join(", ")}</span>
              {!count && ". The helper opens next to the canvas."}
            </p>
          )}
        </Panel>
      </ReactFlow>
    </WireEditContext>
  )
}

function BenchBlock(props: NodeProps<ModuleNode>) {
  const { info, bench } = useBehavior()
  if (!info || !bench) return null
  if (props.id === INSTANCE) {
    return <TestedBlock {...props} info={info} bench={bench} />
  }
  const trigger = bench.triggers.find(({ id }) => id === props.id)
  return trigger ? <TriggerBlock {...props} trigger={trigger} /> : null
}

function Menu({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            className="nodrag nopan nokey absolute top-2 right-2 text-muted-foreground"
          />
        }
      >
        <EllipsisVerticalIcon />
        <span className="sr-only">Options for {name}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="nokey w-fit" align="end">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const footerClass = "nodrag nopan w-full justify-start"

// The module under test.
function TestedBlock({
  id,
  data,
  selected,
  info,
  bench,
}: NodeProps<ModuleNode> & { info: ModuleInfo; bench: Bench }) {
  const openPage = useOpenPage()
  const { modules } = useFlow()
  const { result } = useBehavior()
  const [open, setOpen] = React.useState(false)
  // Their own values, without the changes made here.
  const own = modules.find(({ name }) => name === info.name)
  const parameters = own?.parameters ?? []

  return (
    <BlockFrame
      id={id}
      ports={data.ports}
      title={info.name}
      error={data.error && "Has errors"}
      selected={selected}
      menu={
        <>
          <Menu name={info.name}>
            <DropdownMenuItem onClick={() => setOpen(true)}>
              <Settings2Icon />
              Settings
            </DropdownMenuItem>
          </Menu>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="nokey">
              <DialogHeader>
                <DialogTitle>Settings of {info.name}</DialogTitle>
                <DialogDescription className="wrap-anywhere">
                  {info.file}
                </DialogDescription>
              </DialogHeader>
              <section className="-mx-6 grid max-h-[60svh] gap-2 overflow-y-auto px-6">
                <h3 className="font-medium">Parameters</h3>
                {parameters.map(({ name, value, real }) => (
                  <ParamInput
                    key={name}
                    name={name}
                    value={bench.params[name] ?? ""}
                    standard={value}
                    real={real}
                    onApply={(next) => setParam(name, next)}
                  />
                ))}
                {!parameters.length && (
                  <p className="text-xs text-muted-foreground">None</p>
                )}
              </section>
            </DialogContent>
          </Dialog>
        </>
      }
      footer={
        <Button
          variant="ghost"
          size="xs"
          className={footerClass}
          disabled={!result?.vcd}
          onClick={() => openPage(info.name, "signals")}
        >
          <ScanEyeIcon />
          {result?.vcd ? "Look inside" : "Run to look inside"}
        </Button>
      }
    >
      {INSTANCE} · module under test
    </BlockFrame>
  )
}

function TriggerBlock({
  id,
  data,
  selected,
  trigger,
}: NodeProps<ModuleNode> & { trigger: Trigger }) {
  const { modules } = useFlow()
  const behavior = useBehavior()
  const [deleting, setDeleting] = React.useState(false)
  const [error] = Object.values(errorsOf(trigger, behavior, modules))
  const { name } = trigger

  return (
    <BlockFrame
      id={id}
      ports={data.ports}
      title={name}
      error={error}
      selected={selected || behavior.editing === id}
      menu={
        <>
          <Menu name={name}>
            <DropdownMenuItem onClick={() => setEditing(id)}>
              <PencilIcon />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setDeleting(true)}
            >
              <Trash2Icon />
              Delete
            </DropdownMenuItem>
          </Menu>
          <Dialog open={deleting} onOpenChange={setDeleting}>
            <DialogContent className="nokey">
              <DialogHeader>
                <DialogTitle>Delete {name}?</DialogTitle>
                <DialogDescription>
                  The trigger, what it does and its connections are removed.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDeleting(false)}>
                  Cancel
                </Button>
                <Button variant="destructive" onClick={() => deleteTrigger(id)}>
                  Delete
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      }
      footer={
        <Button
          variant="ghost"
          size="xs"
          className={footerClass}
          onClick={() => setEditing(id)}
        >
          <PencilIcon />
          What it does
        </Button>
      }
    >
      {trigger.code === undefined ? "trigger" : "trigger · own code"}
    </BlockFrame>
  )
}
