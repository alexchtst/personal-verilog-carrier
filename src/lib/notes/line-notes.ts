import { useSyncExternalStore } from "react"
import type { EditorState } from "@codemirror/state"

import { errorMessage, filesApi } from "@/lib/project/files-api"
import { linesOf } from "@/lib/notes/note-marks"
import {
  filledLines,
  placeOf,
  type LineNote,
  type NoteKind,
} from "@/lib/notes/note-places"

// The line notes of a project, per file. They are saved right away, in notes/.
type Notes = {
  root?: string
  files: Record<string, LineNote[]>
  error?: string
  unreadable: string[]
  visible: boolean // next to the code
  active?: string
  reveal?: string // the note to scroll to once its file is shown
  draft?: { path: string; note: LineNote } // isn't saved yet
}

const HIDDEN_KEY = "notes-hidden"

let notes: Notes = {
  files: {},
  unreadable: [],
  visible: !localStorage.getItem(HIDDEN_KEY),
}
let lastKind: NoteKind = "note"
type Change = {
  root: string
  path: string
  changed: LineNote[]
  deleted: string[]
}
let failed: Change[] = []
let changeCount = 0
let pending = 0
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function update(changes: Partial<Notes>) {
  notes = { ...notes, ...changes }
  listeners.forEach((listener) => listener())
}

const none: LineNote[] = []

export function useLineNotes() {
  return useSyncExternalStore(subscribe, () => notes)
}

export function useFileNotes(root: string | undefined, path?: string) {
  return useSyncExternalStore(subscribe, () =>
    root && root === notes.root && path ? (notes.files[path] ?? none) : none
  )
}

export async function loadNotes(root: string) {
  if (root !== notes.root) {
    update({
      root,
      files: {},
      unreadable: [],
      error: undefined,
      active: undefined,
      reveal: undefined,
      draft: undefined,
    })
  }
  const count = changeCount
  try {
    const { files, unreadable } = await filesApi.notes(root)
    // A note changed in the meantime is newer than what was read.
    if (root !== notes.root || count !== changeCount || pending) return
    if (!failed.length) update({ files, unreadable, error: undefined })
  } catch (reason) {
    if (root === notes.root) update({ error: errorMessage(reason) })
  }
}

async function send(change: Change) {
  pending++
  try {
    const { root, path, changed, deleted } = change
    await filesApi.changeNotes(root, path, changed, deleted)
    if (!failed.length) update({ error: undefined })
  } catch (reason) {
    failed.push(change)
    update({ error: `Notes weren't saved: ${errorMessage(reason)}` })
  } finally {
    pending--
  }
}

export async function retryNotes() {
  const changes = failed
  failed = []
  for (const change of changes) await send(change)
  if (!changes.length && notes.root) await loadNotes(notes.root)
}

function change(
  root: string,
  path: string,
  changed: LineNote[],
  deleted: string[] = []
) {
  if (root !== notes.root) return
  changeCount++
  const ids = new Set([...deleted, ...changed.map(({ id }) => id)])
  const kept = (notes.files[path] ?? []).filter(({ id }) => !ids.has(id))
  const list = [...kept, ...changed].sort((a, b) => a.from - b.from)
  const files = { ...notes.files, [path]: list }
  if (!list.length) delete files[path]
  update({ files })
  send({ root, path, changed, deleted })
}

export function saveNote(root: string, path: string, note: LineNote) {
  lastKind = note.kind
  if (notes.draft?.note.id === note.id) update({ draft: undefined })
  change(root, path, [{ ...note, updatedAt: new Date().toISOString() }])
}

export function deleteNote(root: string, path: string, id: string) {
  change(root, path, [], [id])
}

function selectedLines({ doc, selection }: EditorState) {
  const { from, to, empty } = selection.main
  const last = doc.lineAt(to)
  return {
    from: doc.lineAt(from).number,
    // A selection that ends at the start of a line doesn't look like it has it.
    to: last.number - Number(!empty && last.from === to),
  }
}

// A new note on the given line, or on the selected ones when that's one of them.
export function startNote(path: string, state: EditorState, line?: number) {
  const selected = selectedLines(state)
  const isSelected = !line || (line >= selected.from && line <= selected.to)
  const { from, to } = isSelected ? selected : { from: line, to: line }
  const place = placeOf(filledLines(state.doc.toJSON()), from, to)
  if (!place) return
  const now = new Date().toISOString()
  const note: LineNote = {
    id: crypto.randomUUID(),
    text: "",
    kind: lastKind,
    ...place,
    createdAt: now,
    updatedAt: now,
  }
  setNotesVisible(true)
  update({ draft: { path, note }, active: note.id })
}

export function cancelDraft() {
  update({ draft: undefined })
}

// For a note that lost its lines: puts it on the selected ones.
export function attachNote(
  root: string,
  path: string,
  note: LineNote,
  state: EditorState
) {
  const { from, to } = selectedLines(state)
  const place = placeOf(filledLines(state.doc.toJSON()), from, to)
  if (place) change(root, path, [{ ...note, ...place }])
}

// Where the notes are now, after the file was saved or opened.
export function savePlaces(root: string, path: string, state: EditorState) {
  if (root !== notes.root || !notes.files[path]) return
  const filled = filledLines(state.doc.toJSON())
  const moved = notes.files[path].flatMap((note) => {
    const lines = linesOf(state, note.id)
    // An emptied line has nothing to find the note with later.
    const hasCode = filled.some(
      ({ number }) => lines && number >= lines.from && number <= lines.to
    )
    if (!lines || !hasCode) return []
    const place = placeOf(filled, lines.from, lines.to)
    if (!place) return []
    const isSame =
      place.from === note.from &&
      place.to === note.to &&
      place.before === note.before &&
      place.after === note.after &&
      place.code.join("\n") === note.code.join("\n")
    return isSame ? [] : [{ ...note, ...place }]
  })
  if (moved.length) change(root, path, moved)
}

export function setActive(active?: string) {
  if (active !== notes.active) update({ active })
}

export function setReveal(reveal?: string) {
  update(reveal ? { reveal, active: reveal } : { reveal })
}

export function setNotesVisible(visible: boolean) {
  if (visible) localStorage.removeItem(HIDDEN_KEY)
  else localStorage.setItem(HIDDEN_KEY, "1")
  if (visible !== notes.visible) update({ visible })
}
