import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import { ArrowRightIcon, FolderClockIcon } from "lucide-react"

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
import { Input } from "@/components/ui/input"
import { useSidebar } from "@/components/ui/sidebar"
import { useLoaded } from "@/hooks/use-loaded"
import {
  addEntry,
  entryPath,
  MAX_ONGOING_PROJECTS,
  projectNameError,
  setProjectRoot,
  useEntries,
  useProjectsFull,
  useRecentFolders,
  type Entry,
} from "@/lib/project/entries"
import type { FileNode } from "@/lib/project/files"
import {
  errorMessage,
  filesApi,
  type ImportFile,
  type Listing,
} from "@/lib/project/files-api"

const baseName = (folder: string) =>
  folder.replace(/\/+$/, "").split("/").at(-1) ?? ""
const parentOf = (folder: string) =>
  folder.replace(/\/+$/, "").split("/").slice(0, -1).join("/") || "/"
// A name that a project can have, from the name of a folder.
const nameFrom = (folder: string) =>
  baseName(folder)
    .replace(/[^\w-]+/g, "_")
    .replace(/^_+|_+$/g, "")

// Adds a project from a folder that is already on this computer: made in this
// app or with an rtl folder it is opened as it is, anything else is copied.
export function OpenProjectDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
        {open && <OpenProject onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function OpenProject({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const { setOpenMobile } = useSidebar()
  const projects = useEntries()
  const projectsFull = useProjectsFull()
  const recent = useRecentFolders()
  const [start, setStart] = React.useState(recent.at(0))
  const [listing, setListing] = React.useState<Listing>()
  const [typedName, setTypedName] = React.useState<string>()
  const [isImporting, setIsImporting] = React.useState(false)
  const [error, setError] = React.useState("")
  const [pending, setPending] = React.useState(false)

  const name = typedName ?? (listing ? nameFrom(listing.path) : "")
  const nameError = name
    ? projectNameError(name, projects)
    : "Enter a name for the project."
  const owner = projects.find(({ rootFolder }) => rootFolder === listing?.path)
  const canOpen = !!listing && (listing.project || listing.rtl)
  const shownRecent = recent.filter(
    (folder) => !projects.some(({ rootFolder }) => rootFolder === folder)
  )

  function finish(root: string, files: FileNode[]) {
    const entry = addEntry(name)
    if (!entry) throw new Error("The project couldn't be added.")
    setProjectRoot(entry.id, root, files)
    onClose()
    setOpenMobile(false)
    navigate({ to: entryPath(entry.id) })
  }

  async function handleOpen() {
    if (!listing) return
    setPending(true)
    setError("")
    try {
      const { root, files } = await filesApi.open(listing.path)
      finish(root, files)
    } catch (reason) {
      setError(errorMessage(reason))
      setPending(false)
    }
  }

  function goTo(entry: Entry) {
    onClose()
    setOpenMobile(false)
    navigate({ to: entryPath(entry.id) })
  }

  if (isImporting && listing) {
    return (
      <ImportCopy
        source={listing.path}
        name={name}
        nameError={nameError}
        onBack={() => setIsImporting(false)}
        onDone={finish}
      />
    )
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Open Existing Project</DialogTitle>
        <DialogDescription>
          Choose the folder of a project. One made in this app or with an rtl
          folder is opened as it is. Any other one, such as a Vivado project, is
          copied into a new project, and stays as it is.
        </DialogDescription>
      </DialogHeader>

      {shownRecent.length > 0 && (
        <div className="grid min-w-0 gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            Recent folders
          </p>
          <div className="flex flex-wrap gap-1.5">
            {shownRecent.map((folder) => (
              <Button
                key={folder}
                variant={listing?.path === folder ? "secondary" : "outline"}
                size="sm"
                title={folder}
                className="max-w-full"
                onClick={() => setStart(folder)}
              >
                <FolderClockIcon />
                <span className="truncate">{baseName(folder)}</span>
              </Button>
            ))}
          </div>
        </div>
      )}

      <FileBrowser
        key={start}
        initialPath={start}
        onNavigate={(next) => {
          setListing(next)
          setTypedName(undefined)
          setError("")
        }}
      />

      {listing && (
        <p
          role="status"
          className="text-xs wrap-anywhere text-muted-foreground"
        >
          {owner
            ? `This folder is already the project ${owner.name}.`
            : listing.project
              ? "A project of this app. It is opened as it is."
              : listing.rtl
                ? "Has an rtl folder, so it is opened as it is. Nothing is written in it until you save a file or make a checkpoint."
                : listing.empty
                  ? "This folder is empty. Start a new project with Add Projects instead."
                  : "Not a project of this app. Its Verilog, memory and constraint files can be copied into a new project, and this folder stays as it is."}
        </p>
      )}

      {listing && !owner && !listing.empty && (
        <label className="grid gap-1.5 text-sm">
          Name of the project
          <Input
            value={name}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={!!nameError}
            onChange={(event) => setTypedName(event.target.value)}
          />
          <span
            className={
              nameError
                ? "text-xs text-destructive"
                : "text-xs text-muted-foreground"
            }
          >
            {nameError ?? `URL: /project/${name}`}
          </span>
        </label>
      )}

      {(error || projectsFull) && (
        <p role="alert" className="text-xs wrap-anywhere text-destructive">
          {error ||
            `There are already ${MAX_ONGOING_PROJECTS} ongoing projects. Mark one as done first.`}
        </p>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        {owner ? (
          <Button onClick={() => goTo(owner)}>
            Go to {owner.name}
            <ArrowRightIcon />
          </Button>
        ) : listing && !canOpen && !listing.empty ? (
          <Button
            disabled={!!nameError || projectsFull}
            onClick={() => setIsImporting(true)}
          >
            Import a Copy…
          </Button>
        ) : (
          <Button
            disabled={!canOpen || !!nameError || projectsFull || pending}
            onClick={handleOpen}
          >
            Open Project
          </Button>
        )}
      </DialogFooter>
    </>
  )
}

// `wanted`, or with a number when the folder already has one with that name.
function freeFolder(parent: Listing | undefined, wanted: string) {
  const isUsed = (name: string) =>
    !!parent?.entries.some((entry) => entry.name === name)
  let name = wanted
  for (let number = 2; isUsed(name); number += 1) name = `${wanted}${number}`
  return name
}

const kindTexts: Record<ImportFile["kind"], string> = {
  design: "Design",
  testbench: "Testbenches",
  header: "Headers",
  memory: "Memory files",
  constraint: "Constraints",
}

function ImportCopy({
  source,
  name,
  nameError,
  onBack,
  onDone,
}: {
  source: string
  name: string
  nameError?: string
  onBack: () => void
  onDone: (root: string, files: FileNode[]) => void
}) {
  const { value: scan, error: scanError } = useLoaded(
    React.useCallback(() => filesApi.importScan(source), [source])
  )
  const [skipped, setSkipped] = React.useState<string[]>([])
  const [parent, setParent] = React.useState<Listing>()
  const [typedFolder, setTypedFolder] = React.useState<string>()
  // Next to the folder that is copied by default, so the name can't be its own.
  const folder = typedFolder ?? freeFolder(parent, `${name || "project"}_pvc`)
  const [error, setError] = React.useState("")
  const [pending, setPending] = React.useState(false)

  const chosen = (scan?.files ?? []).filter(
    ({ from }) => !skipped.includes(from)
  )
  const target = parent && `${parent.path.replace(/\/$/, "")}/${folder}`
  const isInside =
    !!target && (target === source || target.startsWith(`${source}/`))
  const folderError = !/^[\w.+-]+$/.test(folder)
    ? "Use only letters, numbers, ., -, + and _ for the folder."
    : isInside
      ? "Choose a place outside the folder that is copied, so that it stays as it is."
      : parent?.entries.some((entry) => entry.name === folder)
        ? `${folder} already exists there.`
        : ""

  async function handleImport() {
    if (!parent) return
    setPending(true)
    setError("")
    try {
      const { root, files } = await filesApi.importProject(
        source,
        parent.path,
        folder,
        chosen.map(({ from }) => from),
        name
      )
      onDone(root, files)
    } catch (reason) {
      setError(errorMessage(reason))
      setPending(false)
    }
  }

  const groups = Object.keys(kindTexts) as ImportFile["kind"][]
  return (
    <>
      <DialogHeader>
        <DialogTitle>Import a Copy of {baseName(source)}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          The chosen files are copied into a new project. {source} stays as it
          is.
        </DialogDescription>
      </DialogHeader>

      <div className="grid max-h-[30svh] min-w-0 gap-4 overflow-auto rounded-lg border p-3">
        {!scan ? (
          <p
            className={
              scanError
                ? "text-sm text-destructive"
                : "text-sm text-muted-foreground"
            }
          >
            {scanError ?? "Looking for files…"}
          </p>
        ) : scan.files.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No Verilog, memory or constraint files in this folder.
          </p>
        ) : (
          <>
            {(scan.isVivado || scan.tops.length > 0) && (
              <p className="text-xs wrap-anywhere text-muted-foreground">
                {scan.isVivado &&
                  "A Vivado project: the files it uses from other folders are here too, and what Vivado made itself is left out. "}
                {scan.tops.length > 0 &&
                  `Top ${scan.tops.length > 1 ? "modules" : "module"}: ${scan.tops.slice(0, 5).join(", ")}.`}
              </p>
            )}
            {groups.map((kind) => {
              const files = scan.files.filter((file) => file.kind === kind)
              if (!files.length) return null
              return (
                <fieldset key={kind} className="grid min-w-0 gap-1">
                  <legend className="mb-1 text-xs font-medium text-muted-foreground">
                    {kindTexts[kind]} ({files.length})
                  </legend>
                  {files.map(({ from, shown, to }) => (
                    <label
                      key={from}
                      title={from}
                      className="flex min-w-0 items-center gap-2 font-mono text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={!skipped.includes(from)}
                        className="size-3.5 shrink-0 accent-foreground"
                        onChange={(event) =>
                          setSkipped(
                            event.target.checked
                              ? skipped.filter((item) => item !== from)
                              : [...skipped, from]
                          )
                        }
                      />
                      <span className="min-w-0 flex-1 truncate">{shown}</span>
                      <ArrowRightIcon className="size-3 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{to}</span>
                    </label>
                  ))}
                </fieldset>
              )
            })}
            {scan.isCut && (
              <p className="text-xs text-destructive">
                There are more files than can be listed. Choose a smaller
                folder.
              </p>
            )}
          </>
        )}
      </div>

      <div className="grid min-w-0 gap-2">
        <p className="text-sm">New project folder, inside:</p>
        <FileBrowser initialPath={parentOf(source)} onNavigate={setParent} />
        <label className="grid gap-1.5 text-sm">
          Folder name
          <Input
            value={folder}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={!!folderError}
            onChange={(event) => setTypedFolder(event.target.value)}
          />
          <span
            className={
              folderError
                ? "text-xs wrap-anywhere text-destructive"
                : "text-xs wrap-anywhere text-muted-foreground"
            }
          >
            {folderError || target}
          </span>
        </label>
      </div>

      {(error || nameError) && (
        <p role="alert" className="text-xs wrap-anywhere text-destructive">
          {error || nameError}
        </p>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button
          disabled={
            !scan ||
            !chosen.length ||
            !parent ||
            !!folderError ||
            !!nameError ||
            pending
          }
          onClick={handleImport}
        >
          Import {chosen.length} {chosen.length === 1 ? "File" : "Files"}
        </Button>
      </DialogFooter>
    </>
  )
}
