import * as React from "react"
import { FileInputIcon, FolderRootIcon } from "lucide-react"

import { CheckpointButton } from "@/components/project/checkpoint"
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
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import {
  addProjectFiles,
  setProjectRoot,
  type Entry,
} from "@/lib/project/entries"
import { childrenOf, isEditable, type FileNode } from "@/lib/project/files"
import { errorMessage, filesApi, type Listing } from "@/lib/project/files-api"
import { closeAllFiles, useHasUnsaved } from "@/lib/project/open-files"

// The "Options" section of the project sidebar.
export function ProjectOptions({ project }: { project: Entry }) {
  const { rootFolder: root } = project
  const [rootOpen, setRootOpen] = React.useState(false)
  const [filesOpen, setFilesOpen] = React.useState(false)
  // Reopens the file picker where the last files came from.
  const [sourceFolder, setSourceFolder] = React.useState<string>()

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton onClick={() => setRootOpen(true)}>
          <FolderRootIcon />
          <span>Set Root Project</span>
        </SidebarMenuButton>
        {root && (
          <p
            title={root}
            className="truncate px-3 pb-1 pl-9 text-xs text-sidebar-foreground/70"
          >
            {root}
          </p>
        )}
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton disabled={!root} onClick={() => setFilesOpen(true)}>
          <FileInputIcon />
          <span>Add Existing Files</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <CheckpointButton root={root} />
      </SidebarMenuItem>

      <Dialog open={rootOpen} onOpenChange={setRootOpen}>
        <DialogContent>
          <RootForm project={project} onClose={() => setRootOpen(false)} />
        </DialogContent>
      </Dialog>
      {root && (
        <Dialog open={filesOpen} onOpenChange={setFilesOpen}>
          <DialogContent>
            <AddFilesForm
              projectId={project.id}
              root={root}
              files={project.files ?? []}
              initialPath={sourceFolder}
              onNavigate={(listing) => setSourceFolder(listing.path)}
              onClose={() => setFilesOpen(false)}
            />
          </DialogContent>
        </Dialog>
      )}
    </SidebarMenu>
  )
}

function RootForm({
  project,
  onClose,
}: {
  project: Entry
  onClose: () => void
}) {
  const [listing, setListing] = React.useState<Listing>()
  const [error, setError] = React.useState("")
  const [pending, setPending] = React.useState(false)
  const hasUnsaved = useHasUnsaved(project.rootFolder)

  // Choosing the current root again only reads its files again.
  const isOther = !!project.rootFolder && listing?.path !== project.rootFolder

  async function handleSet({ path, empty }: Listing) {
    setPending(true)
    try {
      const { root, files } = empty
        ? await filesApi.init(path, project.name)
        : await filesApi.open(path)
      setProjectRoot(project.id, root, files)
      if (project.rootFolder && project.rootFolder !== root) {
        closeAllFiles(project.rootFolder)
      }
      onClose()
    } catch (reason) {
      setError(errorMessage(reason))
      setPending(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Set Root Project</DialogTitle>
        <DialogDescription>
          Choose an empty folder to start a new project, or a folder with
          checkpoints (.chkpt) or an rtl folder to continue an existing one.
          {isOther &&
            " The current root stays on your computer, but this project will no longer use it."}
          {isOther &&
            hasUnsaved &&
            " Unsaved changes in the editor will be lost."}
        </DialogDescription>
      </DialogHeader>
      <FileBrowser
        initialPath={project.rootFolder}
        onNavigate={(next) => {
          setListing(next)
          setError("")
        }}
      />
      {error ? (
        <p role="alert" className="text-xs wrap-anywhere text-destructive">
          {error}
        </p>
      ) : (
        listing && (
          <p className="text-xs text-muted-foreground">
            {listing.empty
              ? "This folder is empty. The project's folders and template files will be created in it."
              : listing.project
                ? "This folder has checkpoints. Its files will be opened as they are."
                : listing.rtl
                  ? "This folder has an rtl folder. Its files will be opened as they are."
                  : "This folder has no checkpoints and no rtl folder, so it can't be used. Import a copy of it with Open Existing Project."}
          </p>
        )
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={
            !(listing?.empty || listing?.project || listing?.rtl) || pending
          }
          onClick={() => listing && handleSet(listing)}
        >
          {listing?.project || listing?.rtl
            ? "Open Project"
            : "Use This Folder"}
        </Button>
      </DialogFooter>
    </>
  )
}

// rtl and tb with all their subfolders, as targets for copied files.
function editableFolders(files: FileNode[], folder = ""): string[] {
  return childrenOf(files, folder)
    .filter((node) => node.folder && isEditable(node.path))
    .flatMap(({ path }) => [path, ...editableFolders(files, path)])
}

function AddFilesForm({
  projectId,
  root,
  files,
  initialPath,
  onNavigate,
  onClose,
}: {
  projectId: string
  root: string
  files: FileNode[]
  initialPath?: string
  onNavigate: (listing: Listing) => void
  onClose: () => void
}) {
  const [selected, setSelected] = React.useState<string[]>([])
  const [folder, setFolder] = React.useState("")
  const [error, setError] = React.useState("")
  const [pending, setPending] = React.useState(false)

  function toggle(path: string) {
    setError("")
    setSelected((current) =>
      current.includes(path)
        ? current.filter((item) => item !== path)
        : [...current, path]
    )
  }

  async function handleAdd() {
    setPending(true)
    try {
      const { paths } = await filesApi.add(root, selected, folder)
      addProjectFiles(
        projectId,
        paths.map((path) => ({ path }))
      )
      onClose()
    } catch (reason) {
      setError(errorMessage(reason))
      setPending(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Add Existing Files</DialogTitle>
        <DialogDescription>
          Choose one or more files, then the folder to copy them to. The
          original files are never moved or changed.
        </DialogDescription>
      </DialogHeader>
      <FileBrowser
        initialPath={initialPath}
        selected={selected}
        onToggleFile={toggle}
        onNavigate={onNavigate}
      />
      <label className="flex items-center gap-2">
        <span className="shrink-0">Copy to</span>
        <select
          value={folder}
          onChange={(event) => {
            setError("")
            setFolder(event.target.value)
          }}
          className="h-8 min-w-0 flex-1 rounded-lg border bg-background px-2 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="" disabled>
            Choose a folder
          </option>
          {editableFolders(files).map((path) => (
            <option key={path}>{path}</option>
          ))}
        </select>
      </label>
      {error && (
        <p role="alert" className="text-xs wrap-anywhere text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={!selected.length || !folder || pending}
          onClick={handleAdd}
        >
          {selected.length ? `Copy (${selected.length})` : "Copy"}
        </Button>
      </DialogFooter>
    </>
  )
}
