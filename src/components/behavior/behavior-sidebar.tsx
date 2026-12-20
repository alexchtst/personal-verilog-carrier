import { useParams } from "@tanstack/react-router"
import {
  ActivityIcon,
  ArrowLeftIcon,
  BoxIcon,
  CodeIcon,
  ListTreeIcon,
  RefreshCwIcon,
  TableIcon,
  TriangleAlertIcon,
  WorkflowIcon,
  type LucideIcon,
} from "lucide-react"

import { MODULE_DRAG_TYPE } from "@/components/flow/flow-sidebar"
import { NavLink } from "@/components/common/nav-link"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarRail,
} from "@/components/ui/sidebar"
import {
  behaviorViews,
  viewOf,
  type BehaviorView,
} from "@/lib/behavior/behavior-store"
import { entryPath, type Entry } from "@/lib/project/entries"
import { loadProject, useFlow } from "@/lib/flow/flow-store"

const icons: Record<BehaviorView, LucideIcon> = {
  canvas: WorkflowIcon,
  signals: ListTreeIcon,
  code: CodeIcon,
  wave: ActivityIcon,
  table: TableIcon,
}

// The modules of the project, to click or to drag to the canvas, with the pages of
// the open one below it.
export function BehaviorSidebar({ project }: { project: Entry }) {
  const { rootFolder: root } = project
  const { module: openName, view } = useParams({ strict: false })
  const { modules, loading, modulesError } = useFlow()
  const path = entryPath("projects", project.id)
  const own = modules.filter(({ builtIn, testbench }) => !builtIn && !testbench)
  const openView = viewOf(view)

  return (
    <Sidebar>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              title={`Back to ${project.name}`}
              render={<NavLink url={path} />}
            >
              <ArrowLeftIcon />
              <span>Back to {project.name}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Modules</SidebarGroupLabel>
          <SidebarGroupAction
            title="Read the Verilog files again"
            disabled={!root || loading}
            onClick={() => root && loadProject(root)}
          >
            <RefreshCwIcon className={loading ? "animate-spin" : undefined} />
            <span className="sr-only">Read the Verilog files again</span>
          </SidebarGroupAction>
          <SidebarGroupContent>
            <SidebarMenu>
              {own.map(({ name, file, error }) => (
                <SidebarMenuItem key={name}>
                  <SidebarMenuButton
                    title={error ? `${file}\n\n${error}` : file}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData(MODULE_DRAG_TYPE, name)
                      event.dataTransfer.effectAllowed = "copyLink"
                    }}
                    render={<NavLink url={`${path}/behavior/${name}`} />}
                  >
                    {error ? (
                      <TriangleAlertIcon className="text-destructive" />
                    ) : (
                      <BoxIcon />
                    )}
                    <span>{name}</span>
                  </SidebarMenuButton>
                  {name === openName && (
                    <SidebarMenuSub className="mr-0 pr-0">
                      {behaviorViews.map((item) => {
                        const Icon = icons[item]
                        return (
                          <SidebarMenuItem key={item}>
                            <SidebarMenuButton
                              size="sm"
                              className="capitalize"
                              isActive={item === openView}
                              render={
                                <NavLink
                                  url={`${path}/behavior/${name}/${item}`}
                                />
                              }
                            >
                              <Icon />
                              <span>{item}</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        )
                      })}
                    </SidebarMenuSub>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
            {own.length === 0 && (
              <p className="px-3 py-1 text-sm text-sidebar-foreground/70">
                {loading ? "Reading the files…" : "No modules in rtl yet"}
              </p>
            )}
            {modulesError && (
              <p className="px-3 py-1 text-sm wrap-anywhere text-sidebar-foreground/70">
                {modulesError}
              </p>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
