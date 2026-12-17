import { cn } from "cn"
import {
  InfoIcon,
  OctagonAlertIcon,
  StickyNoteIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from "lucide-react"

import type { NoteKind } from "@/lib/notes/note-places"

const icons: Record<NoteKind, LucideIcon> = {
  info: InfoIcon,
  note: StickyNoteIcon,
  warning: TriangleAlertIcon,
  important: OctagonAlertIcon,
}

const colors: Record<NoteKind, string> = {
  info: "text-sky-700 dark:text-sky-400",
  note: "text-green-700 dark:text-green-400",
  warning: "text-amber-700 dark:text-amber-400",
  important: "text-red-700 dark:text-red-400",
}

export function NoteKindIcon({ kind }: { kind: NoteKind }) {
  const Icon = icons[kind]
  return <Icon aria-hidden className={cn("size-3.5 shrink-0", colors[kind])} />
}
