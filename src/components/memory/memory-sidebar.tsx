import * as React from "react"
import { Link, useParams } from "@tanstack/react-router"
import { cn } from "cn"
import { ArrowLeftIcon } from "lucide-react"

import { NavLink } from "@/components/common/nav-link"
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
import { entryPath, type Entry } from "@/lib/project/entries"
import {
  categories,
  defaultPattern,
  findPattern,
} from "@/lib/memory/memory-patterns"

// Based on the shadcn sidebar-09 block: categories as icons on the left, the
// patterns of the open category next to them. The open pattern is in the URL.
export function MemorySidebar({ project }: { project: Entry }) {
  const { pattern: patternId = defaultPattern.id } = useParams({
    strict: false,
  })
  const { setOpen } = useSidebar()
  const [query, setQuery] = React.useState("")

  const current = findPattern(patternId)?.category
  const path = entryPath("projects", project.id)
  const search = query.trim().toLowerCase()
  const patterns = search
    ? categories.flatMap((category) =>
        category.patterns.filter(({ name, description }) =>
          `${category.name} ${name} ${description}`
            .toLowerCase()
            .includes(search)
        )
      )
    : (current?.patterns ?? [])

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
                  tooltip={{
                    children: `Back to ${project.name}`,
                    hidden: false,
                  }}
                  render={<NavLink url={path} />}
                >
                  <ArrowLeftIcon />
                  <span className="sr-only">Back to {project.name}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup className="px-2">
              <SidebarGroupContent>
                <SidebarMenu>
                  {categories.map(({ id, name, icon: Icon, patterns }) => (
                    <SidebarMenuItem key={id}>
                      <SidebarMenuButton
                        tooltip={{ children: name, hidden: false }}
                        isActive={id === current?.id}
                        render={
                          // Not a NavLink: that closes the sidebar on phones, and
                          // the next step is choosing a pattern in it.
                          <Link
                            to="/project/$id/memory-generator/{-$pattern}"
                            params={{
                              id: project.id,
                              pattern: patterns[0].id,
                            }}
                            onClick={() => {
                              setQuery("")
                              setOpen(true)
                            }}
                          />
                        }
                      >
                        <Icon />
                        <span className="sr-only">{name}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>

        <Sidebar collapsible="none" className="min-w-0 flex-1">
          <SidebarHeader className="gap-3.5 border-b p-4">
            <div className="text-base font-medium text-foreground">
              {search ? "Search results" : (current?.name ?? "Patterns")}
            </div>
            <SidebarInput
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search patterns..."
              aria-label="Search patterns"
            />
          </SidebarHeader>
          <SidebarContent className="gap-0">
            {patterns.map(({ id, name, description }) => (
              <NavLink
                key={id}
                url={`${path}/memory-generator/${id}`}
                aria-current={id === patternId ? "page" : undefined}
                className={cn(
                  "flex flex-col gap-1 border-b p-4 text-sm leading-tight ring-sidebar-ring outline-hidden ring-inset hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2",
                  id === patternId &&
                    "bg-sidebar-accent text-sidebar-accent-foreground"
                )}
              >
                <span className="font-medium">{name}</span>
                <span className="text-xs">{description}</span>
              </NavLink>
            ))}
            {patterns.length === 0 && (
              <p className="p-4 text-sm text-sidebar-foreground/70">
                No patterns found.
              </p>
            )}
          </SidebarContent>
        </Sidebar>
      </div>
    </Sidebar>
  )
}
