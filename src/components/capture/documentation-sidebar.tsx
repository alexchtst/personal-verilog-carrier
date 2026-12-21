import * as React from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import {
  ArrowLeftIcon,
  ChevronsUpDownIcon,
  FolderOpenIcon,
  RotateCwIcon,
} from "lucide-react"

import { NavLink } from "@/components/common/nav-link"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import {
  chosenItem,
  kindIds,
  refreshItems,
  useCaptureItems,
} from "@/lib/capture/capture-items"
import { snapshotPath, kinds, useSnapshot } from "@/lib/capture/capture-kinds"
import type { Entry } from "@/lib/project/entries"

// Like the sidebar of the Memory Generator: what to capture as icons on the
// left; the project, and its modules for that next to them.
export function SnapshotSidebar() {
  const { projects, project, kind, itemId } = useSnapshot()
  const { setOpen } = useSidebar()
  const [query, setQuery] = React.useState("")
  const { value: items, error } = useCaptureItems(project?.rootFolder, kind)
  const chosen = items && chosenItem(items, itemId)

  const { text, items: noun, empty } = kinds[kind]
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = (items ?? []).filter(({ name, detail }) =>
    words.every((word) => `${name} ${detail}`.toLowerCase().includes(word))
  )

  return (
    <Sidebar collapsible="icon" className="overflow-hidden">
      {/* Keeps the two next to each other on phones too. */}
      <div className="flex min-h-0 w-full flex-1">
        <Sidebar
          collapsible="none"
          className="w-[calc(var(--sidebar-width-icon,3rem)+1px)]! shrink-0 border-r"
        >
          <SidebarHeader>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip={{ children: "Back to Home", hidden: false }}
                  render={<NavLink url="/" />}
                >
                  <ArrowLeftIcon />
                  <span className="sr-only">Back to Home</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup className="px-2">
              <SidebarGroupContent>
                <SidebarMenu>
                  {kindIds.map((id) => {
                    const { text, icon: Icon } = kinds[id]
                    return (
                      <SidebarMenuItem key={id}>
                        <SidebarMenuButton
                          tooltip={{ children: text, hidden: false }}
                          isActive={id === kind}
                          render={
                            // Not a NavLink: that closes the sidebar on phones,
                            // and the next step is choosing a module in it.
                            <Link
                              to={snapshotPath(project?.id, id)}
                              onClick={() => {
                                setQuery("")
                                setOpen(true)
                              }}
                            />
                          }
                        >
                          <Icon />
                          <span className="sr-only">{text}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    )
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>

        <Sidebar collapsible="none" className="min-w-0 flex-1">
          <SidebarHeader className="gap-3.5 border-b p-4">
            <ProjectPicker projects={projects} project={project} />
            <div className="flex items-center gap-2">
              <div className="mr-auto text-base font-medium text-foreground">
                {text}
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                title="Read the project again"
                aria-label="Read the project again"
                disabled={!project}
                onClick={refreshItems}
              >
                <RotateCwIcon />
              </Button>
            </div>
            <SidebarInput
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={`Search ${noun}...`}
              aria-label={`Search ${noun}`}
            />
          </SidebarHeader>
          <SidebarContent className="gap-0">
            {project &&
              found.map(({ id, name, detail }) => (
                <NavLink
                  key={id}
                  url={snapshotPath(project.id, kind, id)}
                  aria-current={id === chosen?.id ? "page" : undefined}
                  className={cn(
                    "flex flex-col gap-1 border-b p-4 text-sm leading-tight ring-sidebar-ring outline-hidden ring-inset hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2",
                    id === chosen?.id &&
                      "bg-sidebar-accent text-sidebar-accent-foreground"
                  )}
                >
                  <span className="font-medium wrap-anywhere">{name}</span>
                  <span className="text-xs wrap-anywhere">{detail}</span>
                </NavLink>
              ))}
            {(!project || !found.length) && (
              <p className="p-4 text-sm text-sidebar-foreground/70">
                {!project
                  ? "No projects with a folder yet."
                  : error
                    ? error
                    : !items
                      ? "Loading…"
                      : items.length
                        ? "Nothing found."
                        : empty}
              </p>
            )}
          </SidebarContent>
        </Sidebar>
      </div>
    </Sidebar>
  )
}

// The one button that changes the project.
function ProjectPicker({
  projects,
  project,
}: {
  projects: Entry[]
  project?: Entry
}) {
  const navigate = useNavigate()
  const { kind } = useSnapshot()
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={!projects.length}
            render={
              <SidebarMenuButton
                size="lg"
                className="border data-open:bg-sidebar-accent data-open:text-sidebar-accent-foreground"
              />
            }
          >
            <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
              <FolderOpenIcon className="size-4" />
            </div>
            <div className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate font-medium">
                {project?.name ?? "No project"}
              </span>
              <span className="truncate text-xs text-sidebar-foreground/70">
                Choose project
              </span>
            </div>
            <ChevronsUpDownIcon className="ml-auto" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-56">
            <DropdownMenuRadioGroup
              value={project?.id}
              onValueChange={(id: string) =>
                navigate({ to: snapshotPath(id, kind) })
              }
            >
              {projects.map(({ id, name }) => (
                <DropdownMenuRadioItem key={id} value={id}>
                  <span className="truncate">{name}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
