import {
  EmptyText,
  OverviewList,
  OverviewPage,
} from "@/components/overview/overview-list"
import { NoteRow } from "@/components/overview/overview-rows"
import { useOverview } from "@/lib/overview/overview"

// The line notes of the kind Important, of every project. Finished projects come
// last: what was important there can still be.
export function ImportantNotesPage() {
  const overview = useOverview()
  const projects = (overview ?? [])
    .map(({ project, notes }) => ({
      project,
      notes: notes
        .filter(({ note }) => note.kind === "important")
        .sort(
          (a, b) => a.path.localeCompare(b.path) || a.note.from - b.note.from
        ),
    }))
    .sort((a, b) => Number(!!a.project.done) - Number(!!b.project.done))
  const errors = overview?.flatMap(({ errors }) => errors) ?? []

  return (
    <OverviewPage
      title="Important Notes"
      description="Every note next to your code with the kind Important."
      errors={errors}
    >
      {projects.map(({ project, notes }) => (
        <OverviewList
          key={project.id}
          title={project.done ? `${project.name}, finished` : project.name}
        >
          {notes.map((item) => (
            <NoteRow key={item.note.id} {...item} isFull />
          ))}
        </OverviewList>
      ))}
      {projects.every(({ notes }) => !notes.length) && (
        <EmptyText>
          {overview
            ? "No important notes yet. Click beside a line number in the editor to add a note, and choose Important."
            : "Loading…"}
        </EmptyText>
      )}
    </OverviewPage>
  )
}
