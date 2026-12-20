import * as React from "react"
import { EditorView } from "@codemirror/view"
import { cn } from "cn"
import {
  SaveIcon,
  StickyNoteIcon,
  StickyNoteOffIcon,
  StickyNotePlusIcon,
  XIcon,
} from "lucide-react"

import { NotePane } from "@/components/notes/note-pane"
import { TestbenchButtons } from "@/components/testbench/editor-buttons"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { showBanner } from "@/lib/banner"
import { fileName, isEditable } from "@/lib/project/files"
import { openFind } from "@/lib/project/find-panel"
import {
  cancelDraft,
  loadNotes,
  retryNotes,
  savePlaces,
  setActive,
  setNotesVisible,
  setReveal,
  startNote,
  useFileNotes,
  useLineNotes,
} from "@/lib/notes/line-notes"
import {
  NOTE_CLICK,
  linesOf,
  setActiveNote,
  syncNotes,
  type NoteClick,
} from "@/lib/notes/note-marks"
import {
  closeFile,
  isUnsaved,
  onFileSaved,
  openFile,
  reloadFile,
  saveFile,
  setLine,
  setScroll,
  useOpenFiles,
  type OpenFile,
} from "@/lib/project/open-files"
import { isTestbench } from "@/lib/testbench/summon-editor"

// The main area of a project: the open files as tabs, with a code editor.
export function FileEditor({ root }: { root?: string }) {
  const { files, active, error } = useOpenFiles(root)
  const file = files.find(({ path }) => path === active)
  const [closing, setClosing] = React.useState("")
  const [closeOpen, setCloseOpen] = React.useState(false)
  const view = React.useRef<EditorView>(undefined)

  React.useEffect(() => {
    if (root) loadNotes(root)
  }, [root])

  // Work anywhere on the page, so that the browser's own dialogs never open.
  React.useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
        return
      }
      const key = event.key.toLowerCase()
      if (key === "s") {
        event.preventDefault()
        if (root && file && isUnsaved(file)) saveFile(root, file.path)
      }
      // Already done when the editor itself has the focus. Not behind a dialog.
      const isBehind = document.querySelector("[role=dialog]")
      if (
        (key === "f" || key === "h") &&
        view.current &&
        !event.defaultPrevented &&
        !isBehind
      ) {
        event.preventDefault()
        openFind(view.current, key === "h")
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [root, file])

  function requestClose(target: OpenFile) {
    if (!root) return
    if (isUnsaved(target)) {
      setClosing(target.path)
      setCloseOpen(true)
    } else {
      closeFile(root, target.path)
    }
  }

  async function handleSaveAndClose() {
    if (!root) return
    setCloseOpen(false)
    if (await saveFile(root, closing)) closeFile(root, closing)
    // Shows why it couldn't be saved.
    else openFile(root, closing)
  }

  return (
    // The page height minus the header (4rem) and the bottom padding (1rem).
    <div className="flex h-[calc(100svh-5rem)] min-h-64 flex-col overflow-hidden rounded-xl border">
      {root && file && (
        <div className="flex h-10 shrink-0 items-center gap-2 border-b bg-muted/50 pr-2">
          <div
            className="no-scrollbar flex h-full min-w-0 flex-1 overflow-x-auto"
            // There is no scrollbar, so a mouse wheel scrolls sideways.
            onWheel={(event) => {
              if (!event.deltaX) event.currentTarget.scrollLeft += event.deltaY
            }}
          >
            {files.map((item) => (
              <Tab
                key={item.path}
                file={item}
                active={item === file}
                onSelect={() => openFile(root, item.path)}
                onClose={() => requestClose(item)}
              />
            ))}
          </div>
          {isTestbench(file.path) && (
            <TestbenchButtons
              root={root}
              file={file}
              getView={() => view.current}
            />
          )}
          {isEditable(file.path) && <NoteButtons root={root} file={file} />}
          {isEditable(file.path) ? (
            <Button
              variant="ghost"
              size="icon-xs"
              title="Save (Ctrl+S)"
              aria-label="Save"
              disabled={!isUnsaved(file) || file.saving}
              onClick={() => saveFile(root, file.path)}
            >
              <SaveIcon />
            </Button>
          ) : (
            <span className="shrink-0 px-2 text-xs text-muted-foreground">
              Read only
            </span>
          )}
        </div>
      )}
      {error && <Message>{error}</Message>}
      {root && <NotesError />}
      {root && file?.error && <Message>{file.error}</Message>}
      {root && file?.conflict && (
        <Message>
          <span className="mr-auto">
            {file.path} was changed on disk after you opened it, so it wasn't
            saved.
          </span>
          <Button
            size="xs"
            variant="outline"
            onClick={() => reloadFile(root, file.path)}
          >
            Discard mine and reload
          </Button>
          <Button
            size="xs"
            variant="destructive"
            onClick={() => saveFile(root, file.path, true)}
          >
            Overwrite with mine
          </Button>
        </Message>
      )}
      {root && file ? (
        <CodeEditor
          key={`${file.path}:${file.loadId}`}
          root={root}
          file={file}
          viewRef={view}
        />
      ) : (
        <div className="flex flex-1 items-center justify-center p-4 text-center text-sm text-muted-foreground">
          {root
            ? "Choose a file in Resource Files to open it here."
            : "Set a root project first, under Options in the sidebar."}
        </div>
      )}
      <Dialog open={closeOpen} onOpenChange={setCloseOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save {fileName(closing)}?</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {closing} has unsaved changes. They will be lost if you don't save
              them.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCloseOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setCloseOpen(false)
                if (root) closeFile(root, closing)
              }}
            >
              Don't Save
            </Button>
            <Button onClick={handleSaveAndClose}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function NoteButtons({ root, file }: { root: string; file: OpenFile }) {
  const { visible } = useLineNotes()
  const count = useFileNotes(root, file.path).length
  return (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        title="Add a note to the selected lines (Ctrl+Alt+N)"
        aria-label="Add Note"
        onClick={() => startNote(file.path, file.state)}
      >
        <StickyNotePlusIcon />
      </Button>
      {count > 0 && (
        <Button
          variant="ghost"
          size="xs"
          title={visible ? "Hide the notes" : "Show the notes"}
          aria-label={`${count} notes`}
          aria-pressed={visible}
          onClick={() => setNotesVisible(!visible)}
        >
          {visible ? <StickyNoteIcon /> : <StickyNoteOffIcon />}
          {count}
        </Button>
      )}
    </>
  )
}

function NotesError() {
  const { error, unreadable } = useLineNotes()
  return (
    <>
      {error && (
        <Message>
          <span className="mr-auto">{error}</span>
          <Button size="xs" variant="outline" onClick={retryNotes}>
            Try Again
          </Button>
        </Message>
      )}
      {unreadable.length > 0 && (
        <Message>Couldn't read the notes in {unreadable.join(", ")}.</Message>
      )}
    </>
  )
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2 text-xs wrap-anywhere text-destructive"
    >
      {children}
    </div>
  )
}

function Tab({
  file,
  active,
  onSelect,
  onClose,
}: {
  file: OpenFile
  active: boolean
  onSelect: () => void
  onClose: () => void
}) {
  const name = fileName(file.path)
  const unsaved = isUnsaved(file)
  const ref = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest" })
  }, [active])

  return (
    <div
      ref={ref}
      className={cn(
        "flex shrink-0 items-center gap-1 border-r pr-2 text-sm",
        active ? "bg-background" : "text-muted-foreground hover:text-foreground"
      )}
    >
      <button
        type="button"
        title={file.path}
        aria-current={active}
        className="flex h-full max-w-48 items-center gap-2 pl-3 outline-hidden focus-visible:underline"
        onClick={onSelect}
      >
        <span className="truncate">{name}</span>
        {unsaved && (
          <span
            role="img"
            aria-label="Unsaved changes"
            className="size-2 shrink-0 rounded-full bg-foreground"
          />
        )}
      </button>
      <button
        type="button"
        title="Close"
        aria-label={`Close ${name}`}
        className="flex size-5 items-center justify-center rounded-sm ring-ring outline-hidden hover:bg-foreground/10 focus-visible:ring-2 [&>svg]:size-3.5"
        onClick={onClose}
      >
        <XIcon />
      </button>
    </div>
  )
}

// Mounted per file. The text lives in the open files store, this only shows it.
function CodeEditor({
  root,
  file,
  viewRef,
}: {
  root: string
  file: OpenFile
  viewRef: React.RefObject<EditorView | undefined>
}) {
  const { path } = file
  const [view, setView] = React.useState<EditorView>()
  const notes = useFileNotes(root, path)
  const { visible, draft, active, reveal } = useLineNotes()
  const draftNote = draft?.path === path ? draft.note : undefined
  // What to show when the editor is created, without recreating it on changes.
  const latest = React.useRef(file)
  React.useEffect(() => {
    latest.current = file
  })

  const attach = React.useCallback(
    (parent: HTMLDivElement) => {
      const { state, scroll } = latest.current
      const view = new EditorView({ state, parent, scrollTo: scroll })
      const handleScroll = () => setScroll(root, path, view.scrollSnapshot())
      view.scrollDOM.addEventListener("scroll", handleScroll)
      view.dom.addEventListener(NOTE_CLICK, (event) => {
        const { id, line } = (event as CustomEvent<NoteClick>).detail
        // A click on the gutter doesn't take the focus, so save a note that is
        // being written first.
        if (!view.hasFocus) (document.activeElement as HTMLElement).blur()
        if (!id) return startNote(path, view.state, line)
        setNotesVisible(true)
        setActive(id)
      })
      view.focus()
      setView(view)
      viewRef.current = view
      return () => {
        viewRef.current = undefined
        view.destroy()
      }
    },
    [root, path, viewRef]
  )

  // Shiki Fujin, the sealing of a save, in Brainrot Mode.
  React.useEffect(() => {
    if (!view) return
    return onFileSaved((savedRoot, savedPath) => {
      if (savedRoot === root && savedPath === path) {
        showBanner(view.dom, "しきふうじん", "SHIKI FUJIN", {
          tone: "red",
          shake: true,
          lang: "ja",
        })
      }
    })
  }, [view, root, path])

  // A note that isn't saved yet also follows the code.
  React.useEffect(() => {
    if (!view) return
    const shown = draftNote ? [...notes, draftNote] : notes
    view.dispatch({ effects: syncNotes.of(shown) })
    // The file can have been changed by another program.
    if (!isUnsaved(latest.current)) savePlaces(root, path, view.state)
  }, [view, notes, draftNote, root, path])

  React.useEffect(() => {
    view?.dispatch({ effects: setActiveNote.of(active) })
  }, [view, active])

  // Opened from the list of notes.
  React.useEffect(() => {
    if (!view || !reveal || !notes.some(({ id }) => id === reveal)) return
    const lines = linesOf(view.state, reveal)
    if (lines) {
      const { from } = view.state.doc.line(lines.from)
      view.dispatch({
        selection: { anchor: from },
        effects: EditorView.scrollIntoView(from, { y: "center" }),
      })
    }
    setReveal()
  }, [view, reveal, notes])

  // Opened from the waves.
  const { line } = file
  React.useEffect(() => {
    if (!view || !line) return
    const { from } = view.state.doc.line(Math.min(line, view.state.doc.lines))
    view.dispatch({
      selection: { anchor: from },
      effects: EditorView.scrollIntoView(from, { y: "center" }),
    })
    setLine(root, path)
  }, [view, line, root, path])

  React.useEffect(() => cancelDraft, [path])

  return (
    <div className="flex min-h-0 flex-1">
      <div ref={attach} className="min-w-0 flex-1 overflow-hidden font-mono" />
      {view && visible && (notes.length > 0 || draftNote) && (
        <NotePane
          root={root}
          path={path}
          view={view}
          state={file.state}
          notes={notes}
          draft={draftNote}
          active={active}
        />
      )}
    </div>
  )
}
