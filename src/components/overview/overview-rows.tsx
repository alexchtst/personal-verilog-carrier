import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"

import { NoteKindIcon } from "@/components/notes/note-kind"
import { loadNotes, setNotesVisible, setReveal } from "@/lib/notes/line-notes"
import { kindNames } from "@/lib/notes/note-places"
import type { ProjectNote } from "@/lib/overview/overview"
import { openFile } from "@/lib/project/open-files"

const rowClass =
  "flex w-full items-start gap-3 px-4 py-3 text-left text-sm ring-inset ring-ring outline-hidden hover:bg-muted/50 focus-visible:ring-2"

// Opens the code with the note next to it.
export function NoteRow({
  project,
  root,
  path,
  note,
  isFull = false,
}: ProjectNote & {
  isFull?: boolean // all of the text, with the code that it's about
}) {
  const navigate = useNavigate()

  async function handleOpen() {
    // First, because the notes of another project would forget which one to show.
    await Promise.all([loadNotes(root), openFile(root, path)])
    setNotesVisible(true)
    setReveal(note.id)
    navigate({ to: "/project/$id", params: { id: project } })
  }

  return (
    <li>
      <button type="button" className={rowClass} onClick={handleOpen}>
        <span title={kindNames[note.kind]} className="flex h-5 items-center">
          <NoteKindIcon kind={note.kind} />
          <span className="sr-only">{kindNames[note.kind]}</span>
        </span>
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span
            className={cn(
              "whitespace-pre-line wrap-anywhere",
              !isFull && "line-clamp-2"
            )}
          >
            {note.text}
          </span>
          {isFull && (
            <code className="line-clamp-3 font-mono text-xs whitespace-pre-line text-muted-foreground wrap-anywhere">
              {note.code.join("\n")}
            </code>
          )}
          <span className="truncate text-xs text-muted-foreground">
            {isFull ? path : `${project} · ${path}`}
          </span>
        </span>
      </button>
    </li>
  )
}
