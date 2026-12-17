import { Link, useNavigate } from "@tanstack/react-router"
import { cn } from "cn"

import { NoteKindIcon } from "@/components/notes/note-kind"
import { StepDot } from "@/components/scheduling/plan-status"
import { loadNotes, setNotesVisible, setReveal } from "@/lib/notes/line-notes"
import { kindNames } from "@/lib/notes/note-places"
import type { ProjectNote } from "@/lib/overview/overview"
import { openFile } from "@/lib/project/open-files"
import { timingText, type Step } from "@/lib/scheduling/plan"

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

// A step with its day on the right. Opens it in the given section of Scheduling.
export function StepRow({
  project,
  step,
  section,
  detail,
  day,
  children,
}: {
  project: string
  step: Step
  section: "schedule" | "status"
  detail: string
  day?: string
  children?: React.ReactNode
}) {
  const timing = timingText(step)
  return (
    <li>
      <Link
        to="/project/$id/scheduling/{-$section}/{-$step}"
        params={{ id: project, section, step: step.id }}
        className={rowClass}
      >
        <span className="flex h-5 w-3.5 shrink-0 items-center justify-center">
          <StepDot step={step} />
        </span>
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="truncate">{step.name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {detail}
          </span>
          {children}
        </span>
        <span className="grid shrink-0 gap-0.5 text-right">
          <span>{day}</span>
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

// What was written down when a step was done.
export function EvaluationText({ step }: { step: Step }) {
  const texts = [
    ["Result", step.result],
    ["Obstacles", step.obstacles],
  ].filter(([, text]) => text.trim())
  if (!texts.length) return null
  return (
    <span className="mt-1.5 grid gap-1.5">
      {texts.map(([label, text]) => (
        <span
          key={label}
          className="line-clamp-4 whitespace-pre-line wrap-anywhere"
        >
          <span className="text-muted-foreground">{label}: </span>
          {text.trim()}
        </span>
      ))}
    </span>
  )
}

export function ProjectRow({
  project,
  detail,
  progress,
  late,
}: {
  project: string
  detail: string
  progress: string
  late: number
}) {
  return (
    <li>
      <Link to="/pdse/{-$project}" params={{ project }} className={rowClass}>
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="truncate">{project}</span>
          <span className="truncate text-xs text-muted-foreground">
            {detail}
          </span>
        </span>
        <span className="grid shrink-0 gap-0.5 text-right">
          <span>{progress}</span>
          {late > 0 && (
            <span className="text-xs text-destructive">{late} late</span>
          )}
        </span>
      </Link>
    </li>
  )
}
