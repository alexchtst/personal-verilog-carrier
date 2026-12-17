import {
  EmptyText,
  OverviewList,
  OverviewPage,
} from "@/components/overview/overview-list"
import { EvaluationText, StepRow } from "@/components/overview/overview-rows"
import { placeOfStep, useOverview } from "@/lib/overview/overview"
import { dayText, isEvaluated } from "@/lib/scheduling/plan"

// Every step that is done, of every project, with its evaluation. That's written in
// the Status section of Scheduling, where a click leads.
export function DoneEvaluationPage() {
  const overview = useOverview()
  const errors = overview?.flatMap(({ errors }) => errors) ?? []
  const steps = (overview ?? [])
    .flatMap(({ project, plan }) =>
      plan
        ? plan.steps
            .filter(({ status }) => status === "done")
            .map((step) => ({
              step,
              project: project.id,
              detail: `${project.name} · ${placeOfStep(plan, step)}`,
            }))
        : []
    )
    .sort((a, b) => (b.step.doneAt ?? "").localeCompare(a.step.doneAt ?? ""))

  const rows = (wanted: boolean) =>
    steps
      .filter(({ step }) => isEvaluated(step) === wanted)
      .map(({ step, project, detail }) => (
        <StepRow
          key={project + step.id}
          project={project}
          step={step}
          section="status"
          detail={detail}
          day={step.doneAt && dayText(step.doneAt)}
        >
          <EvaluationText step={step} />
        </StepRow>
      ))

  return (
    <OverviewPage
      title="Done Evaluation"
      description="Steps that are done, the latest first. Open one to write down its result and obstacles."
      errors={errors}
    >
      <OverviewList title="To evaluate">{rows(false)}</OverviewList>
      <OverviewList title="Evaluated">{rows(true)}</OverviewList>
      {!steps.length && (
        <EmptyText>
          {overview
            ? "No steps are done yet. Their status is set under Scheduling, in Status."
            : "Loading…"}
        </EmptyText>
      )}
    </OverviewPage>
  )
}
