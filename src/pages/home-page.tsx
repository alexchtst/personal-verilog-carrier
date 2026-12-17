import * as React from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { cn } from "cn"

import { NoteKindIcon } from "@/components/notes/note-kind"
import { StepDot } from "@/components/scheduling/plan-status"
import { Button } from "@/components/ui/button"
import { useEntries, type Entry } from "@/lib/project/entries"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import { loadNotes, setNotesVisible, setReveal } from "@/lib/notes/line-notes"
import {
  kindNames,
  type LineNote,
  type NoteKind,
} from "@/lib/notes/note-places"
import { openFile } from "@/lib/project/open-files"
import { dayText, timingText, type Step } from "@/lib/scheduling/plan"
import { flushPlan } from "@/lib/scheduling/plan-store"

// What needs attention in the ongoing projects: warnings first, then the steps in
// the calendar with the nearest deadline, then the other notes.

type ProjectNote = {
  project: string
  root: string
  path: string
  note: LineNote
}
type Deadline = { project: string; step: Step; due: string }
type Found = { notes: ProjectNote[]; deadlines: Deadline[]; errors: string[] }

const SHOWN = 8
const kindOrder: NoteKind[] = ["warning", "important", "note", "info"]
const isUrgent = ({ note }: ProjectNote) =>
  note.kind === "warning" || note.kind === "important"

async function readProject(project: string, root: string): Promise<Found> {
  const [notes, plan] = await Promise.allSettled([
    filesApi.notes(root),
    filesApi.plan(root),
  ])
  const errors = [notes, plan].flatMap((result) =>
    result.status === "rejected" ? [errorMessage(result.reason)] : []
  )
  if (notes.status === "fulfilled" && notes.value.unreadable.length) {
    errors.push(`Couldn't read ${notes.value.unreadable.join(", ")}.`)
  }
  const files = notes.status === "fulfilled" ? notes.value.files : {}
  const steps = plan.status === "fulfilled" ? plan.value.plan?.steps : undefined
  return {
    notes: Object.entries(files).flatMap(([path, list]) =>
      list.map((note) => ({ project, root, path, note }))
    ),
    deadlines: (steps ?? []).flatMap((step) =>
      step.due && step.status !== "done"
        ? [{ project, step, due: step.due }]
        : []
    ),
    // Without its folder, both fail for the same reason.
    errors: [...new Set(errors)].map((error) => `${project}: ${error}`),
  }
}

async function readAll(projects: Entry[]): Promise<Found> {
  // What was changed in the plan just before coming here.
  await flushPlan()
  const all = await Promise.all(
    projects.flatMap(({ id, rootFolder, done }) =>
      rootFolder && !done ? [readProject(id, rootFolder)] : []
    )
  )
  return {
    notes: all
      .flatMap(({ notes }) => notes)
      .sort(
        (a, b) =>
          kindOrder.indexOf(a.note.kind) - kindOrder.indexOf(b.note.kind) ||
          b.note.updatedAt.localeCompare(a.note.updatedAt)
      ),
    deadlines: all
      .flatMap(({ deadlines }) => deadlines)
      .sort((a, b) => a.due.localeCompare(b.due)),
    errors: all.flatMap(({ errors }) => errors),
  }
}

export function HomePage() {
  const projects = useEntries("projects")
  const [found, setFound] = React.useState<Found>()

  React.useEffect(() => {
    let isCurrent = true
    readAll(projects).then((result) => isCurrent && setFound(result))
    return () => {
      isCurrent = false
    }
  }, [projects])

  const { notes, deadlines, errors } = found ?? {
    notes: [],
    deadlines: [],
    errors: [],
  }
  const isEmpty = !notes.length && !deadlines.length

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6 pt-4">
      <h1 className="text-lg font-medium">Home</h1>
      {errors.map((error) => (
        <p key={error} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ))}
      <List title="Warnings">
        {notes.filter(isUrgent).map((item) => (
          <NoteRow key={item.note.id} {...item} />
        ))}
      </List>
      <List title="Nearest deadlines">
        {deadlines.map((item) => (
          <DeadlineRow key={item.project + item.step.id} {...item} />
        ))}
      </List>
      <List title="Other notes">
        {notes
          .filter((item) => !isUrgent(item))
          .map((item) => (
            <NoteRow key={item.note.id} {...item} />
          ))}
      </List>
      {isEmpty && !errors.length && (
        <p className="text-sm text-muted-foreground">
          {found
            ? "Nothing here yet. The line notes of your projects and the steps in their calendar show up here."
            : "Loading…"}
        </p>
      )}
    </div>
  )
}

function List({
  title,
  children,
}: {
  title: string
  children: React.ReactElement[]
}) {
  const [isLong, setIsLong] = React.useState(false)
  if (!children.length) return null
  return (
    <section aria-label={title} className="grid gap-2">
      <h2 className="text-sm text-muted-foreground">
        {title} ({children.length})
      </h2>
      <ul className="divide-y overflow-hidden rounded-xl border">
        {isLong ? children : children.slice(0, SHOWN)}
      </ul>
      {children.length > SHOWN && (
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start"
          onClick={() => setIsLong(!isLong)}
        >
          {isLong ? "Show Less" : `Show All ${children.length}`}
        </Button>
      )}
    </section>
  )
}

const rowClass =
  "flex w-full items-start gap-3 px-4 py-3 text-left text-sm ring-inset ring-ring outline-hidden hover:bg-muted/50 focus-visible:ring-2"

function NoteRow({ project, root, path, note }: ProjectNote) {
  const navigate = useNavigate()

  // Opens the code with the note next to it.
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
          <span className="line-clamp-2 whitespace-pre-line wrap-anywhere">
            {note.text}
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {project} · {path}
          </span>
        </span>
      </button>
    </li>
  )
}

function DeadlineRow({ project, step, due }: Deadline) {
  const timing = timingText(step)
  return (
    <li>
      <Link
        to="/project/$id/scheduling/{-$section}/{-$step}"
        params={{ id: project, section: "schedule", step: step.id }}
        className={rowClass}
      >
        <span className="flex h-5 w-3.5 items-center justify-center">
          <StepDot step={step} />
        </span>
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="truncate">{step.name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {project}
          </span>
        </span>
        <span className="grid shrink-0 gap-0.5 text-right">
          <span>{dayText(due)}</span>
          <span
            className={cn(
              "text-xs text-muted-foreground",
              timing?.endsWith("late") && "text-destructive"
            )}
          >
            {timing}
          </span>
        </span>
      </Link>
    </li>
  )
}
