import type { XYPosition } from "@xyflow/react"

// Shared by the app and server/plan.ts. A workflow is a flowchart: process steps
// with the data that flows between them. Each step has a registry, the list of what
// belongs to it, or is split up in a sub workflow: a flowchart of its own. Every
// step can have its own time in the calendar.

export const statuses = ["planned", "progress", "review", "done"] as const
export type Status = (typeof statuses)[number]

export const statusNames: Record<Status, string> = {
  planned: "Planned",
  progress: "In progress",
  review: "Review",
  done: "Done",
}

// Something in the registry of a step, for example its program counter.
export type Item = {
  id: string
  name: string
  module?: string // the Verilog module that it is
  status: Status
}

export type Workflow = {
  id: string
  name: string // of a sub workflow it's the name of the step
  parent?: string // the step that a sub workflow splits up
}

export type Step = {
  id: string
  workflow: string // the id of the one that it's in
  name: string
  position: XYPosition
  description: string
  items: Item[]
  // Days, as 2026-12-16. Both or none.
  start?: string
  due?: string
  // Follows from the registry or the sub workflow, only chosen when that's empty.
  status: Status
  doneAt?: string
  // Filled in when it's done.
  result: string
  obstacles: string
}

export type DataFlow = {
  id: string
  source: string
  target: string
  label?: string // what flows there
}

// Of the whole project, written on the PDSE page when it's finished.
export type Evaluation = { result: string; obstacles: string; next: string }

export type Plan = {
  workflows: Workflow[]
  steps: Step[]
  flows: DataFlow[]
  evaluation?: Evaluation
}

// Also for a step, which has no `next`.
export const isEvaluated = (evaluation: Partial<Evaluation> = {}) =>
  [evaluation.result, evaluation.obstacles, evaluation.next].some((text) =>
    text?.trim()
  )

// Every project has this one.
const mainWorkflow: Workflow = { id: "main", name: "main-workflow" }
export const isMain = ({ id }: Workflow) => id === mainWorkflow.id

// Also for a plan from before there could be more than one workflow.
export function completePlan({
  workflows = [],
  steps = [],
  flows = [],
  evaluation,
}: Partial<Plan>): Plan {
  const all = workflows.some(isMain) ? workflows : [mainWorkflow, ...workflows]
  return settled({
    workflows: all,
    steps: steps.map((step) =>
      all.some(({ id }) => id === step.workflow)
        ? step
        : { ...step, workflow: mainWorkflow.id }
    ),
    flows,
    ...(evaluation && { evaluation }),
  })
}

export const subOf = ({ workflows }: Plan, { id }: Step) =>
  workflows.find(({ parent }) => parent === id)

export const stepsIn = ({ steps }: Plan, { id }: Workflow) =>
  steps.filter(({ workflow }) => workflow === id)

// From the outermost workflow to this one.
export function pathOf(plan: Plan, workflow: Workflow): Workflow[] {
  const path = [workflow]
  for (;;) {
    const step = plan.steps.find(({ id }) => id === path[0].parent)
    const outer = plan.workflows.find(({ id }) => id === step?.workflow)
    if (!outer || path.includes(outer)) return path
    path.unshift(outer)
  }
}

export const nameOf = ({ steps }: Plan, { name, parent }: Workflow) =>
  steps.find(({ id }) => id === parent)?.name ?? name

// What is open under Workflows: a workflow, or one with a step of it.
export function shownWorkflow({ workflows, steps }: Plan, open?: string) {
  const step = steps.find(({ id }) => id === open)
  const wanted = step?.workflow ?? open
  const workflow =
    workflows.find(({ id }) => id === wanted) ??
    workflows.find(isMain) ??
    mainWorkflow
  return { workflow, step }
}

const DAY = 24 * 60 * 60 * 1000

// Here, not in UTC: at 1 in the morning that is still yesterday.
export function today() {
  const now = new Date()
  const part = (value: number) => String(value).padStart(2, "0")
  return `${now.getFullYear()}-${part(now.getMonth() + 1)}-${part(now.getDate())}`
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY)

export const addDays = (day: string, count: number) =>
  new Date(Date.parse(day) + count * DAY).toISOString().slice(0, 10)

const daysText = (days: number) => `${days} day${days === 1 ? "" : "s"}`

export function dayText(day: string) {
  const isThisYear = day.slice(0, 4) === today().slice(0, 4)
  return new Date(Date.parse(day)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(!isThisYear && { year: "numeric" }),
    timeZone: "UTC",
  })
}

export function scheduleText({ start, due }: Pick<Step, "start" | "due">) {
  if (!start || !due) return "Not scheduled"
  return start === due ? dayText(due) : `${dayText(start)} – ${dayText(due)}`
}

export const isScheduled = ({ start, due }: Step) => !!start && !!due

export const isLate = ({ status, due }: Step) =>
  status !== "done" && !!due && due < today()

// How it goes compared with the schedule.
export function timingText({ status, due, doneAt }: Step) {
  if (!due) return
  if (status === "done") {
    if (!doneAt) return
    const days = daysBetween(due, doneAt)
    if (!days) return "On time"
    return days > 0 ? `${daysText(days)} late` : `${daysText(-days)} early`
  }
  const days = daysBetween(today(), due)
  if (!days) return "Due today"
  return days > 0 ? `${daysText(days)} left` : `${daysText(-days)} late`
}

// What a step is made of: the steps of its sub workflow, or its registry.
export function partsOf(
  plan: Plan,
  step: Step
): { id: string; name: string; status: Status }[] {
  const sub = subOf(plan, step)
  return sub ? stepsIn(plan, sub) : step.items
}

export function progressOf(plan: Plan, step: Step) {
  const parts = partsOf(plan, step)
  const done = parts.filter(({ status }) => status === "done").length
  return { done, total: parts.length }
}

export function progressText(plan: Plan, step: Step) {
  const { done, total } = progressOf(plan, step)
  return total ? `${done} of ${total} done` : ""
}

function statusOf(parts: { status: Status }[], chosen: Status): Status {
  if (!parts.length) return chosen
  const are = (...wanted: Status[]) =>
    parts.every(({ status }) => wanted.includes(status))
  if (are("done")) return "done"
  if (are("planned")) return "planned"
  return are("review", "done") ? "review" : "progress"
}

// Gives every step the status of its parts. One that is done gets the day of today,
// until something in it is opened again.
export function settled(plan: Plan): Plan {
  const inside = new Map<string, Step[]>()
  for (const { id, parent } of plan.workflows) {
    if (parent) inside.set(parent, stepsIn(plan, { id, name: "" }))
  }
  const ready = new Map<string, Step>()
  function settle(step: Step): Step {
    const known = ready.get(step.id)
    if (known) return known
    ready.set(step.id, step)
    const parts = inside.get(step.id)?.map(settle) ?? step.items
    const status = statusOf(parts, step.status)
    const doneAt = status === "done" ? (step.doneAt ?? today()) : undefined
    if (status === step.status && doneAt === step.doneAt) return step
    const next = { ...step, status, doneAt }
    ready.set(step.id, next)
    return next
  }
  return { ...plan, steps: plan.steps.map(settle) }
}

// The one that is open, or the first one when none is.
export const shownStep = ({ steps }: Plan, open?: string) =>
  steps.find(({ id }) => id === open) ?? steps.at(0)

// Data can flow back, so only the same line twice is refused.
export const hasFlow = ({ flows }: Plan, source: string, target: string) =>
  flows.some((flow) => flow.source === source && flow.target === target)

// What the Status section can show: the workflow compared with the calendar.
export const statusFilters: {
  id: string
  name: string
  description: string
  has: (step: Step) => boolean
}[] = [
  {
    id: "all",
    name: "All steps",
    description: "Everything in the workflow",
    has: () => true,
  },
  {
    id: "unscheduled",
    name: "Not scheduled",
    description: "In the workflow, but not in the calendar",
    has: (step) => !isScheduled(step),
  },
  {
    id: "late",
    name: "Late",
    description: "Not done, and past the last day",
    has: isLate,
  },
  {
    id: "planned",
    name: statusNames.planned,
    description: "Not started yet",
    has: ({ status }) => status === "planned",
  },
  {
    id: "progress",
    name: statusNames.progress,
    description: "Some of its parts are being made",
    has: ({ status }) => status === "progress",
  },
  {
    id: "review",
    name: statusNames.review,
    description: "Made, has to be checked",
    has: ({ status }) => status === "review",
  },
  {
    id: "done",
    name: statusNames.done,
    description: "Finished, with an evaluation",
    has: ({ status }) => status === "done",
  },
]

export function summaryOf({ steps }: Plan) {
  return {
    total: steps.length,
    scheduled: steps.filter(isScheduled).length,
    done: steps.filter(({ status }) => status === "done").length,
    late: steps.filter(isLate).length,
  }
}

// How a plan was saved before: blocks that were about one module, with tasks.
export type OldPlan = {
  blocks: {
    id: string
    name: string
    position: XYPosition
    module?: string
    status: Status
    start?: string
    due?: string
    doneAt?: string
    tasks: { id: string; text: string; done: boolean }[]
    notes: string
    result: string
    obstacles: string
  }[]
  edges: { id: string; source: string; target: string }[]
}

// The module and the tasks of a block become the registry of its step.
export function fromOldPlan({ blocks, edges }: OldPlan): Plan {
  return completePlan({
    steps: blocks.map(({ module, tasks, notes, start, due, ...block }) => {
      const items: Item[] = tasks.map(({ id, text, done }) => ({
        id,
        name: text,
        status: done ? "done" : "planned",
      }))
      if (module) {
        const { id, status } = block
        items.unshift({ id: `${id}-module`, name: module, module, status })
      }
      return {
        ...block,
        workflow: mainWorkflow.id,
        description: notes,
        items,
        start: start ?? due,
        due: due ?? start,
      }
    }),
    flows: edges,
  })
}
