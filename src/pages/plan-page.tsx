import * as React from "react"
import {
  Background,
  Controls,
  MarkerType,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeTypes,
  type NodeTypes,
} from "@xyflow/react"
import { cn } from "cn"
import { ChevronRightIcon, PlusIcon, Trash2Icon } from "lucide-react"

import { Wire, type WireEdge } from "@/components/flow/flow-wire"
import { PlanStep } from "@/components/scheduling/plan-block"
import { PlanCalendar } from "@/components/scheduling/plan-calendar"
import { PlanOverview } from "@/components/scheduling/plan-overview"
import { StatusPanel } from "@/components/scheduling/plan-panel"
import { StepDialog } from "@/components/scheduling/plan-step-dialog"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useCurrentEntry } from "@/hooks/use-current-entry"
import { usePlanPage } from "@/hooks/use-plan-page"
import type { ModuleNode } from "@/lib/flow/flow-design"
import { loadProject } from "@/lib/flow/flow-store"
import { GRID } from "@/lib/flow/flow-layout"
import { routeWires } from "@/lib/flow/flow-wires"
import {
  hasFlow,
  isMain,
  nameOf,
  pathOf,
  shownStep,
  shownWorkflow,
  stepsIn,
  summaryOf,
  type Plan,
  type Step,
  type Workflow,
} from "@/lib/scheduling/plan"
import {
  changeEdges,
  changeNodes,
  connectSteps,
  deleteWorkflow,
  flushPlan,
  nodesOf,
  openPlan,
  renameWorkflow,
  setVisibleCenter,
  showNotice,
  usePlan,
  type StepNode,
} from "@/lib/scheduling/plan-store"
import { NoteList } from "@/components/notes/note-list"
import { NotFoundPage } from "@/pages/not-found-page"

const nodeTypes: NodeTypes = { step: PlanStep }
const edgeTypes: EdgeTypes = { wire: Wire }

export function PlanPage() {
  const current = useCurrentEntry()
  const { section } = usePlanPage()
  if (!current?.entry) return <NotFoundPage />

  const { id, rootFolder } = current.entry
  if (!rootFolder) {
    return (
      <p className="text-sm text-muted-foreground">
        Set a root project first, under Options on the project's page.
      </p>
    )
  }
  if (section === "notes") {
    return <NoteList key={rootFolder} projectId={id} root={rootFolder} />
  }
  return <Planner key={rootFolder} root={rootFolder} />
}

function Planner({ root }: { root: string }) {
  const state = usePlan()
  const { section, open, openStep } = usePlanPage()
  const { error, saveError } = state
  const plan = state.root === root ? state.plan : undefined

  React.useEffect(() => {
    loadProject(root)
    openPlan(root)
    return () => {
      flushPlan()
    }
  }, [root])

  if (!plan) {
    return (
      <div
        role={error ? "alert" : undefined}
        className="flex h-[calc(100svh-5rem)] items-center justify-center rounded-xl border p-4 text-center text-sm text-muted-foreground"
      >
        {(state.root === root && error) || "Loading…"}
      </div>
    )
  }
  if (section === "workflows") {
    const { workflow, step } = shownWorkflow(plan, open)
    return (
      <WorkflowCanvas
        key={workflow.id}
        root={root}
        plan={plan}
        workflow={workflow}
        step={step}
        saveError={saveError}
      />
    )
  }
  const step = shownStep(plan, open)
  if (!step) {
    return (
      <section className="grid max-w-2xl min-w-0 justify-items-start gap-6 rounded-xl border p-6">
        <div className="grid gap-1">
          <h1 className="text-lg font-medium">
            {section === "status" ? "Status" : "Scheduling"}
          </h1>
          <p className="text-sm text-muted-foreground">
            There are no process steps yet. Make the flowchart under Workflows
            first.
          </p>
        </div>
        <Button onClick={() => openStep(undefined, "workflows")}>
          Open Workflows
        </Button>
        {saveError && <Saved error={saveError} />}
      </section>
    )
  }
  if (section === "schedule") {
    return <PlanCalendar plan={plan} saveError={saveError} />
  }

  const { total, done, late } = summaryOf(plan)
  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <StatusPanel key={step.id} plan={plan} step={step}>
        <Saved error={saveError} />
      </StatusPanel>

      {/* Stays in view next to a long form: the page height minus the header
          (4rem) and the bottom padding (1rem). */}
      <section className="flex h-[70svh] min-h-80 min-w-0 flex-col gap-4 rounded-xl border p-6 xl:sticky xl:top-4 xl:h-[calc(100svh-5rem)]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 className="text-lg font-medium">Workflow and calendar</h2>
          <span className="text-sm text-muted-foreground">
            {done} of {total} done
            {late > 0 && (
              <span className="text-destructive">, {late} late</span>
            )}
          </span>
        </div>
        <div className="flex min-h-0 flex-1 overflow-hidden rounded-lg border">
          <PlanOverview plan={plan} />
        </div>
      </section>
    </div>
  )
}

// The flowchart fills the page. A step opens in a dialog with a double click.
function WorkflowCanvas({
  root,
  plan,
  workflow,
  step,
  saveError,
}: {
  root: string
  plan: Plan
  workflow: Workflow
  step?: Step
  saveError?: string
}) {
  const { openStep } = usePlanPage()
  const [adding, setAdding] = React.useState(false)
  const [added, setAdded] = React.useState<string>()
  const [deleting, setDeleting] = React.useState(false)
  const { id, name, parent } = workflow
  const steps = stepsIn(plan, workflow)
  const inWorkflow = new Set(steps.map((item) => item.id))
  // Only what is in this one.
  const shown: Plan = {
    ...plan,
    steps,
    flows: plan.flows.filter(({ source }) => inWorkflow.has(source)),
  }

  return (
    <section
      aria-label={nameOf(plan, workflow)}
      className="flex h-[calc(100svh-5rem)] min-h-80 min-w-0 flex-col overflow-hidden rounded-xl border"
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b pr-2 pl-3">
        {parent ? (
          // Back to what it's a part of.
          <nav
            aria-label="Workflows"
            className="flex min-w-0 items-center px-2"
          >
            {pathOf(plan, workflow).map((item) =>
              item.id === id ? (
                <span key={item.id} className="truncate text-sm font-medium">
                  {nameOf(plan, item)}
                </span>
              ) : (
                <React.Fragment key={item.id}>
                  <button
                    type="button"
                    className="max-w-48 truncate rounded-sm text-sm text-muted-foreground ring-ring outline-hidden hover:text-foreground focus-visible:ring-2"
                    onClick={() => openStep(item.id)}
                  >
                    {nameOf(plan, item)}
                  </button>
                  <ChevronRightIcon className="mx-1.5 size-3.5 shrink-0 text-muted-foreground" />
                </React.Fragment>
              )
            )}
          </nav>
        ) : (
          <Input
            value={name}
            aria-label="Name of the workflow"
            autoComplete="off"
            spellCheck={false}
            className="field-sizing-content h-8 w-auto max-w-72 min-w-24 border-transparent bg-transparent px-2 font-medium hover:bg-input/50"
            onChange={(event) => renameWorkflow(id, event.target.value)}
            onBlur={() =>
              !name.trim() &&
              renameWorkflow(
                id,
                isMain(workflow) ? "main-workflow" : "workflow"
              )
            }
          />
        )}
        <span className="shrink-0 text-xs text-muted-foreground">
          {steps.length} step{steps.length === 1 ? "" : "s"}
        </span>
        <div
          className={cn(
            "ml-auto min-w-0 truncate pr-1",
            !saveError && "max-sm:hidden"
          )}
        >
          <Saved error={saveError} />
        </div>
        {!isMain(workflow) && !parent && (
          <Button
            variant="ghost"
            size="icon-sm"
            title="Delete this workflow"
            className="text-muted-foreground"
            onClick={() => setDeleting(true)}
          >
            <Trash2Icon />
            <span className="sr-only">Delete this workflow</span>
          </Button>
        )}
      </div>
      <div className="relative flex min-h-0 flex-1">
        <ReactFlowProvider>
          <Canvas
            plan={shown}
            open={step?.id ?? added}
            onAdd={() => setAdding(true)}
          />
        </ReactFlowProvider>
      </div>

      {(step || adding) && (
        <StepDialog
          key={step?.id}
          root={root}
          plan={plan}
          workflow={workflow}
          step={step}
          onClose={(saved) => {
            if (step) openStep(id)
            setAdding(false)
            setAdded(saved)
          }}
        />
      )}

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="wrap-anywhere">Delete {name}?</DialogTitle>
            <DialogDescription>
              {steps.length > 0
                ? `Its ${steps.length} step${steps.length === 1 ? " is" : "s are"} removed too, also from the calendar and the status. Verilog files stay.`
                : "It has no steps."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                openStep()
                deleteWorkflow(workflow)
              }}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

function Saved({ error }: { error?: string }) {
  return (
    <p
      role={error ? "alert" : undefined}
      className={`text-xs wrap-anywhere ${error ? "text-destructive" : "text-muted-foreground"}`}
    >
      {error ? `Not saved: ${error}` : "Saved automatically in plan/plan.json"}
    </p>
  )
}

// For the routes: a step with one pin on each side.
const asModule = ({ id, position, measured }: StepNode): ModuleNode => ({
  id,
  type: "module",
  position,
  measured,
  data: {
    module: "",
    name: "",
    params: {},
    ports: [
      { name: "in", direction: "input", width: 1 },
      { name: "out", direction: "output", width: 1 },
    ],
  },
})

function Canvas({
  plan,
  open,
  onAdd,
}: {
  plan: Plan
  open?: string // the step to show
  onAdd: () => void
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const { screenToFlowPosition, getInternalNode, getZoom, setCenter } =
    useReactFlow()
  const { openStep } = usePlanPage()
  const { measured, selectedFlows, notice } = usePlan()
  const [selected, setSelected] = React.useState(open)
  // One that was just opened or added is selected too.
  const [seen, setSeen] = React.useState(open)
  if (seen !== open) {
    setSeen(open)
    if (open) setSelected(open)
  }
  const nodes = nodesOf({ plan, measured }, selected)
  const routes = routeWires(
    nodes.map(asModule),
    plan.flows.map(({ id, source, target }) => ({
      id,
      source,
      target,
      sourceHandle: "out",
      targetHandle: "in",
    }))
  )
  const edges = plan.flows.map(({ id, source, target, label }): WireEdge => ({
    id,
    source,
    target,
    type: "wire",
    selected: selectedFlows.includes(id),
    markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
    data: { route: routes.get(id), label },
  }))

  React.useEffect(() => {
    setVisibleCenter(() => {
      const box = ref.current!.getBoundingClientRect()
      const { x, y } = screenToFlowPosition({
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
      })
      // About half a step, so that the step itself is in the middle.
      return { x: x - 104, y: y - 50 }
    })
  }, [screenToFlowPosition])

  // The open step can be somewhere else.
  React.useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => {
      const node = getInternalNode(open)
      const box = ref.current?.getBoundingClientRect()
      if (!node?.measured.width || !node.measured.height || !box) return
      const { x, y } = node.internals.positionAbsolute
      const { width, height } = node.measured
      const start = screenToFlowPosition({ x: box.left, y: box.top })
      const end = screenToFlowPosition({ x: box.right, y: box.bottom })
      if (
        x >= start.x &&
        y >= start.y &&
        x + width <= end.x &&
        y + height <= end.y
      ) {
        return
      }
      setCenter(x + width / 2, y + height / 2, {
        zoom: getZoom(),
        duration: 200,
      })
    }, 100)
    return () => clearTimeout(timer)
  }, [open, getInternalNode, getZoom, screenToFlowPosition, setCenter])

  return (
    <div ref={ref} className="relative min-w-0 flex-1">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={changeNodes}
        onEdgesChange={changeEdges}
        onConnect={({ source, target }) => connectSteps(source, target)}
        isValidConnection={({ source, target }) =>
          !hasFlow(plan, source, target)
        }
        onConnectStart={() => showNotice()}
        // Says why a line was refused.
        onConnectEnd={(_, { isValid, fromHandle, toHandle }) => {
          if (isValid || !fromHandle || !toHandle) return
          if (fromHandle.type === toHandle.type) {
            showNotice("Connect the right side of a step to the left side.")
          } else {
            showNotice("These are already connected.")
          }
        }}
        onNodeClick={(_, { id }) => {
          showNotice()
          setSelected(id)
        }}
        // It would zoom in as well.
        zoomOnDoubleClick={false}
        snapToGrid
        snapGrid={GRID}
        onNodeDoubleClick={(event, { id }) => {
          // Not for its pins, its menu and its dialog.
          const target = event.target as Element
          if (
            event.currentTarget.contains(target) &&
            !target.closest("button, .react-flow__handle")
          ) {
            openStep(id)
          }
        }}
        onPaneClick={() => {
          showNotice()
          setSelected(undefined)
        }}
        deleteKeyCode={["Backspace", "Delete"]}
        // Lines stay behind the steps, also when a step is selected.
        zIndexMode="manual"
        fitView
        fitViewOptions={{ maxZoom: 1 }}
        minZoom={0.1}
      >
        <Background />
        <Controls showInteractive={false} className="m-3" />
        {notice && (
          <Panel
            position="bottom-center"
            role="status"
            className="m-3 max-w-md rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-sm"
          >
            {notice}
          </Panel>
        )}
        {nodes.length === 0 && (
          <Panel
            position="top-center"
            className="pointer-events-none m-6 max-w-sm text-center text-sm text-muted-foreground"
          >
            Draw how the data flows through the system. Add a step with the
            button below, then connect the right side of one step to the left
            side of the next.
          </Panel>
        )}
        <Panel position="bottom-right" className="nokey m-6">
          <Button
            size="icon"
            title="Add Step"
            className="size-12 rounded-full shadow-lg [&_svg]:size-5!"
            onClick={onAdd}
          >
            <PlusIcon />
            <span className="sr-only">Add Step</span>
          </Button>
        </Panel>
      </ReactFlow>
    </div>
  )
}
