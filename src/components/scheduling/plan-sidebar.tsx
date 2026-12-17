import * as React from "react"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import {
  ArrowLeftIcon,
  CalendarClockIcon,
  CornerDownRightIcon,
  ListChecksIcon,
  PlusIcon,
  StickyNoteIcon,
  WorkflowIcon,
  type LucideIcon,
} from "lucide-react"

import { NavLink } from "@/components/common/nav-link"
import { NoteKindIcon } from "@/components/notes/note-kind"
import { StepDot } from "@/components/scheduling/plan-status"
import { Button } from "@/components/ui/button"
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
import { usePlanPage } from "@/hooks/use-plan-page"
import { entryPath, type Entry } from "@/lib/project/entries"
import { useLineNotes } from "@/lib/notes/line-notes"
import { kindNames, noteKinds, type NoteKind } from "@/lib/notes/note-places"
import {
  isMain,
  isScheduled,
  nameOf,
  partsOf,
  pathOf,
  scheduleText,
  shownStep,
  shownWorkflow,
  statusFilters,
  stepsIn,
  subOf,
  timingText,
  type Plan,
  type Step,
  type Workflow,
} from "@/lib/scheduling/plan"
import { addWorkflow, setDragged, usePlan } from "@/lib/scheduling/plan-store"
import {
  STEP_DRAG_TYPE,
  changeView,
  resetViews,
  usePlanView,
  type PlanSection,
} from "@/lib/scheduling/plan-view"

const sections: {
  id: PlanSection
  name: string
  icon: LucideIcon
  search: string
}[] = [
  {
    id: "workflows",
    name: "Workflows",
    icon: WorkflowIcon,
    search: "Search workflows and steps",
  },
  {
    id: "schedule",
    name: "Scheduling",
    icon: CalendarClockIcon,
    search: "Search steps",
  },
  {
    id: "status",
    name: "Status",
    icon: ListChecksIcon,
    search: "Search steps",
  },
  {
    id: "notes",
    name: "Notes",
    icon: StickyNoteIcon,
    search: "Search notes, code or files",
  },
]

const kindDescriptions: Record<NoteKind, string> = {
  info: "How something works",
  note: "Something to remember",
  warning: "What can go wrong",
  important: "Read this before changing the code",
}

// Laid out like the sidebar of the Memory Generator: the sections as icons on the
// left, what is in the open one next to them.
export function PlanSidebar({ project }: { project: Entry }) {
  const { section, open } = usePlanPage()
  const { setOpen } = useSidebar()
  const { query } = usePlanView(section)
  const current = sections.find(({ id }) => id === section)!
  const plan = usePlanOf(project)

  // Another project starts without a search.
  React.useEffect(() => resetViews, [])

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
                  render={<NavLink url={entryPath("projects", project.id)} />}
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
                  {sections.map(({ id, name, icon: Icon }) => (
                    <SidebarMenuItem key={id}>
                      <SidebarMenuButton
                        tooltip={{ children: name, hidden: false }}
                        isActive={id === section}
                        render={
                          // Not a NavLink: that closes the sidebar on phones, and
                          // the next step is choosing something in it.
                          <Link
                            to="/project/$id/scheduling/{-$section}/{-$step}"
                            params={{
                              id: project.id,
                              section: id,
                              // Under Workflows a step opens in a dialog, which
                              // is only for one that was clicked.
                              step:
                                id === "workflows" && plan
                                  ? shownWorkflow(plan, open).workflow.id
                                  : open,
                            }}
                            onClick={() => setOpen(true)}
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
            <div className="flex h-6 items-center justify-between text-base font-medium text-foreground">
              {current.name}
              {section === "workflows" && <NewWorkflow />}
            </div>
            <SidebarInput
              value={query}
              onChange={(event) =>
                changeView(section, { query: event.target.value })
              }
              placeholder={`${current.search}...`}
              aria-label={current.search}
            />
          </SidebarHeader>
          <SidebarContent className="gap-0">
            {section === "workflows" && <WorkflowList project={project} />}
            {section === "schedule" && <ScheduleList project={project} />}
            {section === "status" && <StatusList project={project} />}
            {section === "notes" && <NoteKinds project={project} />}
          </SidebarContent>
        </Sidebar>
      </div>
    </Sidebar>
  )
}

function usePlanOf({ rootFolder }: Entry) {
  const { root, plan } = usePlan()
  return root === rootFolder ? plan : undefined
}

const includes = (query: string, ...texts: (string | undefined)[]) =>
  texts.join(" ").toLowerCase().includes(query.trim().toLowerCase())

function WorkflowList({ project }: { project: Entry }) {
  const plan = usePlanOf(project)
  const { open, openStep } = usePlanPage()
  const { setOpenMobile } = useSidebar()
  const { query } = usePlanView("workflows")
  if (!plan) return
  const shown = shownWorkflow(plan, open).workflow
  const found = treeOf(plan).filter(({ workflow }) =>
    includes(
      query,
      nameOf(plan, workflow),
      ...stepsIn(plan, workflow).map(({ name }) => name)
    )
  )

  return (
    <>
      {found.map(({ workflow, depth }) => (
        <Item
          key={workflow.id}
          isActive={workflow.id === shown.id}
          // Below the one that it's a part of.
          style={{ paddingLeft: `${1 + Math.min(depth, 4)}rem` }}
          onClick={() => {
            openStep(workflow.id)
            setOpenMobile(false)
          }}
        >
          <span className="flex w-full items-center gap-1.5 font-medium">
            {depth > 0 && (
              <CornerDownRightIcon className="size-3.5 shrink-0 text-sidebar-foreground/60" />
            )}
            <span title={nameOf(plan, workflow)} className="truncate">
              {nameOf(plan, workflow)}
            </span>
          </span>
          <span className="line-clamp-2 text-xs wrap-anywhere">
            {stepsIn(plan, workflow)
              .map(({ name }) => name)
              .join(", ") || "No steps yet"}
          </span>
        </Item>
      ))}
      {found.length === 0 && <Note>No workflows found.</Note>}
    </>
  )
}

// Every workflow with its sub workflows below it.
function treeOf(plan: Plan) {
  const list: { workflow: Workflow; depth: number }[] = []
  function add(workflow: Workflow, depth: number) {
    list.push({ workflow, depth })
    for (const step of stepsIn(plan, workflow)) {
      const sub = subOf(plan, step)
      if (sub) add(sub, depth + 1)
    }
  }
  for (const workflow of plan.workflows) {
    if (!workflow.parent) add(workflow, 0)
  }
  return list
}

function NewWorkflow() {
  const { plan } = usePlan()
  const { openStep } = usePlanPage()
  const { setOpenMobile } = useSidebar()
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      title="New Workflow"
      disabled={!plan}
      onClick={() => {
        changeView("workflows", { query: "" })
        openStep(addWorkflow())
        setOpenMobile(false)
      }}
    >
      <PlusIcon />
      <span className="sr-only">New Workflow</span>
    </Button>
  )
}

// What can be dragged to the calendar. A step that is dragged back to here is taken
// out of it.
function ScheduleList({ project }: { project: Entry }) {
  const steps = usePlanOf(project)?.steps ?? []
  const open = steps.filter((step) => !isScheduled(step))
  return (
    <div data-unschedule="true" className="flex min-h-full flex-col">
      <ListHeader title={`Not scheduled (${open.length})`} />
      {open.length > 0 || steps.length === 0 ? (
        <StepList
          project={project}
          has={(step) => !isScheduled(step)}
          describe={() => "Drag it to a day"}
        />
      ) : (
        <Note>Every step is in the calendar.</Note>
      )}
      {open.length < steps.length && (
        <>
          <ListHeader
            title={`In the calendar (${steps.length - open.length})`}
          />
          <StepList
            project={project}
            has={isScheduled}
            describe={(step) => {
              const timing = timingText(step)
              return (
                <span className="flex justify-between gap-2">
                  <span className="truncate">{scheduleText(step)}</span>
                  <span
                    className={cn(
                      "shrink-0",
                      timing?.endsWith("late") && "text-destructive"
                    )}
                  >
                    {timing}
                  </span>
                </span>
              )
            }}
          />
        </>
      )}
    </div>
  )
}

// The steps that were searched for.
function StepList({
  project,
  has = () => true,
  describe,
}: {
  project: Entry
  has?: (step: Step) => boolean
  describe: (step: Step) => React.ReactNode
}) {
  const plan = usePlanOf(project)
  const { section, open, openStep } = usePlanPage()
  const { setOpenMobile } = useSidebar()
  const { query } = usePlanView(section)
  if (!plan) return
  const shown = shownStep(plan, open)
  const found = plan.steps.filter(
    (step) =>
      has(step) &&
      includes(query, step.name, ...partsOf(plan, step).map(({ name }) => name))
  )
  // Where a step is, when that isn't the main workflow.
  function outer(step: Step) {
    const workflow = plan?.workflows.find(({ id }) => id === step.workflow)
    if (!plan || !workflow || isMain(workflow)) return
    return pathOf(plan, workflow)
      .filter((item) => !isMain(item))
      .map((item) => nameOf(plan, item))
      .join(" / ")
  }
  return (
    <>
      {found.map((step) => (
        <Item
          key={step.id}
          isActive={step.id === shown?.id}
          draggable
          className="cursor-grab"
          onDragStart={(event) => {
            event.dataTransfer.setData(STEP_DRAG_TYPE, step.id)
            event.dataTransfer.effectAllowed = "move"
            setDragged(step.id)
          }}
          onDragEnd={() => setDragged(undefined)}
          onClick={() => {
            openStep(step.id)
            setOpenMobile(false)
          }}
        >
          <span className="flex w-full items-center gap-2 font-medium">
            <StepDot step={step} />
            <span className="truncate" title={step.name}>
              {step.name}
            </span>
            {outer(step) && (
              <span className="ml-auto max-w-2/5 shrink-0 truncate text-xs font-normal text-sidebar-foreground/70">
                {outer(step)}
              </span>
            )}
          </span>
          <span className="w-full truncate text-xs">{describe(step)}</span>
        </Item>
      ))}
      {found.length === 0 && (
        <Note>{plan.steps.length ? "No steps found." : "No steps yet."}</Note>
      )}
    </>
  )
}

function StatusList({ project }: { project: Entry }) {
  const steps = usePlanOf(project)?.steps ?? []
  const { setOpenMobile } = useSidebar()
  const { filter } = usePlanView("status")
  return statusFilters.map(({ id, name, description, has }) => (
    <Item
      key={id}
      isActive={id === filter}
      onClick={() => {
        changeView("status", { filter: id })
        setOpenMobile(false)
      }}
    >
      <Counted name={name} count={steps.filter(has).length} />
      <span className="text-xs">{description}</span>
    </Item>
  ))
}

function NoteKinds({ project }: { project: Entry }) {
  const { files, root } = useLineNotes()
  const { setOpenMobile } = useSidebar()
  const { filter } = usePlanView("notes")
  const own = root === project.rootFolder ? files : {}
  const notes = Object.values(own).flat()

  function choose(id: string) {
    changeView("notes", { filter: id })
    setOpenMobile(false)
  }

  return (
    <>
      <Item isActive={filter === "all"} onClick={() => choose("all")}>
        <Counted name="All notes" count={notes.length} />
        <span className="text-xs">In {fileCount(Object.keys(own).length)}</span>
      </Item>
      {noteKinds.map((kind) => (
        <Item
          key={kind}
          isActive={filter === kind}
          onClick={() => choose(kind)}
        >
          <Counted
            name={kindNames[kind]}
            count={notes.filter((note) => note.kind === kind).length}
            icon={<NoteKindIcon kind={kind} />}
          />
          <span className="text-xs">{kindDescriptions[kind]}</span>
        </Item>
      ))}
    </>
  )
}

const fileCount = (count: number) => `${count} file${count === 1 ? "" : "s"}`

function Counted({
  name,
  count,
  icon,
}: {
  name: string
  count: number
  icon?: React.ReactNode
}) {
  return (
    <span className="flex w-full items-center gap-2 font-medium">
      {icon}
      {name}
      <span className="ml-auto font-normal tabular-nums">{count}</span>
    </span>
  )
}

function ListHeader({ title }: { title: string }) {
  return (
    <div className="flex min-h-9 items-center justify-between border-b py-1.5 pr-3 pl-4 text-xs font-medium text-sidebar-foreground/70">
      {title}
    </div>
  )
}

function Item({
  isActive = false,
  className,
  ...props
}: React.ComponentProps<"button"> & { isActive?: boolean }) {
  return (
    <button
      type="button"
      aria-current={isActive || undefined}
      className={cn(
        "flex w-full flex-col gap-1 border-b p-4 text-left text-sm leading-tight ring-sidebar-ring outline-hidden ring-inset hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2",
        isActive && "bg-sidebar-accent text-sidebar-accent-foreground",
        className
      )}
      {...props}
    />
  )
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="border-b p-4 text-sm wrap-anywhere text-sidebar-foreground/70">
      {children}
    </p>
  )
}
