import type { XYPosition } from "@xyflow/react"

import { sizeOf } from "@/lib/capture/diagram-picture"
import {
  PORT_HANDLE,
  type Design,
  type FlowEdge,
  type FlowNode,
  type ModuleNode,
  type Port,
  type PortNode,
  type Scope,
} from "@/lib/flow/flow-design"
import { toGrid } from "@/lib/flow/flow-layout"
import type { Route } from "@/lib/flow/flow-wires"
import { traceModule } from "@/lib/waves/code-trace"

// A module as a flow design: its submodules as blocks with their pins, its
// ports at the sides, and lines for the signals between them. The ports and
// their widths are from the compiler, what is connected to what from the code.

export const LOGIC = "logic" // the block for the module's own always and assign
const portId = (name: string) => `port:${name}`
const instanceId = (path: string) => `inst:${path}`

// Clocks and resets go to almost every block.
// "clk", "i_clk", "clk_100m", "rst_n", "aresetn".
export const isClockOrReset = (name: string) =>
  /(^|_)(a?clk|clock|a?rst|a?reset)(_?n|_?b)?(_|\d|$)/i.test(name)

const widthOfRange = (range: string) => {
  const found = /^\[(-?\d+):(-?\d+)\]$/.exec(range)
  return found ? Math.abs(Number(found[1]) - Number(found[2])) + 1 : 1
}

type End = { node: string; handle: string }

export type BlockDesign = {
  design: Design
  submodules: number
  // The signals of each line, to hide some of them.
  nets: Map<string, string> // edge id → signal
}

// The instances right inside the module, also those in generate blocks.
function instancesOf(scopes: Scope[]) {
  const modules = scopes.filter(
    (scope) => scope.depth > 0 && scope.kind === "module"
  )
  const paths = new Set(modules.map(({ path }) => path))
  return modules.filter(({ path }) => {
    const parts = path.split(".")
    return !parts.some(
      (_, index) => index > 0 && paths.has(parts.slice(0, index).join("."))
    )
  })
}

export function blockDesignOf(
  code: string,
  module: string,
  scopes: Scope[]
): BlockDesign | undefined {
  const trace = traceModule(code, module)
  const self = scopes.find(({ depth }) => depth === 0)
  if (!trace || !self) return

  const widths = new Map<string, number>()
  for (const { name, width } of self.ports) widths.set(name, width)
  for (const { name, range, words } of self.signals) {
    if (!words) widths.set(name, widthOfRange(range))
  }
  const isNet = (name: string) => widths.has(name)

  // "assign a = b" makes a and b one signal.
  const parents = new Map<string, string>()
  const find = (name: string): string => {
    const parent = parents.get(name)
    if (!parent || parent === name) return name
    const root = find(parent)
    parents.set(name, root)
    return root
  }
  const join = (a: string, b: string) => {
    const [rootA, rootB] = [find(a), find(b)]
    if (rootA === rootB) return
    // A port of the module names the signal.
    const isPort = (name: string) =>
      self.ports.some((port) => port.name === name)
    if (isPort(rootB) && !isPort(rootA)) parents.set(rootA, rootB)
    else parents.set(rootB, rootA)
  }
  const logic = trace.drivers.filter((driver) => {
    const isAlias =
      !driver.clocked &&
      !driver.conditions.length &&
      driver.targets.length === 1 &&
      driver.names.length === 1 &&
      /^\s*[A-Za-z_][\w$]*\s*=\s*[A-Za-z_][\w$]*\s*$/.test(driver.text) &&
      isNet(driver.targets[0]) &&
      isNet(driver.names[0])
    if (isAlias) join(driver.targets[0], driver.names[0])
    return !isAlias
  })

  const drivers = new Map<string, End[]>()
  const sinks = new Map<string, End[]>()
  const both = new Map<string, End[]>() // inouts
  const add = (list: Map<string, End[]>, net: string, end: End) =>
    list.set(net, [...(list.get(net) ?? []), end])
  const addPin = (direction: Port["direction"], net: string, end: End) =>
    add(
      direction === "output" ? drivers : direction === "input" ? sinks : both,
      net,
      end
    )

  const nodes: FlowNode[] = self.ports.map((port): PortNode => ({
    id: portId(port.name),
    type: "port",
    position: { x: 0, y: 0 },
    data: port,
  }))
  for (const port of self.ports) {
    const end = { node: portId(port.name), handle: PORT_HANDLE }
    // An input of the module drives the signals inside it.
    const direction =
      port.direction === "input"
        ? "output"
        : port.direction === "output"
          ? "input"
          : "inout"
    addPin(direction, find(port.name), end)
  }

  const instances = instancesOf(scopes)
  for (const scope of instances) {
    const id = instanceId(scope.path)
    nodes.push({
      id,
      type: "module",
      position: { x: 0, y: 0 },
      data: {
        module: scope.module ?? scope.name,
        name: scope.path,
        params: {},
        ports: scope.ports,
      },
    } satisfies ModuleNode)
    const name = scope.path.split(".").at(-1)!.replace(/\[.*$/, "")
    const found = trace.instances.find((item) => item.name === name)
    for (const connection of found?.ports ?? []) {
      const port =
        typeof connection.port === "number"
          ? scope.ports[connection.port]
          : scope.ports.find(({ name }) => name === connection.port)
      if (!port) continue
      const nets = new Set(connection.names.filter(isNet).map(find))
      for (const net of nets) {
        addPin(port.direction, net, { node: id, handle: port.name })
      }
    }
  }

  // What the module's own code drives, and what it reads from the blocks.
  const driven = new Set(
    logic.flatMap(({ targets }) => targets.filter(isNet).map(find))
  )
  const read = new Set(
    logic.flatMap(({ names }) => names.filter(isNet).map(find))
  )
  const isFromBlock = (net: string) =>
    (drivers.get(net) ?? []).some(({ node }) => node.startsWith("inst:"))
  const outputs = [...driven].filter(
    (net) => sinks.get(net)?.length || both.get(net)?.length
  )
  const inputs = [...read].filter((net) => isFromBlock(net) && !driven.has(net))
  if (instances.length && (outputs.length || inputs.length)) {
    const pin = (name: string, direction: Port["direction"]): Port => ({
      name,
      direction,
      width: widths.get(name) ?? 1,
    })
    nodes.push({
      id: LOGIC,
      type: "module",
      position: { x: 0, y: 0 },
      data: {
        module: `always and assign of ${module}`,
        name: "logic",
        params: {},
        ports: [
          ...inputs.sort().map((net) => pin(net, "input")),
          ...outputs.sort().map((net) => pin(net, "output")),
        ],
      },
    } satisfies ModuleNode)
    for (const net of inputs) add(sinks, net, { node: LOGIC, handle: net })
    for (const net of outputs) add(drivers, net, { node: LOGIC, handle: net })
  }

  const edges: FlowEdge[] = []
  const nets = new Map<string, string>()
  const ids = new Set<string>()
  const connect = (from: End, to: End, net: string) => {
    if (from.node === to.node) return
    const id = `${from.node}.${from.handle}>${to.node}.${to.handle}`
    if (ids.has(id)) return
    ids.add(id)
    nets.set(id, net)
    edges.push({
      id,
      source: from.node,
      sourceHandle: from.handle,
      target: to.node,
      targetHandle: to.handle,
    })
  }
  const allNets = new Set([...drivers.keys(), ...sinks.keys(), ...both.keys()])
  for (const net of allNets) {
    const from = drivers.get(net) ?? []
    const to = [...(sinks.get(net) ?? []), ...(both.get(net) ?? [])]
    if (from.length) {
      for (const start of from) for (const end of to) connect(start, end, net)
    } else if (to.length > 1 && both.get(net)?.length) {
      // Only inouts and inputs: the first inout stands for the signal.
      const [start, ...rest] = both.get(net)!
      for (const end of [...rest, ...(sinks.get(net) ?? [])]) {
        connect(start, end, net)
      }
    }
  }

  const design: Design = { nodes, edges, probes: [], cycles: 0 }
  return {
    design: { ...design, nodes: arranged(design) },
    submodules: instances.length,
    nets,
  }
}

const COLUMN_GAP = 112
const ROW_GAP = 48

// Columns from the inputs to the outputs, each block right of what drives it.
export function arranged({ nodes, edges }: Pick<Design, "nodes" | "edges">) {
  const before = new Map<string, Set<string>>()
  const after = new Map<string, Set<string>>()
  for (const { source, target } of edges) {
    if (!before.has(target)) before.set(target, new Set())
    if (!after.has(source)) after.set(source, new Set())
    before.get(target)!.add(source)
    after.get(source)!.add(target)
  }
  const isInput = (node: FlowNode) =>
    node.type === "port" && node.data.direction !== "output"
  const isOutput = (node: FlowNode) =>
    node.type === "port" && node.data.direction === "output"

  // Longest path from the inputs. In a loop the block that is reached first
  // is placed, so the lines that go back are the fewest.
  const level = new Map<string, number>()
  const blocks = nodes.filter((node) => !isInput(node) && !isOutput(node))
  for (const node of nodes) if (isInput(node)) level.set(node.id, 0)
  const left = new Set(blocks.map(({ id }) => id))
  while (left.size) {
    const ready = [...left].filter((id) =>
      [...(before.get(id) ?? [])].every(
        (other) => level.has(other) || !left.has(other) || other === id
      )
    )
    const placeable = ready.length
      ? ready
      : [
          [...left].sort(
            (a, b) =>
              countPlaced(b, before, level) - countPlaced(a, before, level)
          )[0],
        ]
    for (const id of placeable) {
      const from = [...(before.get(id) ?? [])]
        .map((other) => level.get(other))
        .filter((value) => value !== undefined)
      level.set(id, from.length ? Math.max(...from) + 1 : 1)
      left.delete(id)
    }
  }
  // Blocks that only drive the outputs are next to them.
  const last = Math.max(1, ...blocks.map(({ id }) => level.get(id) ?? 1))
  for (const node of nodes) if (isOutput(node)) level.set(node.id, last + 1)

  const columns: FlowNode[][] = []
  for (const node of nodes) {
    const column = level.get(node.id) ?? 0
    ;(columns[column] ??= []).push(node)
  }
  const filled = columns.filter(Boolean)

  // Each one near what it's connected to in the column before.
  const rowOf = new Map<string, number>()
  filled.forEach((column, index) => {
    if (index > 0) {
      const wanted = (node: FlowNode) => {
        const rows = [...(before.get(node.id) ?? [])]
          .map((other) => rowOf.get(other))
          .filter((value) => value !== undefined)
        return rows.length
          ? rows.reduce((sum, row) => sum + row, 0) / rows.length
          : Infinity
      }
      column.sort((a, b) => wanted(a) - wanted(b))
    }
    column.forEach((node, row) => rowOf.set(node.id, row / column.length))
  })

  const positions = new Map<string, XYPosition>()
  const heights = filled.map((column) =>
    column.reduce(
      (sum, node, index) => sum + sizeOf(node).height + (index ? ROW_GAP : 0),
      0
    )
  )
  const tallest = Math.max(...heights)
  let x = 0
  filled.forEach((column, index) => {
    let y = (tallest - heights[index]) / 2
    const width = Math.max(...column.map((node) => sizeOf(node).width))
    for (const node of column) {
      const size = sizeOf(node)
      // Ports stand next to their column, at the side of the lines.
      const nodeX = isInput(node) ? x + width - size.width : x
      positions.set(node.id, toGrid({ x: nodeX, y }))
      y += size.height + ROW_GAP
    }
    x += width + COLUMN_GAP
  })
  return nodes.map((node) => ({
    ...node,
    position: positions.get(node.id) ?? node.position,
  }))
}

function countPlaced(
  id: string,
  before: Map<string, Set<string>>,
  level: Map<string, number>
) {
  return [...(before.get(id) ?? [])].filter((other) => level.has(other)).length
}

// Where the blocks and the lines were put by hand, kept in this browser. Only
// for the picture: the code doesn't change.
const STORAGE_KEY = "flowDesignLayouts"
export type Layout = {
  nodes: Record<string, XYPosition>
  routes: Record<string, Route>
}

function loadAll(): Record<string, Layout> {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")
    return saved && typeof saved === "object" ? saved : {}
  } catch {
    return {}
  }
}

export function savedLayout(key: string): Layout | undefined {
  const layout = loadAll()[key]
  return layout?.nodes && layout.routes ? layout : undefined
}

export function saveLayout(
  key: string,
  nodes?: FlowNode[],
  routes: Record<string, Route> = {}
) {
  const all = loadAll()
  if (nodes) {
    all[key] = {
      nodes: Object.fromEntries(
        nodes.map(({ id, position }) => [id, position])
      ),
      routes,
    }
  } else {
    delete all[key]
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(all))
}

// The saved places, and the arranged one for a block that is new.
export function withSaved(nodes: FlowNode[], layout?: Layout) {
  if (!layout) return nodes
  return nodes.map((node) =>
    layout.nodes[node.id] ? { ...node, position: layout.nodes[node.id] } : node
  )
}
