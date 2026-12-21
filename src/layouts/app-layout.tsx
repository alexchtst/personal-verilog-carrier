import { Fragment } from "react"
import { Link, Outlet, useLocation } from "@tanstack/react-router"

import { AppSidebar } from "@/components/app/app-sidebar"
import { BehaviorSidebar } from "@/components/behavior/behavior-sidebar"
import { SnapshotSidebar } from "@/components/capture/documentation-sidebar"
import { EntryMenu } from "@/components/app/entry-header"
import { FlowSidebar } from "@/components/flow/flow-sidebar"
import { MemorySidebar } from "@/components/memory/memory-sidebar"
import { ProjectSidebar } from "@/components/project/project-sidebar"
import { ThemeMenu } from "@/components/app/theme-menu"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Separator } from "@/components/ui/separator"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { useCurrentEntry } from "@/hooks/use-current-entry"
import { useSnapshot } from "@/lib/capture/capture-kinds"

export function AppLayout() {
  const { pathname } = useLocation()
  const current = useCurrentEntry()
  const snapshot = useSnapshot()

  const isNotes = /^\/project\/[^/]+\/notes(\/|$)/.test(pathname)
  const generator = /^\/project\/[^/]+\/(memory|flow)-generator(\/|$)/.exec(
    pathname
  )?.[1]
  const isBehavior = /^\/project\/[^/]+\/behavior(\/|$)/.test(pathname)
  const isSnapshot = /^\/snapshot(\/|$)/.test(pathname)
  // A project's dashboard gets the file tree sidebar, its generators and tools
  // have their own.
  const project = current?.entry
  const isSubpage = isBehavior || isNotes || !!generator

  const crumbs: { label: string; url?: string }[] = []
  if (current) {
    crumbs.push({ label: current.name, url: current.path })
    if (isBehavior) crumbs.push({ label: "Behavior Inspector" })
    if (isNotes) crumbs.push({ label: "Notes" })
    if (generator === "memory") crumbs.push({ label: "Memory Generator" })
    if (generator === "flow") crumbs.push({ label: "Flow Generator" })
  } else if (pathname === "/important-notes") {
    crumbs.push({ label: "Important Notes" })
  } else if (isSnapshot) {
    crumbs.push({ label: "Snapshot" })
    if (snapshot.project) {
      crumbs.push({ label: snapshot.project.name })
    }
  }
  const isWide = (project && generator === "memory") || isSnapshot

  return (
    <SidebarProvider
      style={
        isWide
          ? ({ "--sidebar-width": "350px" } as React.CSSProperties)
          : undefined
      }
    >
      {isSnapshot ? (
        <SnapshotSidebar />
      ) : project && generator === "memory" ? (
        <MemorySidebar key={project.id} project={project} />
      ) : project && generator === "flow" ? (
        <FlowSidebar key={project.id} project={project} />
      ) : project && isBehavior ? (
        <BehaviorSidebar key={project.id} project={project} />
      ) : project ? (
        <ProjectSidebar key={project.id} project={project} />
      ) : (
        <AppSidebar />
      )}
      {/* min-w-0 makes long lines of code scroll instead of widening the page. */}
      <SidebarInset className="min-w-0">
        <header className="flex h-16 shrink-0 items-center gap-2 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12">
          <div className="flex w-full items-center gap-2 px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator
              orientation="vertical"
              className="mr-2 data-vertical:h-4 data-vertical:self-auto"
            />
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem>
                  <BreadcrumbLink render={<Link to="/" />}>Home</BreadcrumbLink>
                </BreadcrumbItem>
                {crumbs.map(({ label, url }, index) => (
                  <Fragment key={label + index}>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                      {url && index < crumbs.length - 1 ? (
                        <BreadcrumbLink
                          className="block max-w-32 truncate sm:max-w-64"
                          title={label}
                          render={<Link to={url} />}
                        >
                          {label}
                        </BreadcrumbLink>
                      ) : (
                        <BreadcrumbPage
                          className="block max-w-40 truncate sm:max-w-64"
                          title={label}
                        >
                          {label}
                        </BreadcrumbPage>
                      )}
                    </BreadcrumbItem>
                  </Fragment>
                ))}
              </BreadcrumbList>
            </Breadcrumb>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {/* The key resets the menu's delete dialog on every page change. */}
              {!isSubpage && <EntryMenu key={pathname} />}
              <ThemeMenu />
            </div>
          </div>
        </header>
        <div className="flex flex-1 flex-col gap-4 p-4 pt-0">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
