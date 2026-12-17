import {
  EmptyText,
  OverviewList,
  OverviewPage,
} from "@/components/overview/overview-list"
import { NoteRow, StepRow } from "@/components/overview/overview-rows"
import type { NoteKind } from "@/lib/notes/note-places"
import { useOverview, type ProjectNote } from "@/lib/overview/overview"
import { dayText } from "@/lib/scheduling/plan"

const kindOrder: NoteKind[] = ["warning", "important", "note", "info"]
const isUrgent = ({ note }: ProjectNote) =>
  note.kind === "warning" || note.kind === "important"

// What needs attention in the ongoing projects: warnings first, then the steps in
// the calendar with the nearest deadline, then the other notes.
export function HomePage() {
  const overview = useOverview()
  const ongoing = overview?.filter(({ project }) => !project.done) ?? []
  const errors = ongoing.flatMap(({ errors }) => errors)
  const notes = ongoing
    .flatMap(({ notes }) => notes)
    .sort(
      (a, b) =>
        kindOrder.indexOf(a.note.kind) - kindOrder.indexOf(b.note.kind) ||
        b.note.updatedAt.localeCompare(a.note.updatedAt)
    )
  const deadlines = ongoing
    .flatMap(({ project, plan }) =>
      (plan?.steps ?? []).flatMap((step) =>
        step.due && step.status !== "done"
          ? [{ project: project.id, step, due: step.due }]
          : []
      )
    )
    .sort((a, b) => a.due.localeCompare(b.due))

  return (
    <OverviewPage title="Home" errors={errors}>
      <OverviewList title="Warnings">
        {notes.filter(isUrgent).map((item) => (
          <NoteRow key={item.note.id} {...item} />
        ))}
      </OverviewList>
      <OverviewList title="Nearest deadlines">
        {deadlines.map(({ project, step, due }) => (
          <StepRow
            key={project + step.id}
            project={project}
            step={step}
            section="schedule"
            detail={project}
            day={dayText(due)}
          />
        ))}
      </OverviewList>
      <OverviewList title="Other notes">
        {notes
          .filter((item) => !isUrgent(item))
          .map((item) => (
            <NoteRow key={item.note.id} {...item} />
          ))}
      </OverviewList>
      {!notes.length && !deadlines.length && !errors.length && (
        <EmptyText>
          {overview
            ? "Nothing here yet. The line notes of your projects and the steps in their calendar show up here."
            : "Loading…"}
        </EmptyText>
      )}
    </OverviewPage>
  )
}
