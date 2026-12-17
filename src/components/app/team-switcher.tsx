"use client"

import * as React from "react"

import { AddEntryDialog } from "@/components/app/add-entry-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import {
  MAX_ONGOING_PROJECTS,
  useEntries,
  useProjectsFull,
  type EntryKind,
} from "@/lib/project/entries"
import { ChevronsUpDownIcon, FilePlusIcon, FolderPlusIcon } from "lucide-react"

export function TeamSwitcher({
  team,
}: {
  team: {
    name: string
    logo: React.ReactNode
    description: string
  }
}) {
  const { isMobile } = useSidebar()
  const ongoing = useEntries("projects").filter((project) => !project.done)
  const projectsFull = useProjectsFull()
  const [dialogKind, setDialogKind] = React.useState<EntryKind>("projects")
  const [dialogOpen, setDialogOpen] = React.useState(false)

  function openDialog(kind: EntryKind) {
    setDialogKind(kind)
    setDialogOpen(true)
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                className="data-open:bg-sidebar-accent data-open:text-sidebar-accent-foreground"
              />
            }
          >
            <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
              {team.logo}
            </div>
            <div className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate font-medium">{team.name}</span>
              <span className="truncate text-xs">{team.description}</span>
            </div>
            <ChevronsUpDownIcon className="ml-auto" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-fit"
            align="start"
            side={isMobile ? "bottom" : "right"}
            sideOffset={4}
          >
            <DropdownMenuItem
              disabled={projectsFull}
              onClick={() => openDialog("projects")}
            >
              <FolderPlusIcon />
              Add Projects
              <DropdownMenuShortcut>
                {ongoing.length}/{MAX_ONGOING_PROJECTS}
              </DropdownMenuShortcut>
            </DropdownMenuItem>
            {projectsFull && (
              <p className="max-w-56 px-3 pb-2 text-xs text-muted-foreground">
                Mark an ongoing project as done to add a new one.
              </p>
            )}
            <DropdownMenuItem onClick={() => openDialog("docs")}>
              <FilePlusIcon />
              Add Tech Documentation
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <AddEntryDialog
          kind={dialogKind}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
        />
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
