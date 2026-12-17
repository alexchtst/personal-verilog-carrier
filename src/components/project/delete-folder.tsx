import * as React from "react"
import { Trash2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { removeProjectPath } from "@/lib/project/entries"
import { fileName, type FileNode } from "@/lib/project/files"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import { closeFolderFiles } from "@/lib/project/open-files"

// Delete button on a folder row. Shows every file on disk that goes with it,
// because the folder can hold files that aren't listed in the project.
export function DeleteFolder({
  folder,
  files,
  root,
  projectId,
  className,
}: {
  folder: string
  files: FileNode[]
  root: string
  projectId: string
  className: string
}) {
  const [open, setOpen] = React.useState(false)
  const [paths, setPaths] = React.useState<string[]>()
  const [error, setError] = React.useState("")
  const [pending, setPending] = React.useState(false)

  async function handleOpen() {
    setPaths(undefined)
    setError("")
    setOpen(true)
    try {
      setPaths((await filesApi.folderFiles(root, folder)).paths)
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  async function handleDelete() {
    setPending(true)
    try {
      await filesApi.deleteFolder(root, folder)
      setOpen(false)
      closeFolderFiles(root, folder)
      removeProjectPath(projectId, folder)
    } catch (reason) {
      setError(errorMessage(reason))
    }
    setPending(false)
  }

  return (
    <>
      <button
        type="button"
        title="Delete Folder"
        aria-label={`Delete folder ${folder}`}
        className={className}
        onClick={handleOpen}
      >
        <Trash2Icon />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete folder {fileName(folder)}?</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {root}/{folder} and everything in it will be permanently deleted
              from your computer. This can't be undone.
            </DialogDescription>
          </DialogHeader>
          {paths && (
            <div className="grid min-w-0 gap-2 text-sm">
              <p>
                {paths.length
                  ? `Files that will be deleted (${paths.length}):`
                  : "There are no files in this folder."}
              </p>
              {paths.length > 0 && (
                <ul className="max-h-40 overflow-y-auto rounded-lg border px-3 py-2 text-xs wrap-anywhere">
                  {paths.map((path) => (
                    <li key={path} className="py-0.5">
                      {path}
                      {!files.some((file) => file.path === path) && (
                        <span className="text-muted-foreground">
                          {" "}
                          (not shown in the project)
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="text-xs wrap-anywhere text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!paths || pending}
              onClick={handleDelete}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
