import * as React from "react"
import { CpuIcon, ScanEyeIcon, StickyNoteIcon } from "lucide-react"

import { NavLink } from "@/components/common/nav-link"
import { VivadoDialog } from "@/components/project/vivado-dialog"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { entryPath, type Entry } from "@/lib/project/entries"

// The "Tools" section of the project sidebar.
export function ProjectTools({ project }: { project: Entry }) {
  const path = entryPath(project.id)
  const root = project.rootFolder
  const canOpen = !!root
  const [exporting, setExporting] = React.useState(false)

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          disabled={!canOpen}
          render={canOpen ? <NavLink url={`${path}/behavior`} /> : undefined}
        >
          <ScanEyeIcon />
          <span>Behavior Inspector</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton
          disabled={!canOpen}
          render={canOpen ? <NavLink url={`${path}/notes`} /> : undefined}
        >
          <StickyNoteIcon />
          <span>Notes</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton
          disabled={!canOpen}
          onClick={() => setExporting(true)}
        >
          <CpuIcon />
          <span>Export to Vivado</span>
        </SidebarMenuButton>
        {root && (
          <VivadoDialog
            root={root}
            projectId={project.id}
            open={exporting}
            onOpenChange={setExporting}
          />
        )}
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
