import * as React from "react"
import {
  CircleMinusIcon,
  EllipsisIcon,
  ReplaceIcon,
  Trash2Icon,
} from "lucide-react"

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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { removeProjectPath } from "@/lib/project/entries"
import { fileName, isEditable, isMemory } from "@/lib/project/files"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import {
  closeFile,
  closeSavedFile,
  refreshFile,
} from "@/lib/project/open-files"

// Actions on a file row: rtl and tb get all of them, memory only Delete,
// and files elsewhere in the root can only be removed from the list.
export function FileMenu({
  path,
  root,
  projectId,
  className,
}: {
  path: string
  root: string
  projectId: string
  className: string
}) {
  const [dialog, setDialog] = React.useState<"replace" | "delete">()
  // Keeps the content in place while the dialog animates out.
  const [shown, setShown] = React.useState<"replace" | "delete">("delete")
  const editable = isEditable(path)
  const memory = isMemory(path)

  function open(next: "replace" | "delete") {
    setShown(next)
    setDialog(next)
  }
  const close = () => setDialog(undefined)
  const props = { path, root, projectId, onClose: close }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          title="File actions"
          aria-label={`Actions for ${path}`}
          className={className}
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-fit" align="start">
          {editable && (
            <DropdownMenuItem onClick={() => open("replace")}>
              <ReplaceIcon />
              Replace
            </DropdownMenuItem>
          )}
          {!memory && (
            <DropdownMenuItem
              onClick={() => {
                removeProjectPath(projectId, path)
                closeSavedFile(root, path)
              }}
            >
              <CircleMinusIcon />
              Remove from Project
            </DropdownMenuItem>
          )}
          {(editable || memory) && (
            <DropdownMenuItem
              variant="destructive"
              onClick={() => open("delete")}
            >
              <Trash2Icon />
              Delete
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={!!dialog} onOpenChange={(isOpen) => !isOpen && close()}>
        <DialogContent>
          {shown === "replace" ? (
            <ReplaceForm {...props} />
          ) : (
            <DeleteForm {...props} />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

type FormProps = {
  path: string
  root: string
  projectId: string
  onClose: () => void
}

function ReplaceForm({ path, root, onClose }: FormProps) {
  const [source, setSource] = React.useState("")
  const [error, setError] = React.useState("")

  async function handleReplace() {
    try {
      await filesApi.replace(root, path, source)
      onClose()
      refreshFile(root, path)
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Replace {fileName(path)}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          The contents of {path} on your computer will be overwritten with the
          file you choose. The name stays the same. This can't be undone.
        </DialogDescription>
      </DialogHeader>
      <FileBrowser
        initialPath={root}
        selected={source ? [source] : []}
        onToggleFile={(next) => {
          setError("")
          setSource(next === source ? "" : next)
        }}
      />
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
          variant="destructive"
          disabled={!source}
          onClick={handleReplace}
        >
          Replace
        </Button>
      </DialogFooter>
    </>
  )
}

function DeleteForm({ path, root, projectId, onClose }: FormProps) {
  const [error, setError] = React.useState("")

  async function handleDelete() {
    try {
      await filesApi.delete(root, path)
      onClose()
      removeProjectPath(projectId, path)
      closeFile(root, path)
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Delete {fileName(path)}?</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {root}/{path} will be permanently deleted from your computer. This
          can't be undone.
        </DialogDescription>
      </DialogHeader>
      {error && (
        <p role="alert" className="text-xs wrap-anywhere text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="destructive" onClick={handleDelete}>
          Delete
        </Button>
      </DialogFooter>
    </>
  )
}
