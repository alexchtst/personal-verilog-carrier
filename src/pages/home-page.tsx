import {
  EmptyText,
  OverviewList,
  OverviewPage,
} from "@/components/overview/overview-list"
import { NoteRow } from "@/components/overview/overview-rows"
import type { NoteKind } from "@/lib/notes/note-places"
import { useOverview, type ProjectNote } from "@/lib/overview/overview"

const kindOrder: NoteKind[] = ["warning", "important", "note", "info"]
const isUrgent = ({ note }: ProjectNote) =>
  note.kind === "warning" || note.kind === "important"

// What needs attention in the ongoing projects: warnings first, then the other
// notes.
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

  return (
    <OverviewPage title="Home" errors={errors}>
      <OverviewList title="Warnings">
        {notes.filter(isUrgent).map((item) => (
          <NoteRow key={item.note.id} {...item} />
        ))}
      </OverviewList>
      <OverviewList title="Other notes">
        {notes
          .filter((item) => !isUrgent(item))
          .map((item) => (
            <NoteRow key={item.note.id} {...item} />
          ))}
      </OverviewList>
      {!notes.length && !errors.length && (
        <EmptyText>
          {overview
            ? "Nothing here yet. The line notes of your projects show up here."
            : "Loading…"}
        </EmptyText>
      )}
    </OverviewPage>
  )
}
