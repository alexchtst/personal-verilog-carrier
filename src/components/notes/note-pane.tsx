import * as React from "react"
import type { EditorState } from "@codemirror/state"
import { EditorView } from "@codemirror/view"
import { UnlinkIcon } from "lucide-react"

import { NoteCard } from "@/components/notes/note-card"
import { Button } from "@/components/ui/button"
import {
  attachNote,
  cancelDraft,
  deleteNote,
  saveNote,
  setActive,
} from "@/lib/notes/line-notes"
import { linesOf } from "@/lib/notes/note-marks"
import type { LineNote } from "@/lib/notes/note-places"

const GAP = 8

// The notes of a file as cards next to its code, each beside its lines as far as
// there is room. Notes that lost their lines are at the top.
export function NotePane({
  root,
  path,
  view,
  state,
  notes,
  draft,
  active,
}: {
  root: string
  path: string
  view: EditorView
  state: EditorState
  notes: LineNote[]
  draft?: LineNote
  active?: string
}) {
  const pane = React.useRef<HTMLDivElement>(null)
  const list = React.useRef<HTMLDivElement>(null)

  const items = [...notes, ...(draft ? [draft] : [])]
    .map((note) => ({ note, lines: linesOf(state, note.id) }))
    .sort((a, b) => (a.lines?.from ?? 0) - (b.lines?.from ?? 0))

  const layout = React.useEffectEvent(() => {
    const { doc } = view.state
    const cards = [...list.current!.children] as HTMLElement[]
    const heights = cards.map((card) => card.offsetHeight)
    const wanted = items.map(({ lines }) =>
      lines && lines.from <= doc.lines
        ? view.lineBlockAt(doc.line(lines.from).from).top +
          view.documentPadding.top
        : GAP
    )
    // Below each other when there isn't enough room.
    const tops: number[] = []
    const place = (from: number) => {
      for (let index = from; index < cards.length; index++) {
        const above = index
          ? tops[index - 1] + heights[index - 1] + GAP
          : GAP / 2
        tops[index] = Math.max(wanted[index], above)
      }
    }
    place(0)
    // The chosen one gets its own line, those above it move up.
    const chosen = items.findIndex(({ note }) => note.id === active)
    if (chosen > 0 && tops[chosen] > wanted[chosen]) {
      const needed = heights
        .slice(0, chosen)
        .reduce((sum, height) => sum + height + GAP, GAP / 2)
      tops[chosen] = Math.max(wanted[chosen], needed)
      for (let index = chosen - 1; index >= 0; index--) {
        const most = tops[index + 1] - heights[index] - GAP
        tops[index] = Math.min(tops[index], most)
      }
      place(chosen + 1)
    }
    cards.forEach((card, index) => {
      card.style.top = `${tops[index]}px`
    })
    follow()
  })

  function follow() {
    list.current!.style.transform = `translateY(${-view.scrollDOM.scrollTop}px)`
  }

  // After every render: the text or the notes changed.
  React.useLayoutEffect(() => layout())

  const latestFollow = React.useEffectEvent(follow)
  React.useEffect(() => {
    const { scrollDOM, contentDOM } = view
    const handleScroll = () => latestFollow()
    scrollDOM.addEventListener("scroll", handleScroll)
    // Cards grow while typing, and the code gets other heights when it's folded.
    const observer = new ResizeObserver(() => layout())
    observer.observe(contentDOM)
    const observeCards = () => {
      for (const card of list.current!.children) observer.observe(card)
    }
    observeCards()
    const changes = new MutationObserver(observeCards)
    changes.observe(list.current!, { childList: true })
    return () => {
      scrollDOM.removeEventListener("scroll", handleScroll)
      observer.disconnect()
      changes.disconnect()
    }
  }, [view])

  // Scrolls the code, and with it the notes.
  React.useEffect(() => {
    const element = pane.current!
    function handleWheel(event: WheelEvent) {
      const text = (event.target as Element).closest("textarea")
      if (text && text.scrollHeight > text.clientHeight) return
      event.preventDefault()
      const size = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 20 : 1
      view.scrollDOM.scrollTop += event.deltaY * size
    }
    element.addEventListener("wheel", handleWheel, { passive: false })
    return () => element.removeEventListener("wheel", handleWheel)
  }, [view])

  return (
    <div
      ref={pane}
      role="region"
      aria-label="Notes"
      className="relative w-44 shrink-0 overflow-hidden border-l bg-muted/20 sm:w-60 xl:w-72"
      // The browser scrolls to a focused card, the code has to follow.
      onScroll={(event) => {
        const element = event.currentTarget
        if (!element.scrollTop) return
        view.scrollDOM.scrollTop += element.scrollTop
        element.scrollTop = 0
      }}
    >
      <div ref={list} className="absolute inset-x-0 top-0">
        {items.map(({ note, lines }) => (
          <div
            key={note.id}
            className="absolute inset-x-2"
            style={{ zIndex: note.id === active ? 1 : undefined }}
            onPointerDown={() => setActive(note.id)}
            onFocus={() => setActive(note.id)}
          >
            <NoteCard
              note={note}
              isNew={note === draft}
              isActive={note.id === active}
              isShort={note.id !== active}
              label={lines ? lineText(lines) : <Lost />}
              onSave={(changed) => {
                saveNote(root, path, changed)
                if (note === draft) view.focus()
              }}
              onDelete={() => deleteNote(root, path, note.id)}
              onCancel={
                note === draft
                  ? () => {
                      cancelDraft()
                      view.focus()
                    }
                  : undefined
              }
            >
              {!lines && (
                <div className="grid gap-1.5 px-2.5 pb-2 text-xs">
                  <code className="line-clamp-2 font-mono text-foreground/70">
                    {note.code.join("\n")}
                  </code>
                  <Button
                    variant="outline"
                    size="xs"
                    title="Attach it to the selected lines"
                    onClick={() => attachNote(root, path, note, state)}
                  >
                    Attach to line{" "}
                    {state.doc.lineAt(state.selection.main.from).number}
                  </Button>
                </div>
              )}
            </NoteCard>
          </div>
        ))}
      </div>
    </div>
  )
}

function lineText({ from, to }: { from: number; to: number }) {
  return from === to ? `Line ${from}` : `Lines ${from}–${to}`
}

function Lost() {
  return (
    <span className="flex items-center gap-1 font-medium text-destructive">
      <UnlinkIcon className="size-3.5" />
      Lost its line
    </span>
  )
}
