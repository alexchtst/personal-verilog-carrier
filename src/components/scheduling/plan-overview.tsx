import { cn } from "cn"

import { StepDot } from "@/components/scheduling/plan-status"
import { usePlanPage } from "@/hooks/use-plan-page"
import {
  nameOf,
  partsOf,
  progressText,
  scheduleText,
  shownStep,
  statusFilters,
  statusNames,
  timingText,
  type Plan,
} from "@/lib/scheduling/plan"
import { usePlanView } from "@/lib/scheduling/plan-view"

// The right card of Status: every step of the workflow next to its time in the
// calendar and how far it is. The sidebar chooses which ones.
export function PlanOverview({ plan }: { plan: Plan }) {
  const { open, openStep } = usePlanPage()
  const { query, filter } = usePlanView("status")
  const { has } =
    statusFilters.find(({ id }) => id === filter) ?? statusFilters[0]
  const search = query.trim().toLowerCase()
  const shown = shownStep(plan, open)
  const steps = plan.steps.filter(
    (step) =>
      has(step) &&
      [step.name, ...partsOf(plan, step).map(({ name }) => name)]
        .join(" ")
        .toLowerCase()
        .includes(search)
  )

  return (
    <div className="min-w-0 flex-1 overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 z-10 bg-muted text-left text-xs">
          <tr>
            <th className="w-full px-3 py-1.5 font-medium">Workflow</th>
            <th className="px-3 py-1.5 font-medium">Calendar</th>
            <th className="px-3 py-1.5 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {steps.map((step) => {
            const isShown = step.id === shown?.id
            const timing = timingText(step)
            const names = partsOf(plan, step)
              .map(({ name }) => name)
              .join(", ")
            const workflow =
              plan.workflows.length > 1 &&
              plan.workflows.find(({ id }) => id === step.workflow)
            return (
              <tr
                key={step.id}
                aria-current={isShown || undefined}
                className={cn(
                  "cursor-pointer border-b align-top hover:bg-muted/50",
                  isShown && "bg-muted/70"
                )}
                onClick={() => openStep(step.id)}
              >
                <td className="max-w-0 px-3 py-2">
                  <button
                    type="button"
                    title={step.name}
                    className="block w-full truncate rounded-sm text-left font-medium ring-ring outline-hidden focus-visible:ring-2"
                  >
                    {step.name}
                  </button>
                  <div
                    title={names}
                    className="truncate text-xs text-muted-foreground"
                  >
                    {workflow && `${nameOf(plan, workflow)}: `}
                    {names || "Nothing in it yet"}
                  </div>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {scheduleText(step)}
                  <div
                    className={cn(
                      "text-xs text-muted-foreground",
                      timing?.endsWith("late") && "text-destructive"
                    )}
                  >
                    {timing}
                  </div>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <span className="flex items-center gap-2">
                    <StepDot step={step} />
                    {statusNames[step.status]}
                  </span>
                  <div className="pl-4.5 text-xs text-muted-foreground">
                    {progressText(plan, step)}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {steps.length === 0 && (
        <p className="p-3 text-sm text-muted-foreground">No steps here.</p>
      )}
    </div>
  )
}
