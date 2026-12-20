import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import { ArrowUpRightIcon } from "lucide-react"

import { ExportNotes } from "@/components/notes/export-notes"
import { NoteCard } from "@/components/notes/note-card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import {
  deleteNote,
  loadNotes,
  retryNotes,
  saveNote,
  setNotesVisible,
  setReveal,
  useLineNotes,
} from "@/lib/notes/line-notes"
import {
  filledLines,
  findPlace,
  kindNames,
  noteKinds,
  type LineNote,
  type NoteKind,
} from "@/lib/notes/note-places"
import { openFile, useOpenFiles } from "@/lib/project/open-files"

// The line notes of the project, per file, with a search and a filter by kind.
export function NoteList({
  projectId,
  root,
}: {
  projectId: string
  root: string
}) {
  const { root: loadedRoot, files, error, unreadable } = useLineNotes()
  const [query, setQuery] = React.useState("")
  const [filter, setFilter] = React.useState<NoteKind | "all">("all")
  const [loaded, setLoaded] = React.useState(false)

  React.useEffect(() => {
    let isCurrent = true
    loadNotes(root).then(() => isCurrent && setLoaded(true))
    return () => {
      isCurrent = false
    }
  }, [root])

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const paths = loadedRoot === root ? Object.keys(files).sort() : []
  const all = paths.flatMap((path) => files[path])
  const kinds = [
    { kind: "all" as const, name: "All", count: all.length },
    ...noteKinds.map((kind) => ({
      kind,
      name: kindNames[kind],
      count: all.filter((note) => note.kind === kind).length,
    })),
  ]
  const found = paths.flatMap((path) => {
    const notes = files[path].filter(({ kind, text, code }) => {
      if (filter !== "all" && filter !== kind) return false
      const content = [path, text, ...code].join("\n").toLowerCase()
      return words.every((word) => content.includes(word))
    })
    return notes.length ? [{ path, notes }] : []
  })

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-lg font-medium">Notes</h1>
          <p className="text-sm text-muted-foreground">
            Written next to the code: click beside a line number in the editor
            to add one.
          </p>
        </div>
        {all.length > 0 && <ExportNotes root={root} />}
      </div>
      {all.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search notes, code or files..."
            aria-label="Search notes, code or files"
            className="w-full sm:w-72"
          />
          <div role="group" aria-label="Kind" className="flex flex-wrap gap-1">
            {kinds.map(({ kind, name, count }) => (
              <Button
                key={kind}
                size="sm"
                variant={kind === filter ? "secondary" : "ghost"}
                aria-pressed={kind === filter}
                onClick={() => setFilter(kind)}
              >
                {name}
                <span className="text-muted-foreground tabular-nums">
                  {count}
                </span>
              </Button>
            ))}
          </div>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 text-sm text-destructive"
        >
          {error}
          <Button size="xs" variant="outline" onClick={retryNotes}>
            Try Again
          </Button>
        </div>
      )}
      {unreadable.length > 0 && (
        <p role="alert" className="text-sm text-destructive">
          Couldn't read the notes in {unreadable.join(", ")}.
        </p>
      )}
      {found.map(({ path, notes }) => (
        <FileNotes
          key={path}
          projectId={projectId}
          root={root}
          path={path}
          notes={notes}
        />
      ))}
      {found.length === 0 && !error && (
        <p className="text-sm text-muted-foreground">
          {!loaded
            ? "Loading…"
            : paths.length
              ? "No notes found."
              : "No notes yet."}
        </p>
      )}
    </div>
  )
}

function withoutIndent(lines: string[]) {
  const indents = lines
    .filter((line) => line.trim())
    .map((line) => line.search(/\S/))
  return lines.map((line) => line.slice(Math.min(...indents)))
}

function FileNotes({
  projectId,
  root,
  path,
  notes,
}: {
  projectId: string
  root: string
  path: string
  notes: LineNote[]
}) {
  const navigate = useNavigate()
  const openState = useOpenFiles(root).files.find(
    (file) => file.path === path
  )?.state
  const [content, setContent] = React.useState<string>()
  const [error, setError] = React.useState("")

  React.useEffect(() => {
    let isCurrent = true
    filesApi.read(root, path).then(
      (file) => isCurrent && setContent(file.content),
      (reason) => isCurrent && setError(errorMessage(reason))
    )
    return () => {
      isCurrent = false
    }
  }, [root, path])

  // The editor can have changes that aren't saved yet.
  const lines = openState ? openState.doc.toJSON() : content?.split(/\r?\n/)
  const filled = lines && filledLines(lines)
  const items = notes
    .map((note) => ({ note, place: filled && findPlace(note, filled) }))
    .sort((a, b) => (a.place?.from ?? 0) - (b.place?.from ?? 0))

  async function handleOpen(id: string) {
    await openFile(root, path)
    setNotesVisible(true)
    setReveal(id)
    navigate({ to: "/project/$id", params: { id: projectId } })
  }

  return (
    <section
      id={`notes:${path}`}
      aria-label={path}
      className="grid scroll-mt-4 gap-3"
    >
      <h2 className="border-b pb-1.5 font-mono text-sm wrap-anywhere">
        {path}
      </h2>
      {!openState && error && (
        <p className="text-sm text-destructive">{error}</p>
      )}
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map(({ note, place }) => (
          <NoteCard
            key={note.id}
            note={note}
            label={
              place
                ? place.from === place.to
                  ? `Line ${place.from}`
                  : `Lines ${place.from}–${place.to}`
                : filled || error
                  ? "Lost its line"
                  : ""
            }
            onSave={(changed) => saveNote(root, path, changed)}
            onDelete={() => deleteNote(root, path, note.id)}
          >
            <div className="flex items-end gap-2 border-t border-foreground/10 px-2.5 py-1.5">
              <code className="mr-auto line-clamp-3 min-w-0 font-mono text-xs whitespace-pre-wrap text-foreground/70 wrap-anywhere">
                {(place && lines
                  ? withoutIndent(lines.slice(place.from - 1, place.to))
                  : note.code
                ).join("\n")}
              </code>
              {(openState || !error) && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  title={`Open ${path}`}
                  aria-label="Open in the editor"
                  onClick={() => handleOpen(note.id)}
                >
                  <ArrowUpRightIcon />
                </Button>
              )}
            </div>
          </NoteCard>
        ))}
      </div>
    </section>
  )
}
