import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import { EditorState } from "@codemirror/state"
import { EditorView } from "@codemirror/view"

import { NameForm } from "@/components/common/name-form"
import { FileBrowser } from "@/components/project/file-browser"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useSidebar } from "@/components/ui/sidebar"
import { docNameError, newDoc, portsOf } from "@/lib/docs/doc"
import { addDoc, deleteDoc, useDocs } from "@/lib/docs/doc-store"
import type { RunStatus } from "@/lib/flow/flow-design"
import { runLabel, runTime, statusText } from "@/lib/flow/flow-runs"
import { useFlow } from "@/lib/flow/flow-store"
import { codeViewExtensions } from "@/lib/project/codemirror"
import {
  setDocFolder,
  setDocProject,
  useEntries,
  type Entry,
} from "@/lib/project/entries"
import { errorMessage, filesApi, type Listing } from "@/lib/project/files-api"

const rowClass =
  "flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"

type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void }

function ErrorText({ children }: { children: string }) {
  if (!children) return null
  return (
    <p role="alert" className="text-xs wrap-anywhere text-destructive">
      {children}
    </p>
  )
}

export function DocFolderDialog({
  entry,
  open,
  onOpenChange,
}: DialogProps & { entry: Entry }) {
  const [listing, setListing] = React.useState<Listing>()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Set Folder</DialogTitle>
          <DialogDescription>
            Every module becomes a Markdown file in this folder. Files that are
            already there stay as they are.
          </DialogDescription>
        </DialogHeader>
        <FileBrowser initialPath={entry.rootFolder} onNavigate={setListing} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!listing}
            onClick={() => {
              if (listing) setDocFolder(entry.id, listing.path)
              onOpenChange(false)
            }}
          >
            Use This Folder
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function DocProjectDialog({
  entry,
  open,
  onOpenChange,
}: DialogProps & { entry: Entry }) {
  const projects = useEntries("projects").filter(
    ({ rootFolder }) => !!rootFolder
  )

  function choose(id?: string) {
    setDocProject(entry.id, id)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Link to Project</DialogTitle>
          <DialogDescription>
            Ports, code and simulation results can then be taken from that
            project. The project itself isn't changed.
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-64 overflow-y-auto rounded-xl border p-1">
          {projects.map(({ id, name }) => (
            <li key={id}>
              <button
                type="button"
                aria-pressed={id === entry.project}
                className={`${rowClass} aria-pressed:bg-muted aria-pressed:font-medium`}
                onClick={() => choose(id)}
              >
                <span className="truncate">{name}</span>
              </button>
            </li>
          ))}
          {projects.length === 0 && (
            <li className="px-2 py-1.5 text-sm text-muted-foreground">
              No projects with a root yet
            </li>
          )}
        </ul>
        {entry.project && (
          <DialogFooter>
            <Button variant="outline" onClick={() => choose()}>
              Remove Link
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}

// With a linked project its modules can be chosen, with their ports.
export function AddDocDialog({
  entry,
  root,
  open,
  onOpenChange,
}: DialogProps & { entry: Entry; root: string }) {
  const navigate = useNavigate()
  const { setOpenMobile } = useSidebar()
  const { files = [] } = useDocs()
  const { modules, loading } = useFlow()
  const [error, setError] = React.useState("")
  const isTaken = (name: string) =>
    files.some((file) => file.name.toLowerCase() === name.toLowerCase())
  const left = entry.project
    ? modules.filter(
        ({ name, builtIn, testbench }) =>
          !builtIn && !testbench && !isTaken(name)
      )
    : []

  async function handleAdd(name: string) {
    const module = entry.project
      ? modules.find((item) => item.name === name)
      : undefined
    try {
      await addDoc(root, name, newDoc(name, module && portsOf(module)))
    } catch (reason) {
      return setError(errorMessage(reason))
    }
    setError("")
    onOpenChange(false)
    setOpenMobile(false)
    navigate({
      to: "/docs-{$docId}/module/$module",
      params: { docId: entry.id, module: name },
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        setError("")
        onOpenChange(isOpen)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add Module</DialogTitle>
          <DialogDescription>
            {entry.project
              ? `Choose a module of ${entry.project}, or write another name.`
              : "Link a project to choose from its modules."}
          </DialogDescription>
        </DialogHeader>
        {entry.project && (
          <ul
            aria-label="Modules"
            className="max-h-48 overflow-y-auto rounded-xl border p-1"
          >
            {left.map(({ name, ports }) => (
              <li key={name}>
                <button
                  type="button"
                  className={rowClass}
                  onClick={() => handleAdd(name)}
                >
                  <span className="mr-auto truncate font-mono">{name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {ports.length} ports
                  </span>
                </button>
              </li>
            ))}
            {left.length === 0 && (
              <li className="px-2 py-1.5 text-sm text-muted-foreground">
                {loading ? "Loading…" : "No modules left to document"}
              </li>
            )}
          </ul>
        )}
        <NameForm
          placeholder="e.g. async_fifo"
          getError={(name) =>
            docNameError(name) ??
            (isTaken(name) ? "This module is already here." : undefined)
          }
          getHint={(name) => `${name || "module_name"}.md`}
          submitError={error}
          onSubmit={handleAdd}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

export function DeleteDocDialog({
  entry,
  root,
  name,
  open,
  onOpenChange,
}: DialogProps & { entry: Entry; root: string; name: string }) {
  const navigate = useNavigate()
  const [error, setError] = React.useState("")

  async function handleDelete() {
    try {
      await deleteDoc(root, name)
      navigate({ to: "/docs-{$docId}", params: { docId: entry.id } })
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">Delete {name}?</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {name}.md is deleted from {root}. This can't be undone. The Verilog
            code stays.
          </DialogDescription>
        </DialogHeader>
        <ErrorText>{error}</ErrorText>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={handleDelete}>
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function withoutIndent(lines: string[]) {
  const indents = lines
    .filter((line) => line.trim())
    .map((line) => line.search(/\S/))
  return lines.map((line) => line.slice(Math.min(...indents)))
}

// Select lines of the module's file, to show them in the documentation.
export function CodeDialog({
  root,
  file,
  open,
  onOpenChange,
  onInsert,
}: DialogProps & {
  root: string
  file: string
  onInsert: (text: string) => void
}) {
  const view = React.useRef<EditorView>(null)
  const [content, setContent] = React.useState<string>()
  const [error, setError] = React.useState("")
  const [isSelected, setSelected] = React.useState(false)

  React.useEffect(() => {
    if (!open) return
    let isCurrent = true
    filesApi.read(root, file).then(
      (result) => {
        if (!isCurrent) return
        setContent(result.content)
        setError("")
      },
      (reason) => isCurrent && setError(errorMessage(reason))
    )
    return () => {
      isCurrent = false
    }
  }, [open, root, file])

  // The dialog mounts its content later than this component.
  const attach = React.useCallback(
    (parent: HTMLDivElement | null) => {
      if (!parent || content === undefined) return
      const editor = new EditorView({
        parent,
        state: EditorState.create({
          doc: content,
          extensions: [
            codeViewExtensions(file),
            EditorView.updateListener.of(({ state }) =>
              setSelected(!state.selection.main.empty)
            ),
          ],
        }),
      })
      view.current = editor
      return () => {
        editor.destroy()
        view.current = null
        setSelected(false)
      }
    },
    [content, file]
  )

  function handleInsert() {
    if (!view.current) return
    const { doc, selection } = view.current.state
    const { from, to } = selection.main
    const first = doc.lineAt(from)
    let last = doc.lineAt(to)
    // A selection that ends at the start of a line doesn't look like it has it.
    if (last.from === to && last.number > first.number) {
      last = doc.line(last.number - 1)
    }
    const lines = doc.sliceString(first.from, last.to).split("\n")
    const where =
      first.number === last.number
        ? `line ${first.number}`
        : `lines ${first.number}–${last.number}`
    onInsert(
      [
        `From \`${file}\`, ${where}:`,
        "",
        "```verilog",
        ...withoutIndent(lines),
        "```",
      ].join("\n")
    )
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Add Code</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            Select the lines of {file} that show how it works.
          </DialogDescription>
        </DialogHeader>
        <ErrorText>{error}</ErrorText>
        <div
          ref={attach}
          className="h-[50svh] min-h-0 min-w-0 overflow-hidden rounded-xl border font-mono"
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!isSelected} onClick={handleInsert}>
            Add Selected Lines
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type Run = {
  id: string
  name: string
  createdAt: string
  status: RunStatus
  signals: string[]
  cycles?: number
}

// The simulations of the linked project: of this module by itself, and of the
// designs in the Flow Generator.
export function RunDialog({
  root,
  module,
  open,
  onOpenChange,
  onInsert,
}: DialogProps & {
  root: string
  module: string
  onInsert: (text: string) => void
}) {
  const [runs, setRuns] = React.useState<Run[]>()
  const [error, setError] = React.useState("")

  React.useEffect(() => {
    if (!open) return
    let isCurrent = true
    async function load() {
      const [own, flow] = await Promise.allSettled([
        filesApi.behavior(root, module),
        filesApi.flowRuns(root),
      ])
      if (!isCurrent) return
      const info = own.status === "fulfilled" ? own.value.result?.info : null
      const designs = flow.status === "fulfilled" ? flow.value.runs : []
      setError(flow.status === "rejected" ? errorMessage(flow.reason) : "")
      setRuns([
        ...(info
          ? [
              {
                id: "behavior",
                name: `Behavior Inspector, ${module}`,
                createdAt: info.createdAt,
                status: info.status,
                signals: info.signals.map(({ label }) => label),
              },
            ]
          : []),
        ...designs.map((run) => ({
          id: run.run,
          name: `Flow Generator, ${run.design}, ${runLabel(run)}`,
          createdAt: run.createdAt,
          status: run.status,
          signals: run.labels,
          cycles: run.cycles,
        })),
      ])
    }
    load()
    return () => {
      isCurrent = false
    }
  }, [open, root, module])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add Simulation Result</DialogTitle>
          <DialogDescription>
            Writes down when it ran and how it ended. What it means is up to
            you.
          </DialogDescription>
        </DialogHeader>
        <ErrorText>{error}</ErrorText>
        <ul className="max-h-72 overflow-y-auto rounded-xl border p-1">
          {runs?.map((run) => (
            <li key={run.id}>
              <button
                type="button"
                className={rowClass}
                onClick={() => {
                  onInsert(runText(run))
                  onOpenChange(false)
                }}
              >
                <span className="mr-auto grid min-w-0">
                  <span className="truncate">{run.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {runTime(run.createdAt)}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {statusText[run.status]}
                </span>
              </button>
            </li>
          ))}
          {!runs?.length && (
            <li className="px-2 py-1.5 text-sm text-muted-foreground">
              {runs ? "No simulations yet" : "Loading…"}
            </li>
          )}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

function runText({ name, createdAt, status, cycles, signals }: Run) {
  const details = [statusText[status], cycles && `${cycles} cycles`]
  const names = signals.map((signal) => `\`${signal}\``).join(", ")
  return (
    `- ${name} (${runTime(createdAt)}): ${details.filter(Boolean).join(", ")}.` +
    (names && ` Signals: ${names}.`)
  )
}
