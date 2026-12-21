import * as React from "react"
import {
  Background,
  ControlButton,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeTypes,
  type NodeChangeset,
  type NodeProps,
  type NodeTypes,
} from "@xyflow/react"
import { LayoutGridIcon, RouteIcon } from "lucide-react"

import { CaptureFrame, Check } from "@/components/capture/capture-frame"
import { BlockFrame, PortBlock } from "@/components/flow/flow-nodes"
import { Wire, type WireEdge } from "@/components/flow/flow-wire"
import { useLoaded } from "@/hooks/use-loaded"
import {
  LOGIC,
  arranged,
  blockDesignOf,
  isClockOrReset,
  saveLayout,
  savedLayout,
  withSaved,
  type BlockDesign,
} from "@/lib/capture/block-design"
import { diagramPicture } from "@/lib/capture/diagram-picture"
import type { FlowEdge, FlowNode, ModuleNode } from "@/lib/flow/flow-design"
import { GRID, keepApart } from "@/lib/flow/flow-layout"
import { WireEditContext } from "@/lib/flow/flow-wire-edit"
import { moveRoutes, routeWires, type Route } from "@/lib/flow/flow-wires"
import { filesApi } from "@/lib/project/files-api"

function Block({ id, data, selected }: NodeProps<ModuleNode>) {
  return (
    <BlockFrame
      id={id}
      ports={data.ports}
      title={data.name}
      selected={selected}
      menu={null}
    >
      {id === LOGIC ? data.module : `module ${data.module}`}
    </BlockFrame>
  )
}

const nodeTypes: NodeTypes = { module: Block, port: PortBlock }
const edgeTypes: EdgeTypes = { wire: Wire }

// A module with submodules as a flow design, from its code. Read only: the
// blocks and the lines can be moved for the picture, nothing else changes.
export function CaptureBlock({
  root,
  module,
}: {
  root: string
  module: string
}) {
  const { value, error } = useLoaded(
    React.useCallback(async () => {
      const [{ modules }, internals] = await Promise.all([
        filesApi.codeModules(root),
        filesApi.flowInternals(root, module, {}),
      ])
      const file = modules.find(({ name }) => name === module)?.file
      if (!file) throw new Error(`${module} isn't in the project anymore.`)
      const { content } = await filesApi.read(root, file)
      return {
        found: blockDesignOf(content, module, internals.scopes),
        error: internals.error,
      }
    }, [root, module])
  )
  const found = value?.found
  return found ? (
    <ReactFlowProvider>
      <Arrange
        key={`${root} ${module}`}
        storageKey={`${root} ${module}`}
        module={module}
        found={found}
        error={value.error}
      />
    </ReactFlowProvider>
  ) : (
    <CaptureFrame
      name={`${module}_flow_design`}
      message={
        error ??
        (value ? (value.error ?? "This module couldn't be read.") : "Loading…")
      }
    >
      {null}
    </CaptureFrame>
  )
}

function Arrange({
  storageKey,
  module,
  found,
  error,
}: {
  storageKey: string
  module: string
  found: BlockDesign
  error?: string
}) {
  const { fitView } = useReactFlow()
  const [saved] = React.useState(() => savedLayout(storageKey))
  const [nodes, setNodes] = React.useState(() =>
    withSaved(found.design.nodes, saved)
  )
  // Lines that were moved by hand. The others find their own way.
  const [custom, setCustom] = React.useState(saved?.routes ?? {})
  // The places in the picture change when a block is let go, not while it moves.
  const [placed, setPlaced] = React.useState(nodes)
  const shownRoutes = React.useDeferredValue(custom)
  const [isClockHidden, setIsClockHidden] = React.useState(false)
  const [isConnectedOnly, setIsConnectedOnly] = React.useState(false)
  const [isChanged, setIsChanged] = React.useState(!!saved)

  const withRoutes = (routes: Record<string, Route>) =>
    found.design.edges
      .filter(
        ({ id }) => !isClockHidden || !isClockOrReset(found.nets.get(id) ?? "")
      )
      .map((edge): FlowEdge =>
        routes[edge.id] ? { ...edge, data: { route: routes[edge.id] } } : edge
      )
  const edges = withRoutes(custom)
  const hasClock = [...found.nets.values()].some(isClockOrReset)

  // Like the Flow Generator, once the blocks have their sizes.
  const isMeasured = nodes.every((node) => node.measured?.width)
  const routes = isMeasured ? routeWires(nodes, edges) : new Map()
  // All of it in view, once React Flow knows how large the blocks are.
  React.useEffect(() => {
    if (!isMeasured) return
    const timer = setTimeout(() => fitView({ maxZoom: 1 }), 50)
    return () => clearTimeout(timer)
  }, [isMeasured, fitView])
  const wires = edges.map((edge): WireEdge => ({
    ...edge,
    type: "wire",
    data: { route: routes.get(edge.id), isCustom: !!custom[edge.id] },
  }))

  // Drawn again only when something was let go.
  const draw = React.useMemo(() => {
    const pictureEdges = found.design.edges
      .filter(
        ({ id }) => !isClockHidden || !isClockOrReset(found.nets.get(id) ?? "")
      )
      .map((edge): FlowEdge => {
        const route = shownRoutes[edge.id]
        return route ? { ...edge, data: { route } } : edge
      })
    return (background?: string) =>
      diagramPicture(
        { ...found.design, nodes: placed, edges: pictureEdges },
        { isConnectedOnly, background }
      )
  }, [found, placed, shownRoutes, isClockHidden, isConnectedOnly])

  function keepRoutes(next: Record<string, Route>, nodesNow = nodes) {
    setCustom(next)
    saveLayout(storageKey, nodesNow, next)
    setIsChanged(true)
  }

  // Blocks stay apart, as in the Flow Generator, and the lines moved by hand
  // go along with them.
  function change(changes: NodeChangeset<FlowNode>) {
    const next = keepApart(nodes, changes.applyTo(nodes))
    setNodes(next)
    if (!Object.keys(custom).length) return
    const moved = moveRoutes(nodes, next, withRoutes(custom))
    const routes = { ...custom }
    for (const { id, data } of moved) if (data?.route) routes[id] = data.route
    setCustom(routes)
  }

  // At the end of a drag, where it is after keepApart.
  function keep(next: FlowNode[]) {
    setPlaced(next)
    keepRoutes(custom, next)
  }

  function setRoute(id: string, route?: Route) {
    const next = { ...custom }
    if (route) next[id] = route
    else delete next[id]
    keepRoutes(next)
  }

  function arrangeAgain() {
    const next = arranged({ nodes, edges: found.design.edges })
    setNodes(next)
    setPlaced(next)
    setCustom({})
    saveLayout(storageKey)
    setIsChanged(false)
    setTimeout(() => fitView({ maxZoom: 1, duration: 200 }), 50)
  }

  const workspace = (
    <section
      aria-label="Arrange"
      className="grid min-w-0 gap-3 rounded-xl border p-4"
    >
      <div className="grid gap-0.5">
        <h2 className="text-lg font-medium">Arrange</h2>
        <p className="text-xs text-muted-foreground">
          Only for the picture: drag the blocks, or a part of a line, where you
          want them. The code and the connections stay as they are. The places
          are kept in this browser.
        </p>
      </div>
      <div className="h-[min(36rem,70svh)] min-h-80 overflow-hidden rounded-lg border">
        <WireEditContext value={{ nodes, edges, onRoute: setRoute }}>
          <ReactFlow
            nodes={nodes}
            edges={wires}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={change}
            onNodeDragStop={() => keep(nodes)}
            nodesConnectable={false}
            deleteKeyCode={null}
            zIndexMode="manual"
            snapToGrid
            snapGrid={GRID}
            fitView
            fitViewOptions={{ maxZoom: 1 }}
            minZoom={0.1}
          >
            <Background />
            <Controls showInteractive={false} className="m-3">
              {Object.keys(custom).length > 0 && (
                <ControlButton
                  title="Automatic paths for all lines"
                  aria-label="Automatic paths for all lines"
                  onClick={() => keepRoutes({})}
                >
                  <RouteIcon className="fill-none!" />
                </ControlButton>
              )}
              {isChanged && (
                <ControlButton
                  title="Arrange again"
                  aria-label="Arrange again"
                  onClick={arrangeAgain}
                >
                  <LayoutGridIcon className="fill-none!" />
                </ControlButton>
              )}
            </Controls>
          </ReactFlow>
        </WireEditContext>
      </div>
    </section>
  )

  return (
    <CaptureFrame
      name={`${module}_flow_design`}
      draw={draw}
      message="Loading…"
      workspace={workspace}
    >
      {hasClock && (
        <Check
          label="Hide clocks and resets"
          checked={isClockHidden}
          onChange={setIsClockHidden}
        />
      )}
      <Check
        label="Only connected pins"
        checked={isConnectedOnly}
        onChange={setIsConnectedOnly}
      />
      <p className="text-xs text-muted-foreground">
        {found.design.nodes.some(({ id }) => id === LOGIC)
          ? `The logic block is the always and assign of ${module} that the submodules use. `
          : ""}
        A thick line is a bus. Select a line that was moved to give it its own
        path again.
      </p>
      {error && (
        <p
          role="alert"
          className="text-xs whitespace-pre-wrap text-destructive wrap-anywhere"
        >
          The picture can be incomplete: {error}
        </p>
      )}
    </CaptureFrame>
  )
}
