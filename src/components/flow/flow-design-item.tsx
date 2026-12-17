import * as React from "react"
import { useNavigate, useParams } from "@tanstack/react-router"
import {
  ActivityIcon,
  ChevronRightIcon,
  EllipsisVerticalIcon,
  PencilIcon,
  TableIcon,
  Trash2Icon,
  TriangleAlertIcon,
  WorkflowIcon,
} from "lucide-react"

import { NameForm } from "@/components/common/name-form"
import { NavLink } from "@/components/common/nav-link"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
} from "@/components/ui/sidebar"
import { errorMessage } from "@/lib/project/files-api"
import { runNameError, type RunSummary } from "@/lib/flow/flow-design"
import { runLabel, runTime, statusText } from "@/lib/flow/flow-runs"
import { deleteRun, renameRun } from "@/lib/flow/flow-store"

const chevronClass = "transition-transform [[data-panel-open]>&]:rotate-90"

// A design in the sidebar, with its simulation runs below it.
export function DesignItem({
  root,
  name,
  path,
  runs,
}: {
  root: string
  name: string
  path: string // of its page
  runs: RunSummary[]
}) {
  const { design, run: openRun } = useParams({ strict: false })
  const isOpenDesign = design === name
  // The open design shows its runs, until you choose otherwise.
  const [chosen, setChosen] = React.useState<boolean>()

  return (
    <SidebarMenuItem>
      <Collapsible open={chosen ?? isOpenDesign} onOpenChange={setChosen}>
        <div className="relative">
          <SidebarMenuButton
            title={name}
            isActive={isOpenDesign && !openRun}
            className={runs.length ? "pr-9" : undefined}
            render={<NavLink url={path} />}
          >
            <WorkflowIcon />
            <span>{name}</span>
          </SidebarMenuButton>
          {runs.length > 0 && (
            <CollapsibleTrigger
              render={
                <SidebarMenuAction
                  title="Runs"
                  aria-label={`Runs of ${name}`}
                />
              }
            >
              <ChevronRightIcon className={chevronClass} />
            </CollapsibleTrigger>
          )}
        </div>
        {runs.length > 0 && (
          <CollapsibleContent>
            <SidebarMenuSub className="mr-0 pr-0">
              {runs.map((run) => (
                <RunItem
                  // A new result of the same run keeps its place.
                  key={run.name ?? run.run}
                  root={root}
                  run={run}
                  path={`${path}/run/${run.run}`}
                  otherNames={runs.flatMap((item) =>
                    item === run ? [] : (item.name ?? [])
                  )}
                />
              ))}
            </SidebarMenuSub>
          </CollapsibleContent>
        )}
      </Collapsible>
    </SidebarMenuItem>
  )
}

function RunItem({
  root,
  run,
  path,
  otherNames,
}: {
  root: string
  run: RunSummary
  path: string
  otherNames: string[]
}) {
  const { run: openRun, view = "wave" } = useParams({ strict: false })
  const isOpen = openRun === run.run
  const { labels, status, cycles, createdAt } = run
  const hidden = labels.length - 12
  const details = [
    `${runTime(createdAt)}, ${cycles} cycles, ${statusText[status]}`,
    ...labels.slice(0, 12),
    ...(hidden > 0 ? [`and ${hidden} more`] : []),
  ].join("\n")

  return (
    <SidebarMenuItem>
      <Collapsible defaultOpen>
        <div className="relative">
          <CollapsibleTrigger
            render={
              <SidebarMenuButton size="sm" title={details} className="pr-9" />
            }
          >
            <ChevronRightIcon className={chevronClass} />
            {status === "failed" && (
              <TriangleAlertIcon
                aria-label="Failed"
                className="text-destructive"
              />
            )}
            <span>{runLabel(run)}</span>
          </CollapsibleTrigger>
          <RunMenu
            root={root}
            run={run}
            isOpen={isOpen}
            otherNames={otherNames}
          />
        </div>
        <CollapsibleContent>
          <SidebarMenuSub className="mr-0 pr-0">
            {(
              [
                ["table", "Table", TableIcon],
                ["wave", "Wave", ActivityIcon],
              ] as const
            ).map(([item, label, Icon]) => (
              <SidebarMenuItem key={item}>
                <SidebarMenuButton
                  size="sm"
                  isActive={isOpen && view === item}
                  render={<NavLink url={`${path}/${item}`} />}
                >
                  <Icon />
                  <span>{label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenuSub>
        </CollapsibleContent>
      </Collapsible>
    </SidebarMenuItem>
  )
}

function RunMenu({
  root,
  run: { run, design, ...rest },
  isOpen,
  otherNames,
}: {
  root: string
  run: RunSummary
  isOpen: boolean
  otherNames: string[]
}) {
  const { id = "" } = useParams({ strict: false })
  const navigate = useNavigate()
  const [dialog, setDialog] = React.useState<"rename" | "delete">()
  // Keeps the content in place while the dialog animates out.
  const [shown, setShown] = React.useState<"rename" | "delete">("rename")
  const [error, setError] = React.useState("")
  const label = runLabel(rest)

  function open(next: "rename" | "delete") {
    setError("")
    setShown(next)
    setDialog(next)
  }
  const close = () => setDialog(undefined)

  async function handleRename(name: string) {
    try {
      await renameRun(root, run, name)
      close()
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  async function handleDelete() {
    try {
      // Leaves the page first, so that it doesn't say the run is gone.
      if (isOpen) {
        await navigate({
          to: "/project/$id/flow-generator/{-$design}",
          params: { id, design },
        })
      }
      await deleteRun(root, run)
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<SidebarMenuAction className="top-1" />}
          aria-label={`Options for ${label}`}
        >
          <EllipsisVerticalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-fit" align="start">
          <DropdownMenuItem onClick={() => open("rename")}>
            <PencilIcon />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => open("delete")}
          >
            <Trash2Icon />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={!!dialog} onOpenChange={(isShown) => !isShown && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {shown === "rename" ? `Rename ${label}` : `Delete ${label}?`}
            </DialogTitle>
            {shown === "delete" && (
              <DialogDescription className="wrap-anywhere">
                flow/{run} will be permanently deleted from your computer. Your
                design and Verilog files aren't touched.
              </DialogDescription>
            )}
          </DialogHeader>
          {shown === "rename" ? (
            <NameForm
              placeholder="e.g. fifo full"
              initialName={rest.name}
              submitLabel="Rename"
              getError={(name) =>
                otherNames.includes(name)
                  ? `There already is a run named ${name}.`
                  : runNameError(name)
              }
              submitError={error}
              onSubmit={handleRename}
              onCancel={close}
            />
          ) : (
            <>
              {error && (
                <p
                  role="alert"
                  className="text-xs wrap-anywhere text-destructive"
                >
                  {error}
                </p>
              )}
              <DialogFooter>
                <Button variant="outline" onClick={close}>
                  Cancel
                </Button>
                <Button variant="destructive" onClick={handleDelete}>
                  Delete
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
