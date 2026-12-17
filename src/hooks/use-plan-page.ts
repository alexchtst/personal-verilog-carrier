import { useNavigate, useParams } from "@tanstack/react-router"

import { planSections, type PlanSection } from "@/lib/scheduling/plan-view"

// Which section and which process step are open under Scheduling. That's in the URL,
// so other pages can link to it. The step stays the same in every section. Without a
// step it can be a workflow.
export function usePlanPage() {
  const navigate = useNavigate()
  const params = useParams({ strict: false })
  const { id = "", step: open } = params
  const section: PlanSection =
    planSections.find((item) => item === params.section) ?? "workflows"
  const openStep = (step?: string, to = section) =>
    navigate({
      to: "/project/$id/scheduling/{-$section}/{-$step}",
      params: { id, section: to, step },
      replace: to === section,
    })
  return { section, open, openStep }
}
