import { CalendarClockIcon, ScanEyeIcon } from "lucide-react"

import { NavLink } from "@/components/common/nav-link"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { entryPath, type Entry } from "@/lib/project/entries"

// The "Tools" section of the project sidebar.
export function ProjectTools({ project }: { project: Entry }) {
  const path = entryPath("projects", project.id)
  const canOpen = !!project.rootFolder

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
          title="Workflows, schedule, status and notes"
          render={canOpen ? <NavLink url={`${path}/scheduling`} /> : undefined}
        >
          <CalendarClockIcon />
          <span>Scheduling</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
