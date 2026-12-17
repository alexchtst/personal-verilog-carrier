import * as React from "react"
import { Handle, Position, type NodeProps } from "@xyflow/react"
import { cn } from "cn"
import {
  ArrowRightIcon,
  EllipsisVerticalIcon,
  PencilIcon,
  Trash2Icon,
  WorkflowIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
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
import { usePlanPage } from "@/hooks/use-plan-page"
import { partsOf, subOf } from "@/lib/scheduling/plan"
import { deleteStep, usePlan, type StepNode } from "@/lib/scheduling/plan-store"

// Where the lines start and end: the first pin of a block in flow-wires.ts.
const PIN = { top: 73.5 }
const MAX_ITEMS = 6

// A process step in the flowchart: its name and what is in its registry or its sub
// workflow.
export function PlanStep({
  id,
  data: { step },
  selected,
}: NodeProps<StepNode>) {
  const { openStep } = usePlanPage()
  const { plan } = usePlan()
  const [deleting, setDeleting] = React.useState(false)
  const { name, items } = step
  const sub = plan && subOf(plan, step)
  const parts = plan ? partsOf(plan, step) : items
  const hidden = parts.length > MAX_ITEMS ? parts.length - MAX_ITEMS + 1 : 0
  const modules = new Set(items.map(({ module }) => module))

  return (
    <div
      className={cn(
        "w-52 cursor-pointer rounded-lg border bg-card text-card-foreground shadow-xs",
        selected && "border-foreground ring-2 ring-foreground/20"
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={PIN}
        title="Data that comes in"
        className="size-2.5!"
      />
      <Handle
        type="source"
        position={Position.Right}
        style={PIN}
        title="Data that goes out"
        className="size-2.5!"
      />
      <div className="relative border-b py-2 pr-10 pl-3">
        <div className="h-5 truncate text-sm font-medium" title={name}>
          {name}
        </div>
        <div className="flex h-4 items-center gap-1 text-xs text-muted-foreground">
          {sub ? (
            <>
              <WorkflowIcon className="size-3" />
              Sub workflow, {parts.length} step{parts.length === 1 ? "" : "s"}
            </>
          ) : (
            `${parts.length} in the registry`
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                className="nodrag nopan nokey absolute top-2 right-2 text-muted-foreground"
              />
            }
          >
            <EllipsisVerticalIcon />
            <span className="sr-only">Options for {name}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="nokey w-fit" align="end">
            <DropdownMenuItem onClick={() => openStep(id)}>
              <PencilIcon />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setDeleting(true)}
            >
              <Trash2Icon />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ul className="py-2 text-xs leading-6">
        {parts.slice(0, hidden ? MAX_ITEMS - 1 : undefined).map((item) => (
          <li
            key={item.id}
            title={item.name}
            className={cn(
              "h-6 truncate px-3",
              modules.has(item.name) && "font-mono"
            )}
          >
            {item.name}
          </li>
        ))}
        {hidden > 0 && (
          <li className="h-6 px-3 text-muted-foreground">{hidden} more</li>
        )}
        {parts.length === 0 && (
          <li className="h-6 px-3 text-muted-foreground">Empty</li>
        )}
      </ul>
      {sub && (
        <button
          type="button"
          className="nodrag flex h-8 w-full items-center justify-between rounded-b-lg border-t px-3 text-xs font-medium ring-ring outline-hidden hover:bg-muted focus-visible:ring-2"
          onClick={() => openStep(sub.id)}
        >
          Open Sub Workflow
          <ArrowRightIcon className="size-3.5" />
        </button>
      )}

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent className="nokey">
          <DialogHeader>
            <DialogTitle className="wrap-anywhere">Delete {name}?</DialogTitle>
            <DialogDescription>
              The step is removed from the workflow and the calendar, with its{" "}
              {sub ? "whole sub workflow" : "registry"}, its lines and its
              evaluation. Verilog files stay.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => deleteStep(id)}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
