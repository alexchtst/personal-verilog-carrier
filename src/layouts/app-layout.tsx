import { Fragment } from "react"
import { Link, Outlet, useLocation, useParams } from "@tanstack/react-router"

import { AppSidebar } from "@/components/app/app-sidebar"
import { BehaviorSidebar } from "@/components/behavior/behavior-sidebar"
import { EntryMenu } from "@/components/app/entry-header"
import { DocSidebar } from "@/components/docs/doc-sidebar"
import { FlowSidebar } from "@/components/flow/flow-sidebar"
import { MemorySidebar } from "@/components/memory/memory-sidebar"
import { PlanSidebar } from "@/components/scheduling/plan-sidebar"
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

export function AppLayout() {
  const { pathname } = useLocation()
  const current = useCurrentEntry()
  const { project: pdseProject, module } = useParams({ strict: false })

  const isScheduling = /^\/project\/[^/]+\/scheduling(\/|$)/.test(pathname)
  const generator = /^\/project\/[^/]+\/(memory|flow)-generator(\/|$)/.exec(
    pathname
  )?.[1]
  const isBehavior = /^\/project\/[^/]+\/behavior(\/|$)/.test(pathname)
  // A project's dashboard gets the file tree sidebar, its generators and tools
  // have their own.
  const project = current?.kind === "projects" ? current.entry : undefined
  const doc = current?.kind === "docs" ? current.entry : undefined
  const isSubpage =
    isBehavior || isScheduling || !!generator || !!(doc && module)

  const crumbs: { label: string; url?: string }[] = []
  if (current) {
    crumbs.push({ label: current.name, url: current.path })
    if (doc && module) crumbs.push({ label: module })
    if (isBehavior) crumbs.push({ label: "Behavior Inspector" })
    if (isScheduling) crumbs.push({ label: "Scheduling" })
    if (generator === "memory") crumbs.push({ label: "Memory Generator" })
    if (generator === "flow") crumbs.push({ label: "Flow Generator" })
  } else if (pathname === "/important-notes") {
    crumbs.push({ label: "Important Notes" })
  } else if (pathname === "/done-evaluation") {
    crumbs.push({ label: "Done Evaluation" })
  } else if (/^\/pdse(\/|$)/.test(pathname)) {
    crumbs.push({ label: "PDSE", url: "/pdse" })
    if (pdseProject) crumbs.push({ label: pdseProject })
  }

  return (
    <SidebarProvider
      style={
        project && (generator === "memory" || isScheduling)
          ? ({ "--sidebar-width": "350px" } as React.CSSProperties)
          : undefined
      }
    >
      {project && generator === "memory" ? (
        <MemorySidebar key={project.id} project={project} />
      ) : project && generator === "flow" ? (
        <FlowSidebar key={project.id} project={project} />
      ) : project && isBehavior ? (
        <BehaviorSidebar key={project.id} project={project} />
      ) : project && isScheduling ? (
        <PlanSidebar key={project.id} project={project} />
      ) : project ? (
        <ProjectSidebar key={project.id} project={project} />
      ) : doc ? (
        <DocSidebar key={doc.id} entry={doc} />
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
