import { useSyncExternalStore } from "react"

// How the recorded values of a module or design are shown: which signals, in which
// order and how many cycles. Kept in this browser, also for the next runs.

export type TableView = {
  order: string[] // labels of signals, empty for the order of the code
  hidden: string[]
  cycles: number // columns in the table
  speed: number // cycles per second when it plays
  pinned: string[] // above the other waves
  groups: WaveGroup[] // of waves, below the pinned ones
}
export type WaveGroup = { name: string; labels: string[]; closed?: boolean }

export const MAX_COLUMNS = 1000
const STORAGE_KEY = "table-views"
const standard: TableView = {
  order: [],
  hidden: [],
  cycles: 8,
  speed: 5,
  pinned: [],
  groups: [],
}

function load(): Record<string, TableView> {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")
    return Object.fromEntries(
      Object.entries(saved).map(([key, view]) => [
        key,
        { ...standard, ...(view as Partial<TableView>) },
      ])
    )
  } catch {
    return {}
  }
}

let views = load()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())

// Keep other open tabs in sync.
window.addEventListener("storage", (event) => {
  if (event.key !== STORAGE_KEY && event.key !== null) return
  views = load()
  emit()
})

export function changeView(key: string, changes: Partial<TableView>) {
  views = { ...views, [key]: { ...(views[key] ?? standard), ...changes } }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(views))
  } catch {
    // Full: then it's only for as long as the page is open.
  }
  emit()
}

export function useTableView(key: string) {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => views[key] ?? standard
  )
}

// The chosen order. A signal that isn't in it comes after the one that it follows
// in the code.
export function arrange<T extends { label: string }>(
  items: T[],
  order: string[]
) {
  if (!order.length) return items
  const known = new Set(order)
  const byLabel = new Map(items.map((item) => [item.label, item]))
  const first: T[] = []
  const after = new Map<string, T[]>()
  let group = first
  for (const item of items) {
    if (known.has(item.label)) after.set(item.label, (group = []))
    else group.push(item)
  }
  return [
    ...first,
    ...order.flatMap((label) => {
      const item = byLabel.get(label)
      return item ? [item, ...(after.get(label) ?? [])] : []
    }),
  ]
}

// Puts a new order of some signals in the places that they have in the whole one.
export function mergeOrder(order: string[], changed: string[]) {
  const known = new Set(order)
  const isChanged = new Set(changed)
  const next = changed.values()
  return [...order, ...changed.filter((label) => !known.has(label))].map(
    (label) => (isChanged.has(label) ? next.next().value! : label)
  )
}

// Where a wave is in the list: pinned, in a group, or with the others.
export type Section = "pinned" | "rest" | number

export function moveWaves(
  view: TableView,
  labels: string[],
  to: Section,
  rest: string[], // the waves that aren't in a group or pinned, as they are shown
  before?: string // at the end without it
): Partial<TableView> {
  const isMoved = new Set(labels)
  const without = (list: string[]) =>
    list.filter((label) => !isMoved.has(label))
  function insert(list: string[]) {
    const others = without(list)
    const at = before === undefined ? -1 : others.indexOf(before)
    return others.toSpliced(at < 0 ? others.length : at, 0, ...labels)
  }
  const pinned = to === "pinned" ? insert(view.pinned) : without(view.pinned)
  const groups = view.groups.map((group, index) => ({
    ...group,
    labels: to === index ? insert(group.labels) : without(group.labels),
  }))
  if (to !== "rest") return { pinned, groups }
  if (before === undefined) return { pinned, groups }
  return { pinned, groups, order: mergeOrder(view.order, insert(rest)) }
}
