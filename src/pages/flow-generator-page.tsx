import * as React from "react"
import { useParams } from "@tanstack/react-router"
import {
  Background,
  ControlButton,
  Controls,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  type EdgeTypes,
  type NodeTypes,
} from "@xyflow/react"
import { RouteIcon, ScanEyeIcon } from "lucide-react"

import { InspectPanel } from "@/components/flow/flow-inspect-panel"
import { FlowInternals } from "@/components/flow/flow-internals"
import { ModuleBlock, PortBlock } from "@/components/flow/flow-nodes"
import { FlowRun } from "@/components/flow/flow-run"
import { RunControls } from "@/components/flow/flow-run-controls"
import { MODULE_DRAG_TYPE } from "@/components/flow/flow-sidebar"
import { Wire, type WireEdge } from "@/components/flow/flow-wire"
import { TestbenchControls } from "@/components/testbench/testbench-controls"
import { Button } from "@/components/ui/button"
import { useCurrentEntry } from "@/hooks/use-current-entry"
import {
  PORT_HANDLE,
  clockGenerators,
  connectionProblem,
  inspectedSignals,
  probeKey,
  signalOf,
  type Design,
} from "@/lib/flow/flow-design"
import { InspectContext, PrimaryClockContext } from "@/lib/flow/flow-inspect"
import {
  addModule,
  changeEdges,
  changeNodes,
  clearRoutes,
  connect,
  flushDesign,
  loadProject,
  openDesign,
  setInspecting,
  setRoute,
  setVisibleCenter,
  showNotice,
  toggleProbe,
  useFlow,
} from "@/lib/flow/flow-store"
import { GRID } from "@/lib/flow/flow-layout"
import { WireEditContext } from "@/lib/flow/flow-wire-edit"
import { routeWires } from "@/lib/flow/flow-wires"
import { NotFoundPage } from "@/pages/not-found-page"

const nodeTypes: NodeTypes = { module: ModuleBlock, port: PortBlock }
const edgeTypes: EdgeTypes = { wire: Wire }

export function FlowGeneratorPage() {
  const current = useCurrentEntry()
  const { design: name, block, run } = useParams({ strict: false })
  if (!current?.entry) return <NotFoundPage />

  const { rootFolder } = current.entry
  if (!rootFolder) {
    return (
      <p className="text-sm text-muted-foreground">
        Set a root project first, under Options on the project's page.
      </p>
    )
  }
  return <FlowGenerator root={rootFolder} name={name} block={block} run={run} />
}

// Instead of the canvas it can show the inside of a block, by its name, or the
// result of a simulation run.
function FlowGenerator({
  root,
  name,
  block,
  run,
}: {
  root: string
  name?: string
  block?: string
  run?: string
}) {
  const flow = useFlow()

  React.useEffect(() => {
    loadProject(root)
    return () => {
      flushDesign()
    }
  }, [root])
  React.useEffect(() => {
    openDesign(root, name)
  }, [root, name])

  // Until the effects have run, the store can still hold another design.
  const isCurrent = flow.root === root && flow.name === name
  return (
    // The page height minus the header (4rem) and the bottom padding (1rem).
    <div className="flex h-[calc(100svh-5rem)] min-h-64 flex-col overflow-hidden rounded-xl border">
      {name && block && isCurrent && flow.design ? (
        <FlowInternals
          key={block}
          root={root}
          designName={name}
          block={block}
        />
      ) : name && run && isCurrent && flow.design ? (
        <FlowRun key={run} root={root} designName={name} run={run} />
      ) : name && isCurrent && flow.design ? (
        <ReactFlowProvider key={`${root}:${name}`}>
          <div className="flex h-11 shrink-0 items-center gap-2 border-b bg-muted/50 px-3">
            <h1 className="truncate text-sm font-medium">{name}</h1>
            <span
              role={flow.saveError ? "alert" : undefined}
              className={
                flow.saveError
                  ? "mr-auto truncate text-xs text-destructive"
                  : "mr-auto truncate text-xs text-muted-foreground"
              }
            >
              {flow.saveError
                ? `Not saved: ${flow.saveError}`
                : `Saved automatically in flow/${name}.json`}
            </span>
            {flow.design.testbench && (
              <TestbenchControls root={root} name={name} />
            )}
            <InspectButton design={flow.design} inspecting={flow.inspecting} />
            <RunControls />
          </div>
          <div className="flex min-h-0 flex-1">
            <Canvas
              design={flow.design}
              notice={flow.notice}
              inspecting={flow.inspecting}
            />
          </div>
          {flow.inspecting && <InspectPanel root={root} design={flow.design} />}
        </ReactFlowProvider>
      ) : (
        <div
          role={flow.designError ? "alert" : undefined}
          className="flex flex-1 items-center justify-center p-4 text-center text-sm text-muted-foreground"
        >
          {!name
            ? "Choose a design in the sidebar, or make one with the + next to Designs."
            : isCurrent && flow.designError
              ? flow.designError
              : "Loading…"}
        </div>
      )}
    </div>
  )
}

function InspectButton({
  design: { edges, probes },
  inspecting,
}: {
  design: Design
  inspecting: boolean
}) {
  const count = inspectedSignals(edges, probes).size
  return (
    <Button
      variant={inspecting ? "default" : "outline"}
      size="xs"
      aria-pressed={inspecting}
      onClick={() => setInspecting(!inspecting)}
    >
      <ScanEyeIcon />
      Inspect{count > 0 && ` (${count})`}
    </Button>
  )
}

function Canvas({
  design,
  notice,
  inspecting,
}: {
  design: Design
  notice?: string
  inspecting: boolean
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const { fitView, screenToFlowPosition } = useReactFlow()
  // Once every block has its size, or only the first one would be in view. Not
  // for the first block of an empty design, that stays where it's dropped.
  const isMeasured = useNodesInitialized()
  const [mustFit] = React.useState(design.nodes.length > 0)
  React.useEffect(() => {
    if (isMeasured && mustFit) fitView({ maxZoom: 1 })
  }, [isMeasured, mustFit, fitView])
  const routes = routeWires(design.nodes, design.edges)
  const { edges, probes } = design
  // Only new when the signals change, not while a block is dragged.
  const inspect = React.useMemo(() => {
    const signals = inspectedSignals(edges, probes)
    return {
      inspecting,
      isInspected: (node: string, name: string) =>
        signals.has(probeKey(signalOf(edges, { node, scope: "", name }))),
    }
  }, [edges, probes, inspecting])
  // While inspecting, a click on a line has another meaning.
  const wireEdit = inspecting
    ? undefined
    : { nodes: design.nodes, edges, onRoute: setRoute }
  const wires = edges.map((edge): WireEdge => ({
    ...edge,
    type: "wire",
    data: {
      route: routes.get(edge.id),
      isCustom: !!edge.data?.route,
      isInspected: inspect.isInspected(
        edge.source,
        edge.sourceHandle ?? PORT_HANDLE
      ),
    },
  }))

  React.useEffect(() => {
    setVisibleCenter(() => {
      const box = ref.current!.getBoundingClientRect()
      const { x, y } = screenToFlowPosition({
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
      })
      // About half a block, so that the block itself is in the middle.
      return { x: x - 90, y: y - 60 }
    })
  }, [screenToFlowPosition])

  return (
    <div
      ref={ref}
      className="min-w-0 flex-1"
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(MODULE_DRAG_TYPE)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = "copy"
      }}
      onDrop={(event) => {
        const module = event.dataTransfer.getData(MODULE_DRAG_TYPE)
        if (!module) return
        event.preventDefault()
        addModule(
          module,
          screenToFlowPosition({ x: event.clientX, y: event.clientY })
        )
      }}
    >
      <PrimaryClockContext value={clockGenerators(design).at(0)?.id}>
        <InspectContext value={inspect}>
          <WireEditContext value={wireEdit}>
            <ReactFlow
              nodes={design.nodes}
              edges={wires}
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
              onNodeClick={() => showNotice()}
              onEdgeClick={(_, { source, sourceHandle }) => {
                if (!inspecting) return
                const name = sourceHandle ?? PORT_HANDLE
                toggleProbe({ node: source, scope: "", name })
              }}
              // Otherwise the Delete key would remove the line that was clicked.
              elementsSelectable={!inspecting}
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
              fitViewOptions={{ maxZoom: 1 }}
              minZoom={0.1}
            >
              <Background />
              <Controls showInteractive={false} className="m-3">
                {edges.some(({ data }) => data?.route) && (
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
              {design.nodes.length === 0 && (
                <Panel
                  position="top-center"
                  className="m-3 text-sm leading-7 text-muted-foreground"
                >
                  Drag modules from the sidebar to here, or click them.
                </Panel>
              )}
            </ReactFlow>
          </WireEditContext>
        </InspectContext>
      </PrimaryClockContext>
    </div>
  )
}
