import { useSyncExternalStore } from "react"

// What is searched and chosen in the sidebar of Scheduling, per section. The page
// next to it shows the same.

export const planSections = [
  "workflows",
  "schedule",
  "status",
  "notes",
] as const
export type PlanSection = (typeof planSections)[number]

// What is dragged from the sidebar to the calendar.
export const STEP_DRAG_TYPE = "application/x-plan-step"

type View = { query: string; filter: string }

const all: View = { query: "", filter: "all" }
let views: Partial<Record<PlanSection, View>> = {}
const listeners = new Set<() => void>()

function update(next: typeof views) {
  views = next
  listeners.forEach((listener) => listener())
}

export function usePlanView(section: PlanSection) {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => views[section] ?? all
  )
}

export function changeView(section: PlanSection, changes: Partial<View>) {
  update({ ...views, [section]: { ...(views[section] ?? all), ...changes } })
}

export const resetViews = () => update({})
