import { MemoryStickIcon, WorkflowIcon } from "lucide-react"

import { NavLink } from "@/components/common/nav-link"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { entryPath, type Entry } from "@/lib/project/entries"

// The "Generator" section of the project sidebar.
export function ProjectGenerators({ project }: { project: Entry }) {
  const { rootFolder: root } = project

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          disabled={!root}
          render={
            root ? (
              <NavLink
                url={`${entryPath("projects", project.id)}/memory-generator`}
              />
            ) : undefined
          }
        >
          <MemoryStickIcon />
          <span>Memory Generator</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton
          disabled={!root}
          render={
            root ? (
              <NavLink
                url={`${entryPath("projects", project.id)}/flow-generator`}
              />
            ) : undefined
          }
        >
          <WorkflowIcon />
          <span>Flow Generator</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
