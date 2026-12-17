import * as React from "react"
import { Link, useParams } from "@tanstack/react-router"
import { cn } from "cn"

import {
  EmptyText,
  OverviewList,
  OverviewPage,
} from "@/components/overview/overview-list"
import {
  EvaluationText,
  ProjectRow,
  StepRow,
} from "@/components/overview/overview-rows"
import {
  DayInput,
  Field,
  Group,
  TextArea,
} from "@/components/scheduling/plan-panel"
import { buttonVariants } from "@/components/ui/button"
import { placeOfStep, useOverview } from "@/lib/overview/overview"
import { setProjectDoneAt, useEntries, type Entry } from "@/lib/project/entries"
import {
  dayText,
  isEvaluated,
  scheduleText,
  timingText,
  type Plan,
} from "@/lib/scheduling/plan"
import {
  changeEvaluation,
  flushPlan,
  openPlan,
  usePlan,
} from "@/lib/scheduling/plan-store"
import { NotFoundPage } from "@/pages/not-found-page"

// Project Done and Status Evaluation: how every project goes, and for one of them
// the report. A finished project gets an evaluation as a whole.
export function PdsePage() {
  const { project: id } = useParams({ strict: false })
  const project = useEntries("projects").find((item) => item.id === id)
  if (!id) return <ProjectList />
  if (!project) return <NotFoundPage />
  return <Report key={project.id + project.rootFolder} project={project} />
}

const isLateOrWas = (step: Plan["steps"][number]) =>
  !!timingText(step)?.endsWith("late")

function countsOf(plan?: Plan) {
  const steps = plan?.steps ?? []
  const done = steps.filter(({ status }) => status === "done")
  return {
    total: steps.length,
    done: done.length,
    // Steps without a day in the calendar are neither of these.
    late: steps.filter(isLateOrWas).length,
    onTime: done.filter((step) => timingText(step) && !isLateOrWas(step))
      .length,
  }
}

function progressOfSteps(plan?: Plan) {
  const { total, done } = countsOf(plan)
  return total ? `${done} of ${total} steps done` : "No steps"
}

function ProjectList() {
  const overview = useOverview()
  const errors = overview?.flatMap(({ errors }) => errors) ?? []

  const rows = (isDone: boolean) =>
    (overview ?? [])
      .filter(({ project }) => !!project.done === isDone)
      .sort((a, b) =>
        (b.project.doneAt ?? "").localeCompare(a.project.doneAt ?? "")
      )
      .map(({ project, plan, errors }) => (
        <ProjectRow
          key={project.id}
          project={project.id}
          detail={errors.length ? "Couldn't be read" : detailOf(project, plan)}
          progress={
            project.rootFolder && !errors.length ? progressOfSteps(plan) : ""
          }
          late={countsOf(plan).late}
        />
      ))

  return (
    <OverviewPage
      title="Project Done and Status Evaluation"
      description="How your projects go. Open one for its report, and for its evaluation when it's finished."
      errors={errors}
    >
      <OverviewList title="Finished projects">{rows(true)}</OverviewList>
      <OverviewList title="Ongoing projects">{rows(false)}</OverviewList>
      {!overview?.length && (
        <EmptyText>{overview ? "No projects yet." : "Loading…"}</EmptyText>
      )}
    </OverviewPage>
  )
}

function detailOf(project: Entry, plan?: Plan) {
  if (!project.rootFolder) return "No root project"
  if (!project.done) return plannedText(plan)
  return [
    project.doneAt && `Done on ${dayText(project.doneAt)}`,
    isEvaluated(plan?.evaluation) ? "Evaluated" : "Not evaluated yet",
  ]
    .filter(Boolean)
    .join(", ")
}

// From the first day in the calendar to the last one.
function plannedText(plan?: Plan) {
  const days = (plan?.steps ?? []).flatMap(({ start, due }) =>
    start && due ? [start, due] : []
  )
  days.sort()
  return scheduleText({ start: days.at(0), due: days.at(-1) })
}

function Report({ project }: { project: Entry }) {
  const state = usePlan()
  const { id, name, rootFolder: root, done, doneAt } = project
  const plan = state.root === root ? state.plan : undefined
  const error = state.root === root ? state.error : undefined

  React.useEffect(() => {
    if (root) openPlan(root)
    return () => {
      flushPlan()
    }
  }, [root])

  // Finished projects aren't in the sidebar, so this is the way to them.
  const action = (
    <Link
      to="/project/$id"
      params={{ id }}
      className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
    >
      Open Project
    </Link>
  )

  if (!root || !plan) {
    return (
      <OverviewPage title={name} errors={error ? [error] : []} action={action}>
        {!error && (
          <EmptyText>
            {root
              ? "Loading…"
              : "Set a root project first, under Options on the project's page."}
          </EmptyText>
        )}
      </OverviewPage>
    )
  }

  const { onTime, late } = countsOf(plan)
  const { result = "", obstacles = "", next = "" } = plan.evaluation ?? {}
  const steps = [...plan.steps].sort((a, b) =>
    (a.due ?? "9").localeCompare(b.due ?? "9")
  )
  const facts = [
    ["Status", done ? "Finished" : "Ongoing"],
    ["Steps", progressOfSteps(plan)],
    ["Planned", plannedText(plan)],
    ["On time", String(onTime)],
    ["Late", String(late)],
  ]

  return (
    <OverviewPage title={name} errors={[]} action={action}>
      <dl className="flex flex-wrap gap-x-8 gap-y-4 rounded-xl border p-4 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="grid gap-0.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      {done ? (
        <section
          aria-label="Evaluation"
          className="grid gap-4 rounded-xl border p-6"
        >
          <Group title="Evaluation">
            <Field label="Done on">
              <DayInput
                value={doneAt}
                onChange={(day) => day && setProjectDoneAt(id, day)}
              />
            </Field>
            <Field label="Result">
              <TextArea
                value={result}
                placeholder="What works now, and how you know"
                onChange={(result) => changeEvaluation({ result })}
              />
            </Field>
            <Field label="Obstacles">
              <TextArea
                value={obstacles}
                placeholder="What went wrong or took longer, and why"
                onChange={(obstacles) => changeEvaluation({ obstacles })}
              />
            </Field>
            <Field label="Next time">
              <TextArea
                value={next}
                placeholder="What you would do differently in the next project"
                onChange={(next) => changeEvaluation({ next })}
              />
            </Field>
          </Group>
          {state.saveError ? (
            <p role="alert" className="text-sm text-destructive">
              Not saved: {state.saveError}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Saved automatically in plan/plan.json
            </p>
          )}
        </section>
      ) : (
        <EmptyText>
          The evaluation of the project comes when it's finished: choose Mark as
          Done in the ⋮ menu on the project's page.
        </EmptyText>
      )}

      <OverviewList title="Steps">
        {steps.map((step) => (
          <StepRow
            key={step.id}
            project={id}
            step={step}
            section="status"
            detail={placeOfStep(plan, step)}
            day={scheduleText(step)}
          >
            {step.status === "done" && <EvaluationText step={step} />}
          </StepRow>
        ))}
      </OverviewList>
      {!steps.length && (
        <EmptyText>
          There are no process steps in this project. They're made under
          Scheduling, in Workflows.
        </EmptyText>
      )}
    </OverviewPage>
  )
}
