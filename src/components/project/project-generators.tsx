import { FlaskConicalIcon, MemoryStickIcon, WorkflowIcon } from "lucide-react"

import { NavLink } from "@/components/common/nav-link"
import { TestbenchMenu } from "@/components/testbench/testbench-menu"
import { DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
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
      <SidebarMenuItem>
        {root ? (
          <TestbenchMenu root={root} projectId={project.id}>
            <DropdownMenuTrigger
              render={
                <SidebarMenuButton title="Memory Reader, Data Streamer or Testbench" />
              }
            >
              <FlaskConicalIcon />
              <span>Testbench</span>
            </DropdownMenuTrigger>
          </TestbenchMenu>
        ) : (
          <SidebarMenuButton disabled>
            <FlaskConicalIcon />
            <span>Testbench</span>
          </SidebarMenuButton>
        )}
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
