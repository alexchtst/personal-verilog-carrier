import { useSyncExternalStore } from "react"
import type {
  EdgeChangeset,
  Node,
  NodeChangeset,
  XYPosition,
} from "@xyflow/react"

import { errorMessage, filesApi } from "@/lib/project/files-api"
import { keepApart } from "@/lib/flow/flow-layout"
import {
  completePlan,
  hasFlow,
  settled,
  stepsIn,
  subOf,
  type Evaluation,
  type Item,
  type Plan,
  type Step,
  type Workflow,
} from "@/lib/scheduling/plan"

// The plan of the project that is open. Saved by itself in plan/plan.json.

export type StepNode = Node<{ step: Step }, "step">

type State = {
  root?: string
  plan?: Plan
  // What React Flow needs to know about the steps, not saved.
  measured: Record<string, StepNode["measured"]>
  selectedFlows: string[]
  error?: string
  saveError?: string
  notice?: string
  dragged?: string // the step that is dragged from the sidebar to the calendar
}

const SAVE_DELAY = 400
const STEP_WIDTH = 208
const STEP_HEIGHT = 100 // when it isn't measured yet
const GAP = 28
const FLOW_GAP = 104 // between two steps, with room for what flows there

let state: State = { measured: {}, selectedFlows: [] }
let timer: ReturnType<typeof setTimeout> | undefined
let saving = Promise.resolve()
const listeners = new Set<() => void>()

function update(changes: Partial<State>) {
  state = { ...state, ...changes }
  listeners.forEach((listener) => listener())
}

export function usePlan() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => state
  )
}

// Saves now instead of after the delay.
export function flushPlan() {
  if (!timer) return saving
  clearTimeout(timer)
  timer = undefined
  const { root, plan } = state
  if (!root || !plan) return saving
  // One after the other, so that an older version never ends up last.
  saving = saving.then(async () => {
    try {
      await filesApi.planSave(root, plan)
      if (state.saveError) update({ saveError: undefined })
    } catch (reason) {
      update({ saveError: errorMessage(reason) })
    }
  })
  return saving
}

function change(changes: Partial<Plan>) {
  if (!state.plan) return
  update({ plan: settled({ ...state.plan, ...changes }), notice: undefined })
  clearTimeout(timer)
  timer = setTimeout(flushPlan, SAVE_DELAY)
}

export async function openPlan(root: string) {
  await flushPlan()
  if (state.root !== root) {
    state = { measured: {}, selectedFlows: [] }
    update({ root })
  }
  try {
    const { plan } = await filesApi.plan(root)
    // Not over a change that was made in the meantime.
    if (state.root !== root || timer) return
    update({ plan: plan ?? completePlan({}), error: undefined })
  } catch (reason) {
    if (state.root === root) {
      update({ plan: undefined, error: errorMessage(reason) })
    }
  }
}

export const showNotice = (notice?: string) => update({ notice })
export const setDragged = (dragged?: string) => update({ dragged })

export function changeStep(id: string, changes: Partial<Step>) {
  if (!state.plan) return
  change({
    steps: state.plan.steps.map((step) =>
      step.id === id ? { ...step, ...changes } : step
    ),
  })
}

export function changeEvaluation(changes: Partial<Evaluation>) {
  const old = state.plan?.evaluation
  change({
    evaluation: { result: "", obstacles: "", next: "", ...old, ...changes },
  })
}

export function changeItem(id: string, item: string, changes: Partial<Item>) {
  const step = state.plan?.steps.find((other) => other.id === id)
  if (!step) return
  changeStep(id, {
    items: step.items.map((other) =>
      other.id === item ? { ...other, ...changes } : other
    ),
  })
}

// Set by the canvas: the middle of what is visible.
let visibleCenter: () => XYPosition = () => ({ x: 0, y: 0 })
export function setVisibleCenter(getCenter: () => XYPosition) {
  visibleCenter = getCenter
}

// Returns its id.
export function addWorkflow() {
  const { plan } = state
  if (!plan) return
  const names = plan.workflows.map(({ name }) => name)
  let number = names.length + 1
  while (names.includes(`workflow-${number}`)) number++
  const id = crypto.randomUUID()
  const workflow = { id, name: `workflow-${number}` }
  change({ workflows: [...plan.workflows, workflow] })
  return id
}

export function renameWorkflow(id: string, name: string) {
  if (!state.plan) return
  change({
    workflows: state.plan.workflows.map((workflow) =>
      workflow.id === id ? { ...workflow, name } : workflow
    ),
  })
}

// Without these steps, what is in their sub workflows and the lines between them.
function withoutSteps(plan: Plan, ids: string[]): Plan {
  const gone = new Set(ids)
  const workflows = new Set<string>()
  for (const id of gone) {
    for (const workflow of plan.workflows) {
      if (workflow.parent !== id) continue
      workflows.add(workflow.id)
      for (const step of stepsIn(plan, workflow)) gone.add(step.id)
    }
  }
  return {
    workflows: plan.workflows.filter(({ id }) => !workflows.has(id)),
    steps: plan.steps.filter(({ id }) => !gone.has(id)),
    flows: plan.flows.filter(
      ({ source, target }) => !gone.has(source) && !gone.has(target)
    ),
  }
}

// With all of its steps.
export function deleteWorkflow(workflow: Workflow) {
  const { plan } = state
  if (!plan) return
  const ids = stepsIn(plan, workflow).map(({ id }) => id)
  const left = withoutSteps(plan, ids)
  change({
    ...left,
    workflows: left.workflows.filter(({ id }) => id !== workflow.id),
  })
}

export function deleteStep(id: string) {
  if (state.plan) change(withoutSteps(state.plan, [id]))
}

// Where a new step goes: to the right of the last one, as the next step.
function freePlace(plan: Plan, workflow: Workflow): XYPosition {
  const others = stepsIn(plan, workflow)
  const last = others.at(-1)
  const { x, y: top } = last
    ? { x: last.position.x + STEP_WIDTH + FLOW_GAP, y: last.position.y }
    : visibleCenter()
  let y = top
  const heightOf = (id: string) => state.measured[id]?.height ?? STEP_HEIGHT
  // Below what is already there instead of on top of it.
  const isInTheWay = ({ id, position: at }: Step) =>
    Math.abs(at.x - x) < STEP_WIDTH + GAP &&
    y < at.y + heightOf(id) + GAP &&
    at.y < y + STEP_HEIGHT + GAP
  for (
    let other = others.find(isInTheWay);
    other;
    other = others.find(isInTheWay)
  ) {
    y = other.position.y + heightOf(other.id) + GAP
  }
  return { x, y }
}

// What is filled in for a step before it's saved.
export type StepDraft = {
  name: string
  description: string
  items: Item[]
  isSub: boolean
  // The lines that are kept, with what flows there.
  flows: { id: string; label?: string }[]
}

// Everything in a sub workflow as one list, for when it's a registry again.
function itemsIn(plan: Plan, workflow: Workflow): Item[] {
  return stepsIn(plan, workflow).flatMap((step): Item[] => {
    const sub = subOf(plan, step)
    const items = sub ? itemsIn(plan, sub) : step.items
    const { id, name, status } = step
    return items.length ? items : [{ id, name, status }]
  })
}

// A new step without an id. Returns its id.
export function saveStep(workflow: Workflow, draft: StepDraft, id?: string) {
  let { plan } = state
  if (!plan) return
  const { name, description, isSub } = draft
  let { items } = draft
  const old = plan.steps.find((step) => step.id === id)
  const step: Step = {
    ...(old ?? {
      id: crypto.randomUUID(),
      workflow: workflow.id,
      position: freePlace(plan, workflow),
      status: "planned",
      result: "",
      obstacles: "",
    }),
    name,
    description,
    items,
  }
  const sub = old && subOf(plan, old)
  const added: Step[] = []
  if (sub && !isSub) {
    items = itemsIn(plan, sub)
    plan = withoutSteps(
      plan,
      stepsIn(plan, sub).map((inside) => inside.id)
    )
    plan = {
      ...plan,
      workflows: plan.workflows.filter((other) => other.id !== sub.id),
    }
  } else if (!sub && isSub) {
    // What was in the registry becomes the first steps.
    const own = { id: crypto.randomUUID(), name, parent: step.id }
    plan = { ...plan, workflows: [...plan.workflows, own] }
    added.push(
      ...items.map((item, index) => ({
        id: crypto.randomUUID(),
        workflow: own.id,
        name: item.name,
        position: { x: index * (STEP_WIDTH + FLOW_GAP), y: 0 },
        description: "",
        items: item.module ? [item] : [],
        status: item.status,
        result: "",
        obstacles: "",
      }))
    )
    items = []
  }
  const saved = { ...step, items }
  const flows = new Map(draft.flows.map((flow) => [flow.id, flow]))
  change({
    workflows: plan.workflows,
    steps: [
      ...(old
        ? plan.steps.map((other) => (other.id === step.id ? saved : other))
        : [...plan.steps, saved]),
      ...added,
    ],
    flows: plan.flows.flatMap((flow) => {
      if (flow.source !== step.id && flow.target !== step.id) return [flow]
      const kept = flows.get(flow.id)
      return kept ? [{ ...flow, label: kept.label?.trim() || undefined }] : []
    }),
  })
  return step.id
}

export function connectSteps(source: string, target: string) {
  const { plan } = state
  if (!plan || hasFlow(plan, source, target)) return
  const id = crypto.randomUUID()
  change({ flows: [...plan.flows, { id, source, target }] })
}

// Steps hold too much work to lose with the Delete key, so that's in the menu.
export function nodesOf(
  { plan, measured }: Pick<State, "plan" | "measured">,
  selected?: string
): StepNode[] {
  return (plan?.steps ?? []).map((step) => ({
    id: step.id,
    type: "step",
    position: step.position,
    measured: measured[step.id],
    selected: step.id === selected,
    deletable: false,
    data: { step },
  }))
}

export function changeNodes(changes: NodeChangeset<StepNode>) {
  const { plan } = state
  if (!plan) return
  const before = nodesOf(state)
  const nodes = new Map(
    keepApart(before, changes.applyTo(before)).map((node) => [node.id, node])
  )
  update({
    measured: Object.fromEntries(
      [...nodes.values()].map(({ id, measured }) => [id, measured])
    ),
  })
  let isMoved = false
  const steps = plan.steps.map((step) => {
    const position = nodes.get(step.id)?.position ?? step.position
    const { x, y } = step.position
    if (position.x === x && position.y === y) return step
    isMoved = true
    return { ...step, position }
  })
  if (isMoved) change({ steps })
}

export function changeEdges(changes: EdgeChangeset) {
  const { plan, selectedFlows } = state
  if (!plan) return
  const edges = changes.applyTo(
    plan.flows.map(({ id, source, target }) => ({
      id,
      source,
      target,
      selected: selectedFlows.includes(id),
    }))
  )
  update({
    selectedFlows: edges.flatMap(({ id, selected }) => (selected ? [id] : [])),
  })
  if (edges.length === plan.flows.length) return
  const left = new Set(edges.map(({ id }) => id))
  change({ flows: plan.flows.filter(({ id }) => left.has(id)) })
}
