import * as React from "react"
import { cn } from "cn"
import { PencilIcon, Trash2Icon } from "lucide-react"

import { NoteKindIcon } from "@/components/notes/note-kind"
import { Button } from "@/components/ui/button"
import {
  kindNames,
  noteKinds,
  type LineNote,
  type NoteKind,
} from "@/lib/notes/note-places"

const paper: Record<NoteKind, string> = {
  info: "border-sky-300 bg-sky-100 dark:border-sky-500/40 dark:bg-sky-500/15",
  note: "border-green-300 bg-green-100 dark:border-green-500/40 dark:bg-green-500/15",
  warning:
    "border-amber-300 bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15",
  important:
    "border-red-300 bg-red-100 dark:border-red-500/50 dark:bg-red-500/20",
}

const iconClass =
  "flex size-6 items-center justify-center rounded-sm ring-ring outline-hidden hover:bg-foreground/10 focus-visible:ring-2 [&>svg]:size-3.5"

// A sticky note. The text can be changed in place, and is also saved when
// something else on the page is clicked.
export function NoteCard({
  note,
  label,
  isNew = false,
  isActive = false,
  isShort = false,
  onSave,
  onDelete,
  onCancel,
  children,
}: {
  note: LineNote
  label: React.ReactNode
  isNew?: boolean
  isActive?: boolean
  isShort?: boolean // shows only the first lines of a long text
  onSave: (note: LineNote) => void
  onDelete: () => void
  onCancel?: () => void // of a new note
  children?: React.ReactNode
}) {
  const [draft, setDraft] = React.useState<string | undefined>(
    isNew ? "" : undefined
  )
  const [deleting, setDeleting] = React.useState(false)
  const [kind, setKind] = React.useState(note.kind)
  const isEditing = draft !== undefined
  const shownKind = isEditing ? kind : note.kind

  function edit() {
    setKind(note.kind)
    setDraft(note.text)
  }

  function cancel() {
    setDraft(undefined)
    onCancel?.()
  }

  function save() {
    const text = draft?.trim()
    if (!text || (text === note.text && kind === note.kind)) return cancel()
    setDraft(undefined)
    onSave({ ...note, text, kind })
  }

  return (
    <article
      className={cn(
        "rounded-lg border text-sm shadow-sm",
        paper[shownKind],
        isActive && "ring-2 ring-ring/60"
      )}
      onBlur={(event) => {
        // Also fires when the whole window loses the focus.
        if (!isEditing || !document.hasFocus()) return
        if (!event.currentTarget.contains(event.relatedTarget)) save()
      }}
    >
      <div className="flex min-h-7 items-center gap-0.5 pr-1 pl-2.5 text-xs text-foreground/70">
        <NoteKindIcon kind={shownKind} />
        <div className="mr-auto ml-1 flex min-w-0 gap-1.5">
          <span className="font-medium text-foreground">
            {kindNames[shownKind]}
          </span>
          <span className="truncate">{label}</span>
        </div>
        {!isEditing && !deleting && (
          <>
            <button
              type="button"
              title="Edit"
              aria-label="Edit Note"
              className={iconClass}
              onClick={edit}
            >
              <PencilIcon />
            </button>
            <button
              type="button"
              title="Delete"
              aria-label="Delete Note"
              className={iconClass}
              onClick={() => setDeleting(true)}
            >
              <Trash2Icon />
            </button>
          </>
        )}
      </div>
      {isEditing ? (
        <>
          <textarea
            autoFocus
            value={draft}
            aria-label="Note"
            placeholder="Write a note…"
            className="block field-sizing-content max-h-80 min-h-16 w-full resize-none bg-transparent px-2.5 pb-2 outline-hidden placeholder:text-foreground/50"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") cancel()
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                save()
              }
            }}
          />
          <div className="flex flex-wrap items-center gap-1 px-2 pb-2">
            <div
              role="group"
              aria-label="Kind"
              className="mr-auto flex gap-0.5"
            >
              {noteKinds.map((option) => (
                <button
                  key={option}
                  type="button"
                  title={kindNames[option]}
                  aria-label={kindNames[option]}
                  aria-pressed={option === kind}
                  className="flex size-6 items-center justify-center rounded-sm ring-ring outline-hidden hover:bg-foreground/10 focus-visible:ring-2 aria-pressed:bg-foreground/15"
                  // Keeps typing in the text.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setKind(option)}
                >
                  <NoteKindIcon kind={option} />
                </button>
              ))}
            </div>
            <Button variant="ghost" size="xs" onClick={cancel}>
              Cancel
            </Button>
            <Button
              size="xs"
              title="Save (Ctrl+Enter)"
              disabled={!draft.trim()}
              onClick={save}
            >
              Save
            </Button>
          </div>
        </>
      ) : (
        <p
          className={cn(
            "mx-2.5 mb-2 leading-5 whitespace-pre-wrap wrap-anywhere",
            isShort && "line-clamp-5"
          )}
          onDoubleClick={edit}
        >
          {note.text}
        </p>
      )}
      {deleting && (
        <div className="flex items-center gap-1 px-2 pb-2 text-xs">
          <span className="mr-auto">Delete this note?</span>
          <Button variant="ghost" size="xs" onClick={() => setDeleting(false)}>
            Cancel
          </Button>
          <Button variant="destructive" size="xs" onClick={onDelete}>
            Delete
          </Button>
        </div>
      )}
      {children}
    </article>
  )
}
