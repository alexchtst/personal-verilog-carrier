import { useNavigate } from "@tanstack/react-router"

import { NameForm } from "@/components/common/name-form"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useSidebar } from "@/components/ui/sidebar"
import {
  addEntry,
  entryPath,
  projectNameError,
  useEntries,
  useProjectsFull,
} from "@/lib/project/entries"

export function AddEntryDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const navigate = useNavigate()
  const { setOpenMobile } = useSidebar()
  const projects = useEntries()
  const projectsFull = useProjectsFull()

  function handleSubmit(name: string) {
    const entry = addEntry(name)
    if (!entry) return
    onOpenChange(false)
    setOpenMobile(false)
    navigate({ to: entryPath(entry.id) })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add Project</DialogTitle>
        </DialogHeader>
        <NameForm
          placeholder="e.g. riscv-core"
          getError={(name) => projectNameError(name, projects)}
          getHint={(name) => `URL: /project/${name || "project-name"}`}
          // Can become full while the dialog is open, from another tab.
          disabled={projectsFull}
          onSubmit={handleSubmit}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}
