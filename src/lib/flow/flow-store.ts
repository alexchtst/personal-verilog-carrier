import { useSyncExternalStore } from "react"
import type {
  Connection,
  EdgeChangeset,
  NodeChangeset,
  XYPosition,
} from "@xyflow/react"

import { errorMessage, filesApi } from "@/lib/project/files-api"
import type { Radix } from "@/lib/waves/vcd"
import {
  CLOCK_GENERATOR,
  DEFAULT_CYCLES,
  PORT_HANDLE,
  clockGenerators,
  findProblems,
  hasConnection,
  probeKey,
  signalOf,
  testbenchVerilog,
  type Design,
  type FlowEdge,
  type FlowNode,
  type ModuleInfo,
  type ModuleNode,
  type Port,
  type Probe,
  type RunSummary,
} from "@/lib/flow/flow-design"
import { findLinks, type Link } from "@/lib/flow/flow-connect"
import { keepApart, toGrid } from "@/lib/flow/flow-layout"
import { moveRoutes, type Route } from "@/lib/flow/flow-wires"
import { unitName } from "@/lib/testbench/summon"

// The open design of the flow generator. The sidebar and the canvas both use it,
// and every change is saved to flow/<name>.json.

type Flow = {
  root?: string
  name?: string
  design?: Design
  designError?: string
  designs: string[]
  testbenches: string[] // the designs that become one
  runs: RunSummary[] // of every design
  modules: ModuleInfo[]
  loading: boolean // the modules
  modulesError?: string
  saveError?: string
  notice?: string // about the last action
  running: boolean // a simulation
  // How results are shown, the same for every run.
  resultView: "wave" | "table"
  radix: Radix
  logOpen: boolean
  logHeight: number
  inspecting: boolean // clicking a pin or line adds it to the inspected signals
}

const SAVE_DELAY = 400

let flow: Flow = {
  designs: [],
  testbenches: [],
  runs: [],
  modules: [],
  loading: false,
  inspecting: false,
  running: false,
  resultView: "wave",
  radix: "Hex",
  logOpen: false,
  logHeight: 180,
}
let savedContent = ""
let timer: ReturnType<typeof setTimeout> | undefined
let saving = Promise.resolve()
let createdCount = 0
const listeners = new Set<() => void>()

function update(changes: Partial<Flow>) {
  flow = { ...flow, ...changes }
  listeners.forEach((listener) => listener())
}

export function useFlow() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => flow
  )
}

// Without what only matters on the screen, such as the selection.
function serialize({
  nodes,
  edges,
  probes,
  cycles,
  primaryClock,
  testbench,
}: Design) {
  const design = {
    version: 1,
    nodes: nodes.map(({ id, type, position, data }) => ({
      id,
      type,
      position,
      data,
    })),
    edges: edges.map(
      ({ id, source, sourceHandle, target, targetHandle, data }) => ({
        id,
        source,
        sourceHandle,
        target,
        targetHandle,
        data: data?.route && { route: data.route },
      })
    ),
    probes,
    cycles,
    primaryClock,
    testbench,
  }
  return JSON.stringify(design, null, 2) + "\n"
}

// Saves now instead of after the delay.
export function flushDesign() {
  clearTimeout(timer)
  timer = undefined
  const { root, name, design } = flow
  if (!root || !name || !design) return saving
  const content = serialize(design)
  if (content === savedContent) return saving
  savedContent = content
  // One after the other, so that an older version never ends up last.
  saving = saving.then(async () => {
    try {
      await filesApi.flowSave(root, name, content)
      if (flow.saveError) update({ saveError: undefined })
    } catch (reason) {
      savedContent = "" // tries again at the next change
      update({ saveError: errorMessage(reason) })
    }
  })
  return saving
}

function change(changes: Partial<Design>) {
  if (!flow.design) return
  update({ design: { ...flow.design, ...changes } })
  clearTimeout(timer)
  timer = setTimeout(flushDesign, SAVE_DELAY)
}

window.addEventListener("beforeunload", (event) => {
  if (timer === undefined) return
  flushDesign()
  event.preventDefault()
})

export function showNotice(notice?: string) {
  if (flow.notice !== notice) update({ notice })
}

// Reads the project's modules and designs again.
export async function loadProject(root: string) {
  if (flow.root !== root) {
    flushDesign()
    update({
      root,
      name: undefined,
      design: undefined,
      designs: [],
      testbenches: [],
      runs: [],
      modules: [],
      notice: undefined,
      saveError: undefined,
    })
  }
  update({ loading: true, modulesError: undefined })
  const createdBefore = createdCount
  try {
    const [{ modules, skipped }, found, { runs }] = await Promise.all([
      filesApi.flowModules(root),
      filesApi.flowDesigns(root),
      filesApi.flowRuns(root),
    ])
    if (flow.root !== root) return
    update({
      modules,
      runs,
      // A design made while this was loading can be missing from the answer.
      ...(createdCount === createdBefore && {
        designs: found.names,
        testbenches: found.testbenches,
      }),
      loading: false,
      modulesError: skipped.length
        ? `Not read, because of characters in the name: ${skipped.join(", ")}`
        : undefined,
    })
    await refreshPorts()
  } catch (reason) {
    if (flow.root !== root) return
    update({ loading: false, modulesError: errorMessage(reason) })
  }
}

export async function openDesign(root: string, name?: string) {
  if (flow.root === root && flow.name === name && flow.design) return
  await flushDesign()
  update({
    name,
    design: undefined,
    designError: undefined,
    notice: undefined,
  })
  if (!name) return
  try {
    const { content } = await filesApi.flowLoad(root, name)
    if (flow.root !== root || flow.name !== name) return
    const {
      nodes,
      edges,
      // Older designs don't have these.
      probes = [],
      cycles = DEFAULT_CYCLES,
      primaryClock,
      testbench,
    } = JSON.parse(content) as Design
    if (![nodes, edges, probes].every(Array.isArray)) {
      throw new Error(`flow/${name}.json isn't a design.`)
    }
    const design = {
      nodes: nodes.map((node) => ({
        ...node,
        position: toGrid(node.position),
      })),
      edges,
      probes,
      cycles,
      primaryClock,
      testbench,
    }
    savedContent = serialize(design)
    update({ design })
    if (!flow.loading) await refreshPorts()
  } catch (reason) {
    if (flow.root !== root || flow.name !== name) return
    update({
      designError:
        reason instanceof SyntaxError
          ? `flow/${name}.json is damaged.`
          : errorMessage(reason),
    })
  }
}

// A testbench starts with a clock. Its ports are read when it's opened.
export async function createDesign(
  root: string,
  name: string,
  testbench = false
) {
  const { names } = await filesApi.flowDesigns(root)
  if (names.includes(name)) {
    throw new Error(`There already is a design named ${name}.`)
  }
  const clock: ModuleNode = {
    id: crypto.randomUUID(),
    type: "module",
    position: { x: 0, y: 0 },
    data: {
      module: CLOCK_GENERATOR,
      name: `u_${CLOCK_GENERATOR}`,
      params: {},
      ports: [],
    },
  }
  await filesApi.flowSave(
    root,
    name,
    serialize({
      nodes: testbench ? [clock] : [],
      edges: [],
      probes: [],
      cycles: DEFAULT_CYCLES,
      ...(testbench && { testbench }),
    })
  )
  if (flow.root !== root) return // then it's read with the project
  createdCount++
  update({
    designs: [...flow.designs, name].sort(),
    ...(testbench && { testbenches: [...flow.testbenches, name].sort() }),
  })
}

// Adds the lines that the names of the pins ask for. Gives how many.
export function connectByName() {
  if (!flow.design) return 0
  const links = findLinks(flow.design, { loose: true })
  if (links.length) {
    change({ edges: [...flow.design.edges, ...links.map(edgeOf)] })
  }
  return links.length
}

// Writes the open testbench to tb/<name>.v.
export async function generateTestbench(isNew: boolean, overwrite = false) {
  const { root, name, design } = flow
  if (!root || !name || !design) throw new Error("There is no testbench open.")
  const errors = findProblems(design).filter(({ level }) => level === "error")
  if (errors.length) throw new Error(errors.map(({ text }) => text).join("\n"))
  if (!clockGenerators(design).length) {
    throw new Error(
      `Add ${CLOCK_GENERATOR} from Simulation in the sidebar first, a testbench needs its clock.`
    )
  }
  const verilog = testbenchVerilog(name, design)
  return filesApi.testbenchSave(root, name, verilog, { isNew, overwrite })
}

// What a block takes over from its module. When the ports can't be read, it keeps
// the ones it had, so that its connections aren't lost.
function moduleData({ ports, error, warnings }: ModuleInfo) {
  return error && !ports.length
    ? { error, warnings }
    : { error, warnings, ports }
}

// The Verilog can have changed since the design was saved, so its ports are
// taken from the modules again. Connections to ports that are gone are removed.
async function refreshPorts() {
  const { root, name, design, modules } = flow
  if (!root || !design) return
  const found = await Promise.all(
    design.nodes.map(async (node): Promise<Partial<ModuleNode["data"]>> => {
      if (node.type !== "module") return {}
      const { module, params } = node.data
      let info = modules.find((item) => item.name === module)
      if (!info)
        return {
          error: `Module ${module} isn't in rtl, memory/rtl or tb.`,
          warnings: [],
        }
      if (Object.keys(params).length) {
        try {
          info = await filesApi.flowModule(root, module, params)
        } catch (reason) {
          return { error: errorMessage(reason) }
        }
      }
      return moduleData(info)
    })
  )
  // Something else was opened or moved in the meantime: keep that.
  if (flow.root !== root || flow.name !== name || !flow.design) return
  const changes = new Map(
    design.nodes.map((node, index) => [node.id, found[index]])
  )
  const nodes = flow.design.nodes.map((node) =>
    node.type === "module"
      ? { ...node, data: { ...node.data, ...changes.get(node.id) } }
      : node
  )
  replaceNodes(nodes)
}

function replaceNodes(nodes: FlowNode[]) {
  if (!flow.design) return
  const exists = (nodeId: string, handle?: string | null) => {
    const node = nodes.find(({ id }) => id === nodeId)
    return node?.type === "port"
      ? true
      : !!node?.data.ports.some(({ name }) => name === handle)
  }
  const edges = flow.design.edges.filter(
    (edge) =>
      exists(edge.source, edge.sourceHandle) &&
      exists(edge.target, edge.targetHandle)
  )
  const removed = flow.design.edges.length - edges.length
  change({ nodes, edges })
  if (removed) {
    showNotice(
      `${removed} connection${removed > 1 ? "s were" : " was"} removed, because the module no longer has the port.`
    )
  }
}

export function changeNodes(changes: NodeChangeset<FlowNode>) {
  if (!flow.design) return
  const { nodes: before, edges, probes } = flow.design
  const nodes = keepApart(before, changes.applyTo(before))
  if (nodes.length >= before.length) {
    return change({ nodes, edges: moveRoutes(before, nodes, edges) })
  }
  // The signals of a deleted block go too.
  const ids = new Set(nodes.map(({ id }) => id))
  change({ nodes, probes: probes.filter(({ node }) => ids.has(node)) })
}

export function changeEdges(changes: EdgeChangeset<FlowEdge>) {
  if (flow.design) change({ edges: changes.applyTo(flow.design.edges) })
}

// Without a route the line finds its own way again.
export function setRoute(id: string, route?: Route) {
  if (!flow.design) return
  change({
    edges: flow.design.edges.map((edge) =>
      edge.id === id ? { ...edge, data: { ...edge.data, route } } : edge
    ),
  })
}

export function clearRoutes() {
  if (!flow.design) return
  change({
    edges: flow.design.edges.map((edge) =>
      edge.data?.route ? { ...edge, data: undefined } : edge
    ),
  })
}

export function setResultView(
  changes: Partial<Pick<Flow, "resultView" | "radix" | "logOpen" | "logHeight">>
) {
  update(changes)
}

export function setInspecting(inspecting: boolean) {
  update({ inspecting })
}

// Adds a signal to the inspected ones, or removes it. Any pin on the same line
// counts as the same signal.
export function toggleProbe(probe: Probe) {
  if (!flow.design) return
  const { edges, probes } = flow.design
  const signal = signalOf(edges, probe)
  const key = probeKey(signal)
  const others = probes.filter(
    (item) => probeKey(signalOf(edges, item)) !== key
  )
  const isNew = others.length === probes.length
  change({ probes: isNew ? [...probes, signal] : others })
}

export function clearProbes() {
  change({ probes: [] })
}

export function setPrimaryClock(primaryClock: string) {
  change({ primaryClock })
}

export function changeCycles(cycles: number) {
  change({ cycles })
}

async function refreshRuns(root: string) {
  const { runs } = await filesApi.flowRuns(root)
  if (flow.root === root) update({ runs })
}

export async function renameRun(root: string, run: string, name: string) {
  await filesApi.flowRenameRun(root, run, name)
  await refreshRuns(root)
}

export async function deleteRun(root: string, run: string) {
  await filesApi.flowDeleteRun(root, run)
  await refreshRuns(root)
}

// Simulates the open design. Gives the name of the run, or nothing when it
// couldn't start: then the notice says why.
export async function runDesign() {
  const { root, name, design } = flow
  if (!root || !name || !design || flow.running) return
  update({ running: true, notice: undefined })
  try {
    await flushDesign()
    if (flow.saveError) throw new Error(`Not saved: ${flow.saveError}`)
    const { run } = await filesApi.flowRun(root, name, design.cycles)
    await refreshRuns(root)
    // Not when something else was opened in the meantime.
    if (flow.root === root && flow.name === name) return run
  } catch (reason) {
    showNotice(errorMessage(reason))
  } finally {
    update({ running: false })
  }
}

export async function stopRun() {
  const { root, name } = flow
  if (root && name) await filesApi.flowStop(root, name).catch(() => {})
}

function edgeOf(connection: Connection | Link): FlowEdge {
  return { id: crypto.randomUUID(), ...connection }
}

export function connect(connection: Connection) {
  if (flow.design) change({ edges: [...flow.design.edges, edgeOf(connection)] })
}

// "u_alu", then "u_alu_2", ...
function freeName(base: string, taken: Set<string>) {
  let name = base
  for (let n = 2; taken.has(name); n++) name = `${base}_${n}`
  taken.add(name)
  return name
}

function takenNames({ nodes }: Design) {
  return new Set(nodes.map((node) => node.data.name))
}

// Set by the canvas: the middle of what is visible.
let visibleCenter: () => XYPosition = () => ({ x: 0, y: 0 })
export function setVisibleCenter(getCenter: () => XYPosition) {
  visibleCenter = getCenter
}

const deselected = (nodes: FlowNode[]) =>
  nodes.map((node) => (node.selected ? { ...node, selected: false } : node))

export function addModule(module: string, position?: XYPosition) {
  const info = flow.modules.find((item) => item.name === module)
  if (!flow.design || !info) return
  const { nodes, edges, testbench } = flow.design
  const taken = takenNames(flow.design)
  // In a testbench: what is tested is a unit under test, its parts aren't.
  const isUnit = testbench && !info.builtIn && !info.testbench
  const node: ModuleNode = {
    id: crypto.randomUUID(),
    type: "module",
    // Moves to a free place once its size is known, see changeNodes.
    position: toGrid(position ?? visibleCenter()),
    selected: true,
    data: {
      module,
      name: isUnit
        ? unitName(module, (name) => taken.has(name))
        : freeName(`u_${module}`, taken),
      params: {},
      ports: info.ports,
      error: info.error,
      warnings: info.warnings,
    },
  }
  const design = { ...flow.design, nodes: [...deselected(nodes), node] }
  const links = testbench ? findLinks(design, { only: node.id }) : []
  change({ nodes: design.nodes, edges: [...edges, ...links.map(edgeOf)] })
}

export function changeModuleName(id: string, name: string) {
  if (!flow.design) return
  change({
    nodes: flow.design.nodes.map((node) =>
      node.id === id && node.type === "module"
        ? { ...node, data: { ...node.data, name } }
        : node
    ),
  })
}

export function changePort(id: string, changes: Partial<Port>) {
  if (!flow.design) return
  change({
    nodes: flow.design.nodes.map((node) =>
      node.id === id && node.type === "port"
        ? { ...node, data: { ...node.data, ...changes } }
        : node
    ),
  })
}

let paramChange: Promise<unknown> = Promise.resolve()

// An empty value goes back to the module's own value. Gives an error, if any.
// One after the other, because each change builds on the one before.
export function changeParam(id: string, param: string, value: string) {
  const next = paramChange.then(() => applyParam(id, param, value))
  paramChange = next
  return next
}

async function applyParam(id: string, param: string, value: string) {
  const { root, design } = flow
  const node = design?.nodes.find((item) => item.id === id)
  if (!root || node?.type !== "module") return
  const params = { ...node.data.params }
  if (value) params[param] = value
  else delete params[param]
  try {
    const info = await filesApi.flowModule(root, node.data.module, params)
    // A module that already had an error can still get other values.
    if (info.error && !(node.data.error && info.ports.length)) {
      return info.error
    }
    if (flow.root !== root || !flow.design) return
    replaceNodes(
      flow.design.nodes.map((item) =>
        item.id === id && item.type === "module"
          ? { ...item, data: { ...item.data, params, ...moduleData(info) } }
          : item
      )
    )
  } catch (reason) {
    return errorMessage(reason)
  }
}

// Blocks normally share these, so one port of the design is enough.
const shared = /^(i_)?(clk|clock|rst|reset|aclk|aresetn|nrst)/i

// Gives every pin of a module that isn't connected a port of the design.
export function addPortsFor(id: string) {
  const node = flow.design?.nodes.find((item) => item.id === id)
  if (!flow.design || node?.type !== "module") return
  const nodes = [...flow.design.nodes]
  const edges = [...flow.design.edges]
  const taken = takenNames(flow.design)
  const width = node.measured?.width ?? 200
  const rows = { input: 0, output: 0 }

  for (const port of node.data.ports) {
    const isOutput = port.direction === "output"
    const row = isOutput ? rows.output++ : rows.input++
    if (hasConnection(edges, id, port.name)) continue

    let target = nodes.find(
      (item) =>
        item.type === "port" &&
        shared.test(port.name) &&
        item.data.name === port.name &&
        item.data.direction === port.direction &&
        item.data.width === port.width
    )
    if (!target) {
      const name = taken.has(port.name)
        ? freeName(`${node.data.name}_${port.name}`, taken)
        : freeName(port.name, taken)
      const { x, y } = node.position
      target = {
        id: crypto.randomUUID(),
        type: "port",
        position: {
          x: isOutput ? x + width + 120 : x - 240,
          y: y + 40 + row * 44,
        },
        data: { ...port, name },
      }
      nodes.push(target)
    }
    edges.push(
      edgeOf(
        isOutput
          ? {
              source: id,
              sourceHandle: port.name,
              target: target.id,
              targetHandle: PORT_HANDLE,
            }
          : {
              source: target.id,
              sourceHandle: PORT_HANDLE,
              target: id,
              targetHandle: port.name,
            }
      )
    )
  }
  change({ nodes, edges })
}
