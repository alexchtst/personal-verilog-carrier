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
  type EntryKind,
} from "@/lib/project/entries"

const text = {
  projects: { title: "Add Project", placeholder: "e.g. riscv-core" },
  docs: { title: "Add Tech Documentation", placeholder: "e.g. AXI4 Protocol" },
}

export function AddEntryDialog({
  kind,
  open,
  onOpenChange,
}: {
  kind: EntryKind
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const navigate = useNavigate()
  const { setOpenMobile } = useSidebar()
  const projects = useEntries("projects")
  const projectsFull = useProjectsFull()
  const isProject = kind === "projects"

  function handleSubmit(name: string) {
    const entry = addEntry(kind, name)
    if (!entry) return
    onOpenChange(false)
    setOpenMobile(false)
    navigate({ to: entryPath(kind, entry.id) })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{text[kind].title}</DialogTitle>
        </DialogHeader>
        <NameForm
          placeholder={text[kind].placeholder}
          getError={
            isProject ? (name) => projectNameError(name, projects) : undefined
          }
          getHint={
            isProject
              ? (name) => `URL: /project/${name || "project-name"}`
              : undefined
          }
          // Can become full while the dialog is open, from another tab.
          disabled={isProject && projectsFull}
          onSubmit={handleSubmit}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}
