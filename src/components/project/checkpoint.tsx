import * as React from "react"
import { HistoryIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { SidebarMenuButton } from "@/components/ui/sidebar"
import { showBanner } from "@/lib/banner"
import {
  errorMessage,
  filesApi,
  type Checkpoint,
} from "@/lib/project/files-api"
import { saveAllFiles, useHasUnsaved } from "@/lib/project/open-files"

type Status =
  | { step: "unsaved" | "working" }
  | { step: "failed"; error: string }
  | { step: "done"; checkpoint: Checkpoint }

// Copies the files that changed since the last checkpoint to .chkpt/<date>_<time>.
export function CheckpointButton({ root }: { root?: string }) {
  const [open, setOpen] = React.useState(false)
  const [status, setStatus] = React.useState<Status>({ step: "working" })
  const hasUnsaved = useHasUnsaved(root)

  async function create(saveFirst: boolean) {
    if (!root) return
    setStatus({ step: "working" })
    try {
      if (saveFirst) {
        const failed = await saveAllFiles(root)
        if (failed.length) {
          throw new Error(
            `No checkpoint was made, because these files couldn't be saved: ${failed.join(", ")}. Open them to see why.`
          )
        }
      }
      setStatus({ step: "done", checkpoint: await filesApi.checkpoint(root) })
      // Sealed, in Brainrot Mode. It takes the place of the editors' save
      // banners, from saving the files first.
      for (const banner of document.querySelectorAll(".fx-banner")) {
        banner.remove()
      }
      showBanner("page", "ふういん", "FUIN", {
        tone: "red",
        shake: true,
        lang: "ja",
      })
    } catch (reason) {
      setStatus({ step: "failed", error: errorMessage(reason) })
    }
  }

  function handleClick() {
    setOpen(true)
    if (hasUnsaved) setStatus({ step: "unsaved" })
    else create(false)
  }

  return (
    <>
      <SidebarMenuButton disabled={!root} onClick={handleClick}>
        <HistoryIcon />
        <span>Checkpoint</span>
      </SidebarMenuButton>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {status.step === "unsaved" ? (
            <>
              <DialogHeader>
                <DialogTitle>Save your changes first?</DialogTitle>
                <DialogDescription>
                  Some open files have unsaved changes. A checkpoint only
                  contains what is saved.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button variant="outline" onClick={() => create(false)}>
                  Continue Without Saving
                </Button>
                <Button onClick={() => create(true)}>Save All</Button>
              </DialogFooter>
            </>
          ) : (
            <>
              {status.step === "done" ? (
                <Result checkpoint={status.checkpoint} />
              ) : (
                <DialogHeader>
                  <DialogTitle>Checkpoint</DialogTitle>
                  {status.step === "failed" ? (
                    <p
                      role="alert"
                      className="text-sm wrap-anywhere text-destructive"
                    >
                      {status.error}
                    </p>
                  ) : (
                    <DialogDescription>Comparing files…</DialogDescription>
                  )}
                </DialogHeader>
              )}
              <DialogFooter>
                <Button
                  disabled={status.step === "working"}
                  onClick={() => setOpen(false)}
                >
                  Close
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

function Result({ checkpoint }: { checkpoint: Checkpoint }) {
  const { folder, first, added, changed, deleted } = checkpoint
  if (!folder) {
    return (
      <DialogHeader>
        <DialogTitle>Nothing to copy</DialogTitle>
        <DialogDescription>
          {first
            ? "There are no files in this project yet."
            : "No files have changed since the last checkpoint."}
        </DialogDescription>
      </DialogHeader>
    )
  }

  const files = [
    ...changed.map((path) => ({ path, label: "changed" })),
    ...added.map((path) => ({ path, label: first ? "" : "new" })),
    ...deleted.map((path) => ({ path, label: "deleted, not copied" })),
  ]
  return (
    <>
      <DialogHeader>
        <DialogTitle>Checkpoint created</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {first
            ? `This is the first checkpoint, so all files were copied to ${folder} as the initial state.`
            : `The files that changed since the last checkpoint were copied to ${folder}.`}
        </DialogDescription>
      </DialogHeader>
      <ul className="max-h-60 min-w-0 overflow-y-auto rounded-lg border px-3 py-2 text-xs wrap-anywhere">
        {files.map(({ path, label }) => (
          <li key={path} className="py-0.5">
            {path}
            {label && <span className="text-muted-foreground"> ({label})</span>}
          </li>
        ))}
      </ul>
    </>
  )
}
