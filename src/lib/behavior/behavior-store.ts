import { useSyncExternalStore } from "react"
import type {
  Connection,
  EdgeChangeset,
  NodeChangeset,
  XYPosition,
} from "@xyflow/react"

import type { BehaviorInfo } from "@/lib/behavior/behavior"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import type { FlowNode, ModuleInfo, ModuleNode } from "@/lib/flow/flow-design"
import {
  INSTANCE,
  benchNodes,
  clockNames,
  completeBench,
  freeInputs,
  newTrigger,
  portsOf,
  settle,
  triggerErrors,
  triggerVerilog,
  type Bench,
  type Trigger,
} from "@/lib/behavior/trigger"
import { keepApart } from "@/lib/flow/flow-layout"
import { moveRoutes, type Route } from "@/lib/flow/flow-wires"
import { readVcd, type Vcd } from "@/lib/waves/vcd"

// The module that is open in the Behavior Inspector, with the triggers around it
// on the canvas. Saved by itself in behavior/<module>/setup.json.

export const behaviorViews = [
  "canvas",
  "signals",
  "code",
  "wave",
  "table",
] as const
export type BehaviorView = (typeof behaviorViews)[number]

export type Result = {
  info: BehaviorInfo
  changed: string[]
  log: string
  vcd?: Vcd // without it nothing was simulated
}

type Behavior = {
  root?: string
  module?: string
  info?: ModuleInfo // with the changed parameters
  bench?: Bench
  // What React Flow needs to know about the blocks, not saved.
  screen: Record<string, Pick<ModuleNode, "measured" | "selected">>
  selectedEdges: string[]
  editing?: string // the trigger that is open in the helper
  result?: Result
  loading: boolean
  running?: string // the module that is simulated
  error?: string
  saveError?: string
  notice?: string
  // These stay the same in the next run, to compare it.
  cycle: number
  scope?: string // the path of the chosen part, undefined for everything
}

const SAVE_DELAY = 400

let behavior: Behavior = {
  loading: false,
  cycle: 0,
  screen: {},
  selectedEdges: [],
}
let timer: ReturnType<typeof setTimeout> | undefined
let saving = Promise.resolve()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function update(changes: Partial<Behavior>) {
  behavior = { ...behavior, ...changes }
  listeners.forEach((listener) => listener())
}

export function useBehavior() {
  return useSyncExternalStore(subscribe, () => behavior)
}

const isOpen = (root: string, module: string) =>
  behavior.root === root && behavior.module === module

// Saves now instead of after the delay.
export function flushBench() {
  if (!timer) return saving
  clearTimeout(timer)
  timer = undefined
  const { root, module, bench } = behavior
  if (!root || !module || !bench) return saving
  // One after the other, so that an older version never ends up last.
  saving = saving.then(async () => {
    try {
      await filesApi.behaviorSave(root, module, bench)
      if (behavior.saveError) update({ saveError: undefined })
    } catch (reason) {
      update({ saveError: errorMessage(reason) })
    }
  })
  return saving
}

function change(changes: Partial<Bench>) {
  if (!behavior.bench) return
  update({ bench: { ...behavior.bench, ...changes }, notice: undefined })
  clearTimeout(timer)
  timer = setTimeout(flushBench, SAVE_DELAY)
}

async function loadResult(root: string, module: string) {
  const { setup, result } = await filesApi.behavior(root, module)
  if (!result) return { setup }
  const { info, changed, log, wave } = result
  const vcd = wave
    ? readVcd(wave, info.clock, info.signals, info.status === "done")
    : undefined
  // Without a cycle it was ended before anything was recorded.
  const hasWave = !!vcd?.waves[1].times.length
  const loaded: Result = { info, changed, log, vcd: hasWave ? vcd : undefined }
  return { setup, result: loaded }
}

// Also again after the Verilog files were read again: ports can be different.
export async function openBehavior(root: string, module: string) {
  await flushBench()
  if (!isOpen(root, module)) {
    update({
      root,
      module,
      info: undefined,
      bench: undefined,
      screen: {},
      selectedEdges: [],
      editing: undefined,
      result: undefined,
      error: undefined,
      saveError: undefined,
      notice: undefined,
      cycle: 0,
      scope: "",
    })
  }
  update({ loading: true })
  try {
    const { setup, result } = await loadResult(root, module)
    const params = behavior.bench?.params ?? setup?.params ?? {}
    const info = await filesApi.flowModule(root, module, params)
    if (!isOpen(root, module)) return
    const bench = behavior.bench ?? completeBench(setup)
    update({
      info,
      bench: settled(info, bench, bench),
      result,
      loading: false,
      error: undefined,
    })
  } catch (reason) {
    if (isOpen(root, module)) {
      update({ loading: false, error: errorMessage(reason) })
    }
  }
}

// When the ports can't be read, the connections stay as they were.
function settled(info: ModuleInfo, bench: Bench, before: Bench) {
  if (info.error && !info.ports.length) return bench
  const nodes = benchNodes(
    info.name,
    behavior.info?.ports ?? info.ports,
    before
  )
  return settle(info.name, info.ports, bench, nodes)
}

function changeBench(changes: Partial<Bench>) {
  const { info, bench } = behavior
  if (info && bench) change(settled(info, { ...bench, ...changes }, bench))
}

// They hold too much work to lose with the Delete key, so that's only in the menu.
export function nodesOf({
  info,
  bench,
  screen,
}: Pick<Behavior, "info" | "bench" | "screen">): ModuleNode[] {
  if (!info || !bench) return []
  return benchNodes(info.name, info.ports, bench, info.error).map((node) => ({
    ...node,
    ...screen[node.id],
    deletable: false,
  }))
}

export function changeNodes(changes: NodeChangeset<FlowNode>) {
  const { bench } = behavior
  if (!bench) return
  const before = nodesOf(behavior)
  const nodes = keepApart<FlowNode>(before, changes.applyTo(before))
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const isMoved = (id: string, { x, y }: XYPosition) => {
    const position = byId.get(id)?.position
    return !!position && (position.x !== x || position.y !== y)
  }
  update({
    screen: Object.fromEntries(
      nodes.map(({ id, measured, selected }) => [id, { measured, selected }])
    ),
  })
  if (
    !isMoved(INSTANCE, bench.position) &&
    !bench.triggers.some(({ id, position }) => isMoved(id, position))
  ) {
    return
  }
  change({
    position: byId.get(INSTANCE)?.position ?? bench.position,
    triggers: bench.triggers.map((trigger) => ({
      ...trigger,
      position: byId.get(trigger.id)?.position ?? trigger.position,
    })),
    edges: moveRoutes(before, nodes, bench.edges),
  })
}

export function changeEdges(changes: EdgeChangeset) {
  const { bench, selectedEdges } = behavior
  if (!bench) return
  const edges = changes.applyTo(
    bench.edges.map((edge) => ({
      ...edge,
      selected: selectedEdges.includes(edge.id),
    }))
  )
  update({
    selectedEdges: edges.flatMap(({ id, selected }) => (selected ? [id] : [])),
  })
  if (edges.length === bench.edges.length) return
  const ids = new Set(edges.map(({ id }) => id))
  changeBench({ edges: bench.edges.filter(({ id }) => ids.has(id)) })
}

export function connect({
  source,
  sourceHandle,
  target,
  targetHandle,
}: Connection) {
  const { bench } = behavior
  if (!bench) return
  const id = crypto.randomUUID()
  const edge = { id, source, sourceHandle, target, targetHandle }
  changeBench({ edges: [...bench.edges, edge] })
}

// Without a route the line finds its own way again.
export function setRoute(id: string, route?: Route) {
  const { bench } = behavior
  if (!bench) return
  change({
    edges: bench.edges.map((edge) =>
      edge.id === id ? { ...edge, data: route && { route } } : edge
    ),
  })
}

export function clearRoutes() {
  const { bench } = behavior
  if (bench) {
    change({ edges: bench.edges.map((edge) => ({ ...edge, data: undefined })) })
  }
}

export const showNotice = (notice?: string) => update({ notice })
export const setEditing = (editing?: string) => update({ editing })
export const setPrimary = (primary: string) => change({ primary })
export const setCycles = (cycles: number) => change({ cycles })

// What is wrong with a trigger, see triggerErrors.
export function errorsOf(
  trigger: Trigger,
  { bench }: Pick<Behavior, "bench">,
  modules: ModuleInfo[]
) {
  const triggers = bench?.triggers ?? []
  const others = triggers.filter(({ id }) => id !== trigger.id)
  return triggerErrors(trigger, clockNames(triggers), [
    ...modules.map(({ name }) => name),
    ...others.map(({ name }) => name),
  ])
}

// A trigger for every input that nothing drives yet, connected and open in the
// helper.
export function addTrigger(modules: ModuleInfo[]) {
  const { info, bench } = behavior
  if (!info || !bench) return
  const trigger = newTrigger(freeInputs(info.ports, bench), bench, (name) =>
    modules.some((module) => module.name === name)
  )
  changeBench({ triggers: [...bench.triggers, trigger] })
  update({ editing: trigger.id })
}

export function changeTrigger(id: string, changes: Partial<Trigger>) {
  const { bench } = behavior
  if (!bench) return
  changeBench({
    triggers: bench.triggers.map((trigger) =>
      trigger.id === id ? { ...trigger, ...changes } : trigger
    ),
  })
}

export function deleteTrigger(id: string) {
  const { bench, editing } = behavior
  if (!bench) return
  if (editing === id) update({ editing: undefined })
  changeBench({ triggers: bench.triggers.filter((item) => item.id !== id) })
}

let codeTimer: ReturnType<typeof setTimeout> | undefined

// From now on the trigger is Verilog, starting with what the helper made.
export function writeByHand(id: string) {
  const { info, bench } = behavior
  const trigger = bench?.triggers.find((item) => item.id === id)
  if (!info || !bench || !trigger) return
  const clocks = clockNames(bench.triggers)
  changeTrigger(id, {
    code: triggerVerilog(trigger, clocks),
    ports: portsOf(trigger, clocks),
    error: undefined,
  })
  readCode(id)
}

// Back to the outputs from before.
export function returnToHelper(id: string) {
  changeTrigger(id, { code: undefined, ports: undefined, error: undefined })
}

export function setCode(id: string, code: string) {
  const { bench } = behavior
  if (!bench) return
  // The ports follow when the code was read.
  change({
    triggers: bench.triggers.map((trigger) =>
      trigger.id === id ? { ...trigger, code } : trigger
    ),
  })
  clearTimeout(codeTimer)
  codeTimer = setTimeout(() => readCode(id), 600)
}

async function readCode(id: string) {
  const { root, module } = behavior
  const find = () => behavior.bench?.triggers.find((item) => item.id === id)
  const code = find()?.code
  if (!root || !module || code === undefined) return
  const found = await filesApi
    .behaviorCode(root, code)
    .catch((reason) => ({ ports: [], error: errorMessage(reason), name: "" }))
  if (!isOpen(root, module) || find()?.code !== code) return
  changeTrigger(id, {
    error: found.error,
    ...(found.name && { name: found.name }),
    // While it has a mistake the connections stay.
    ...(!found.error && { ports: found.ports }),
  })
}

// An empty value is the module's own. Returns what is wrong with it.
export async function setParam(name: string, value: string) {
  const { root, module, bench } = behavior
  if (!root || !module || !bench) return
  const params = { ...bench.params, [name]: value }
  if (!value) delete params[name]
  try {
    const info = await filesApi.flowModule(root, module, params)
    if (!isOpen(root, module) || !behavior.bench) return
    if (info.error && !behavior.info?.error) return info.error
    const next = settled(info, { ...behavior.bench, params }, behavior.bench)
    update({ info })
    change(next)
  } catch (reason) {
    return errorMessage(reason)
  }
}

// Returns whether there is a new result.
export async function runBehavior() {
  const { root, module, bench } = behavior
  if (!root || !module || !bench || behavior.running) return false
  update({ running: module, error: undefined, notice: undefined })
  try {
    await flushBench()
    await filesApi.behaviorRun(root, module, bench)
    if (!isOpen(root, module)) return false
    const { result } = await loadResult(root, module)
    if (!isOpen(root, module)) return false
    update({ result })
    return true
  } catch (reason) {
    if (isOpen(root, module)) update({ error: errorMessage(reason) })
    return false
  } finally {
    update({ running: undefined })
  }
}

export async function stopBehavior() {
  const { root, running } = behavior
  if (root && running) {
    await filesApi.behaviorStop(root, running).catch(() => {})
  }
}

export function setCycle(cycle: number) {
  if (cycle !== behavior.cycle) update({ cycle })
}

export function setScope(scope?: string) {
  update({ scope })
}

export function viewOf(view: string | undefined): BehaviorView {
  return behaviorViews.find((item) => item === view) ?? "canvas"
}
