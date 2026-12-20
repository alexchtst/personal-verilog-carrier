import * as React from "react"
import { useNavigate, useParams } from "@tanstack/react-router"
import {
  ArrowLeftIcon,
  BoxIcon,
  FlaskConicalIcon,
  PlusIcon,
  RefreshCwIcon,
  TimerIcon,
  TriangleAlertIcon,
} from "lucide-react"

import { DesignItem } from "@/components/flow/flow-design-item"
import { NameForm } from "@/components/common/name-form"
import { NavLink } from "@/components/common/nav-link"
import { SimDialog, type SimRequest } from "@/components/testbench/sim-dialog"
import { NewTestbench } from "@/components/testbench/testbench-menu"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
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
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import { entryPath, type Entry } from "@/lib/project/entries"
import { errorMessage } from "@/lib/project/files-api"
import { CLOCK_GENERATOR, type ModuleInfo } from "@/lib/flow/flow-design"
import {
  addModule,
  createDesign,
  loadProject,
  useFlow,
} from "@/lib/flow/flow-store"
import { moduleNameError } from "@/lib/project/verilog"

// What a dragged module is called in the drag data.
export const MODULE_DRAG_TYPE = "application/x-verilog-module"

export function FlowSidebar({ project }: { project: Entry }) {
  const { rootFolder: root } = project
  const navigate = useNavigate()
  const { design: openName, block, run } = useParams({ strict: false })
  const { setOpenMobile } = useSidebar()
  const [request, setRequest] = React.useState<SimRequest>()
  const { design, designs, testbenches, runs, modules, loading, modulesError } =
    useFlow()
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [naming, setNaming] = React.useState(false)
  const [error, setError] = React.useState("")
  const path = entryPath(project.id)
  // Not while the page shows the inside of a block or a simulation.
  const canAdd = !!design && !block && !run

  async function handleCreate(name: string) {
    if (!root) return
    try {
      await createDesign(root, name)
      setDialogOpen(false)
      setOpenMobile(false)
      navigate({
        to: "/project/$id/flow-generator/{-$design}",
        params: { id: project.id, design: name },
      })
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  function getNameError(name: string) {
    if (designs.includes(name))
      return `There already is a design named ${name}.`
    const module = modules.find((item) => item.name === name)
    if (module?.builtIn) return `${name} is the name of a built-in module.`
    if (module) return `${module.file} already has a module named ${name}.`
    return moduleNameError(name)
  }

  const plain = designs.filter((name) => !testbenches.includes(name))
  const listOf = (names: string[]) =>
    root &&
    names.map((name) => (
      <DesignItem
        key={name}
        root={root}
        name={name}
        path={`${path}/flow-generator/${name}`}
        runs={runs.filter((item) => item.design === name)}
      />
    ))
  // A design can't contain itself.
  const others = modules.filter(({ name }) => name !== openName)
  const own = others.filter(({ builtIn, testbench }) => !builtIn && !testbench)
  // A testbench without ports has nothing to connect.
  const parts = others.filter(
    ({ builtIn, testbench, ports }) => builtIn || (testbench && ports.length)
  )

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
          <SidebarGroupLabel>Designs</SidebarGroupLabel>
          <SidebarGroupAction
            title="New Design"
            disabled={!root}
            onClick={() => {
              setError("")
              setDialogOpen(true)
            }}
          >
            <PlusIcon />
            <span className="sr-only">New Design</span>
          </SidebarGroupAction>
          <SidebarGroupContent>
            <SidebarMenu>{listOf(plain)}</SidebarMenu>
            {plain.length === 0 && <Note>No designs yet</Note>}
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Testbenches</SidebarGroupLabel>
          <SidebarGroupAction
            title="New Testbench"
            disabled={!root}
            onClick={() => setNaming(true)}
          >
            <PlusIcon />
            <span className="sr-only">New Testbench</span>
          </SidebarGroupAction>
          <SidebarGroupContent>
            <SidebarMenu>{listOf(testbenches)}</SidebarMenu>
            {testbenches.length === 0 && <Note>No testbenches yet</Note>}
          </SidebarGroupContent>
        </SidebarGroup>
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
              {own.map((module) => (
                <ModuleItem key={module.name} module={module} canAdd={canAdd} />
              ))}
            </SidebarMenu>
            {own.length === 0 && (
              <Note>
                {loading ? "Reading the files…" : "No modules in rtl yet"}
              </Note>
            )}
            {modulesError && <Note>{modulesError}</Note>}
          </SidebarGroupContent>
        </SidebarGroup>
        {parts.length > 0 && (
          <SidebarGroup>
            <SidebarGroupLabel>Simulation</SidebarGroupLabel>
            {root && (
              <>
                <SidebarGroupAction
                  title="New Stimulus"
                  onClick={() => setRequest("new")}
                >
                  <PlusIcon />
                  <span className="sr-only">New Stimulus</span>
                </SidebarGroupAction>
                <SimDialog
                  request={request}
                  root={root}
                  projectId={project.id}
                  onClose={() => setRequest(undefined)}
                  onSaved={async (module) => {
                    setRequest(undefined)
                    await loadProject(root)
                    addModule(module)
                  }}
                />
              </>
            )}
            <SidebarGroupContent>
              <SidebarMenu>
                {parts.map((module) => (
                  <ModuleItem
                    key={module.name}
                    module={module}
                    canAdd={canAdd}
                  />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>
      <SidebarRail />

      {root && (
        <NewTestbench
          root={root}
          projectId={project.id}
          open={naming}
          onOpenChange={setNaming}
          getError={getNameError}
        />
      )}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Design</DialogTitle>
          </DialogHeader>
          <NameForm
            placeholder="e.g. top"
            getError={getNameError}
            submitError={error}
            getHint={(name) => `Becomes rtl/${name || "top"}.v`}
            onSubmit={handleCreate}
            onCancel={() => setDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </Sidebar>
  )
}

// Click or drag it to the canvas.
function ModuleItem({
  module: { name, file, testbench, error },
  canAdd,
}: {
  module: ModuleInfo
  canAdd: boolean
}) {
  const { setOpenMobile } = useSidebar()
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        title={error ? `${file}\n\n${error}` : file}
        disabled={!canAdd}
        draggable={canAdd}
        onDragStart={(event) => {
          event.dataTransfer.setData(MODULE_DRAG_TYPE, name)
          event.dataTransfer.effectAllowed = "copy"
        }}
        onClick={() => {
          addModule(name)
          setOpenMobile(false)
        }}
      >
        {error ? (
          <TriangleAlertIcon className="text-destructive" />
        ) : name === CLOCK_GENERATOR ? (
          <TimerIcon />
        ) : testbench ? (
          <FlaskConicalIcon />
        ) : (
          <BoxIcon />
        )}
        <span>{name}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="px-3 py-1 text-sm wrap-anywhere text-sidebar-foreground/70">
      {children}
    </p>
  )
}
