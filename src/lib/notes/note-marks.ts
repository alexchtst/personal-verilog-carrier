import { invertedEffects } from "@codemirror/commands"
import {
  MapMode,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type EditorState,
  type Text,
  type Transaction,
} from "@codemirror/state"
import {
  Decoration,
  EditorView,
  GutterMarker,
  gutter,
  keymap,
} from "@codemirror/view"

import {
  filledLines,
  findPlace,
  noteKinds,
  type LineNote,
  type NoteKind,
} from "@/lib/notes/note-places"

// Where the notes of a file are in the editor, so that they follow the code while
// it's changed. The notes themselves are in line-notes.ts.
export type NoteMark = {
  note: LineNote
  from: number // position in the text, -1 when the lines are gone
  to: number
}

export const syncNotes = StateEffect.define<LineNote[]>()
export const setActiveNote = StateEffect.define<string | undefined>()

// Where notes were before a change that took lines from them, for undo.
type Where = { id: string; from: number; to: number }
const restoreMarks = StateEffect.define<Where[]>({
  map: (value, changes) =>
    value.map(({ id, from, to }) => ({
      id,
      from: changes.mapPos(from, 1),
      to: changes.mapPos(to, -1),
    })),
})

// Sent by the editor's element: the note or the line that was clicked.
export const NOTE_CLICK = "noteclick"
export type NoteClick = { id?: string; line?: number }

function lostMarks(marks: NoteMark[], doc: Text, exactOnly: boolean) {
  if (marks.every(({ from }) => from !== -1)) return marks
  const filled = filledLines(doc.toJSON())
  return marks.map((mark) => {
    const place = mark.from === -1 && findPlace(mark.note, filled, exactOnly)
    if (!place) return mark
    return {
      ...mark,
      from: doc.line(place.from).from,
      to: doc.line(place.to).to,
    }
  })
}

function follow(mark: NoteMark, { changes, newDoc }: Transaction): NoteMark {
  if (mark.from === -1) return mark
  const start = changes.mapPos(mark.from, 1)
  const end = changes.mapPos(mark.to, -1)
  // An emptied line can get new code. Without its line break it's gone.
  if (
    start === end &&
    (changes.mapPos(mark.from, -1, MapMode.TrackBefore) === null ||
      changes.mapPos(mark.to, 1, MapMode.TrackAfter) === null)
  ) {
    return { ...mark, from: -1, to: -1 }
  }
  // When start is after end, its text was replaced by what is between them.
  let first = newDoc.lineAt(Math.min(start, end))
  let last = newDoc.lineAt(Math.max(start, end))
  if (start < end) {
    // The first or the last line was deleted, this is the one next to it.
    if (
      start === first.to &&
      start !== first.from &&
      start === changes.mapPos(mark.from, -1)
    ) {
      first = newDoc.line(first.number + 1)
    }
    if (
      end === last.from &&
      end !== last.to &&
      end === changes.mapPos(mark.to, 1)
    ) {
      last = newDoc.line(last.number - 1)
    }
  }
  return { ...mark, from: first.from, to: last.to }
}

const marksField = StateField.define<NoteMark[]>({
  create: () => [],
  update(marks, transaction) {
    let next = marks
    if (transaction.docChanged && next.length) {
      next = lostMarks(
        next.map((mark) => follow(mark, transaction)),
        transaction.newDoc,
        // Brings a note back after undo, or when its lines are pasted elsewhere.
        true
      )
    }
    for (const effect of transaction.effects) {
      if (effect.is(restoreMarks)) {
        next = next.map((mark) => {
          const where = effect.value.find(({ id }) => id === mark.note.id)
          return where ? { ...mark, from: where.from, to: where.to } : mark
        })
      }
      if (!effect.is(syncNotes)) continue
      const known = new Map(next.map((mark) => [mark.note.id, mark]))
      next = lostMarks(
        effect.value.map((note) => ({
          from: -1,
          to: -1,
          ...known.get(note.id),
          note,
        })),
        transaction.newDoc,
        false
      )
    }
    return next
  },
})

function lineCount(doc: Text, { from, to }: NoteMark) {
  return from === -1 ? 0 : doc.lineAt(to).number - doc.lineAt(from).number + 1
}

const undoMarks = invertedEffects.of((transaction) => {
  if (!transaction.docChanged) return []
  const { startState, newDoc } = transaction
  const shorter = startState.field(marksField).filter((mark) => {
    const count = lineCount(startState.doc, mark)
    return count > lineCount(newDoc, follow(mark, transaction))
  })
  if (!shorter.length) return []
  return [
    restoreMarks.of(
      shorter.map(({ note, from, to }) => ({ id: note.id, from, to }))
    ),
  ]
})

const activeField = StateField.define<string | undefined>({
  create: () => undefined,
  update(active, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setActiveNote)) active = effect.value
    }
    return active
  },
})

// The line numbers of a note, undefined when its lines are gone.
export function linesOf(state: EditorState, id: string) {
  const mark = marksOf(state).find(({ note }) => note.id === id)
  if (!mark || mark.from === -1) return
  return {
    from: state.doc.lineAt(mark.from).number,
    to: state.doc.lineAt(mark.to).number,
  }
}

export function marksOf(state: EditorState) {
  return state.field(marksField, false) ?? []
}

const gutterColors: Record<NoteKind, string> = {
  info: "bg-sky-400 dark:bg-sky-500",
  note: "bg-green-400 dark:bg-green-500",
  warning: "bg-amber-400 dark:bg-amber-500",
  important: "bg-red-500",
}

// The first line of a note gets a small square, the others a bar.
class NoteMarker extends GutterMarker {
  readonly kind: NoteKind
  readonly isFirst: boolean
  constructor(kind: NoteKind, isFirst: boolean) {
    super()
    this.kind = kind
    this.isFirst = isFirst
  }
  eq(other: GutterMarker) {
    return (
      other instanceof NoteMarker &&
      other.kind === this.kind &&
      other.isFirst === this.isFirst
    )
  }
  toDOM() {
    const element = document.createElement("div")
    element.className = `${this.isFirst ? "cm-note" : "cm-note-bar"} ${gutterColors[this.kind]}`
    return element
  }
}

class AddMarker extends GutterMarker {
  eq(other: GutterMarker) {
    return other instanceof AddMarker
  }
  toDOM() {
    const element = document.createElement("div")
    element.className = "cm-note-add"
    element.textContent = "+"
    element.title = "Add a note"
    return element
  }
}
const addMarker = new AddMarker()
const noteMarkers = Object.fromEntries(
  noteKinds.map((kind) => [
    kind,
    { first: new NoteMarker(kind, true), other: new NoteMarker(kind, false) },
  ])
) as Record<NoteKind, { first: NoteMarker; other: NoteMarker }>

// A note that starts on the line goes before one that only covers it.
function markOn(state: EditorState, from: number) {
  const marks = marksOf(state)
  return (
    marks.find((mark) => mark.from === from) ??
    marks.find(
      (mark) => mark.from !== -1 && mark.from < from && mark.to >= from
    )
  )
}

function send(view: EditorView, detail: NoteClick) {
  view.dom.dispatchEvent(new CustomEvent(NOTE_CLICK, { detail }))
  return true
}

const activeLine = Decoration.line({ class: "cm-noted-line" })

export const noteMarks = [
  marksField,
  undoMarks,
  activeField,
  gutter({
    class: "cm-notes-gutter",
    lineMarker(view, line) {
      const mark = markOn(view.state, line.from)
      if (!mark) return addMarker
      const markers = noteMarkers[mark.note.kind]
      return mark.from === line.from ? markers.first : markers.other
    },
    lineMarkerChange: ({ startState, state }) =>
      startState.field(marksField) !== state.field(marksField),
    domEventHandlers: {
      mousedown(view, line, event) {
        if ((event as MouseEvent).button !== 0) return false
        // Keeps the selection, the note can be about all of it.
        event.preventDefault()
        const id = markOn(view.state, line.from)?.note.id
        const { number } = view.state.doc.lineAt(line.from)
        return send(view, id ? { id } : { line: number })
      },
    },
  }),
  EditorView.decorations.compute([marksField, activeField], (state) => {
    const active = state.field(activeField)
    const lines = active && linesOf(state, active)
    const builder = new RangeSetBuilder<Decoration>()
    if (lines) {
      for (let number = lines.from; number <= lines.to; number++) {
        const { from } = state.doc.line(number)
        builder.add(from, from, activeLine)
      }
    }
    return builder.finish()
  }),
  keymap.of([{ key: "Mod-Alt-n", run: (view) => send(view, {}) }]),
  EditorView.theme({
    ".cm-notes-gutter .cm-gutterElement": {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      width: "1.25rem",
      cursor: "pointer",
    },
    ".cm-note": { width: "0.625rem", height: "0.625rem", borderRadius: "2px" },
    ".cm-note-bar": { width: "0.1875rem", height: "100%", opacity: "0.6" },
    ".cm-note-add": { opacity: "0", lineHeight: "1" },
    ".cm-notes-gutter .cm-gutterElement:hover .cm-note-add": { opacity: "1" },
    ".cm-noted-line": {
      backgroundColor:
        "color-mix(in oklab, var(--color-yellow-500) 14%, transparent)",
    },
  }),
]
