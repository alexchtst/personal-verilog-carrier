import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import {
  CalendarDaysIcon,
  CircleCheckIcon,
  EllipsisVerticalIcon,
  FlagIcon,
  FlagOffIcon,
  RotateCcwIcon,
  Trash2Icon,
} from "lucide-react"

import { NavLink } from "@/components/common/nav-link"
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useCurrentEntry } from "@/hooks/use-current-entry"
import {
  MAX_ONGOING_PROJECTS,
  MAX_PRIORITIES,
  deleteEntry,
  setPriority,
  setProjectDone,
  usePrioritiesFull,
  useProjectsFull,
} from "@/lib/project/entries"
import { closeAllFiles, useHasUnsaved } from "@/lib/project/open-files"

// Options menu in the page header, shared by projects and documentation.
export function EntryMenu() {
  const navigate = useNavigate()
  const [deleteOpen, setDeleteOpen] = React.useState(false)
  const current = useCurrentEntry()
  const prioritiesFull = usePrioritiesFull()
  const projectsFull = useProjectsFull()
  const hasUnsaved = useHasUnsaved(current?.entry?.rootFolder)
  if (!current?.entry) return null

  const { kind, entry, path } = current
  const flagBlocked = !entry.priority && prioritiesFull
  const reopenBlocked = entry.done && projectsFull

  async function handleDelete() {
    // Leave the page first so it doesn't flash "Page not found".
    await navigate({ to: "/" })
    deleteEntry(kind, entry.id)
    if (entry.rootFolder) closeAllFiles(entry.rootFolder)
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" />}>
          <EllipsisVerticalIcon />
          <span className="sr-only">Options</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-fit" align="end">
          {!entry.done && (
            <DropdownMenuItem
              disabled={flagBlocked}
              onClick={() => setPriority(kind, entry.id, !entry.priority)}
            >
              {entry.priority ? <FlagOffIcon /> : <FlagIcon />}
              {entry.priority ? "Remove from Priorities" : "Add to Priorities"}
            </DropdownMenuItem>
          )}
          {!entry.done && flagBlocked && (
            <p className="max-w-56 px-3 pb-2 text-xs text-muted-foreground">
              All {MAX_PRIORITIES} priorities are in use. Remove one to flag
              this.
            </p>
          )}
          {kind === "projects" && (
            <DropdownMenuItem
              disabled={reopenBlocked}
              onClick={() => setProjectDone(entry.id, !entry.done)}
            >
              {entry.done ? <RotateCcwIcon /> : <CircleCheckIcon />}
              {entry.done ? "Reopen Project" : "Mark as Done"}
            </DropdownMenuItem>
          )}
          {reopenBlocked && (
            <p className="max-w-56 px-3 pb-2 text-xs text-muted-foreground">
              You already have {MAX_ONGOING_PROJECTS} ongoing projects. Finish
              one to reopen this.
            </p>
          )}
          <DropdownMenuItem render={<NavLink url={`${path}/notes`} />}>
            <CalendarDaysIcon />
            Notes and Schedule
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2Icon />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Delete {kind === "projects" ? "project" : "documentation"}?
            </DialogTitle>
            <DialogDescription className="wrap-anywhere">
              "{entry.name}" will be permanently deleted. This can't be undone.
              {entry.rootFolder &&
                " The files on your computer aren't touched."}
              {hasUnsaved && " Unsaved changes in the editor will be lost."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
