import * as React from "react"
import { useParams } from "@tanstack/react-router"
import { useReactFlow } from "@xyflow/react"
import {
  CpuIcon,
  EllipsisVerticalIcon,
  Settings2Icon,
  SlidersHorizontalIcon,
  Trash2Icon,
} from "lucide-react"

import { NavLink } from "@/components/common/nav-link"
import { SimDialog, type SimRequest } from "@/components/testbench/sim-dialog"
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
import { Input } from "@/components/ui/input"
import { entryPath } from "@/lib/project/entries"
import {
  CLOCK_GENERATOR,
  blockProblems,
  clockGenerators,
  type ModuleNode,
} from "@/lib/flow/flow-design"
import {
  changeParam,
  loadProject,
  setPrimaryClock,
  useFlow,
} from "@/lib/flow/flow-store"
import { isSimModule } from "@/lib/testbench/sim-module"

type BlockProps = { id: string; data: ModuleNode["data"] }

// The three dots on a block. React Flow ignores keys in what has the class nokey,
// otherwise the arrow keys would move the block behind the menu.
export function BlockMenu({ id, data }: BlockProps) {
  const { id: projectId = "", design } = useParams({ strict: false })
  const [dialog, setDialog] = React.useState<"delete" | "settings">()
  // Keeps the content in place while the dialog animates out.
  const [shown, setShown] = React.useState<"delete" | "settings">("settings")
  const path = `${entryPath("projects", projectId)}/flow-generator/${design}`
  const { root, modules } = useFlow()
  const [request, setRequest] = React.useState<SimRequest>()
  const info = modules.find(({ name }) => name === data.module)

  function open(next: "delete" | "settings") {
    setShown(next)
    setDialog(next)
  }
  const close = () => setDialog(undefined)

  return (
    <>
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
          <span className="sr-only">Options for {data.name}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="nokey w-fit" align="end">
          <DropdownMenuItem
            variant="destructive"
            onClick={() => open("delete")}
          >
            <Trash2Icon />
            Delete
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => open("settings")}>
            <Settings2Icon />
            Settings
          </DropdownMenuItem>
          {info?.testbench && isSimModule(info.name) && (
            <DropdownMenuItem onClick={() => setRequest({ path: info.file })}>
              <SlidersHorizontalIcon />
              Change Data
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            title="See internal data build"
            render={<NavLink url={`${path}/sidb/${data.name}`} />}
          >
            <CpuIcon />
            SIDB
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={!!dialog} onOpenChange={(isOpen) => !isOpen && close()}>
        <DialogContent className="nokey">
          {shown === "delete" ? (
            <DeleteBlock id={id} data={data} onClose={close} />
          ) : (
            <BlockSettings id={id} data={data} />
          )}
        </DialogContent>
      </Dialog>
      {root && (
        <SimDialog
          request={request}
          root={root}
          projectId={projectId}
          onClose={() => setRequest(undefined)}
          onSaved={() => {
            setRequest(undefined)
            loadProject(root)
          }}
        />
      )}
    </>
  )
}

function DeleteBlock({
  id,
  data,
  onClose,
}: BlockProps & { onClose: () => void }) {
  const { deleteElements } = useReactFlow()
  return (
    <>
      <DialogHeader>
        <DialogTitle>Delete {data.name}?</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          The block and its connections are removed from this design. The
          Verilog file of {data.module} stays.
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="destructive"
          onClick={() => deleteElements({ nodes: [{ id }] })}
        >
          Delete
        </Button>
      </DialogFooter>
    </>
  )
}

function BlockSettings({ id, data }: BlockProps) {
  const { design, modules } = useFlow()
  const info = modules.find(({ name }) => name === data.module)
  const node = design?.nodes.find((item) => item.id === id)
  if (node?.type !== "module") return null
  const problems = blockProblems(node, design?.edges ?? [])
  const clocks = design ? clockGenerators(design) : []

  return (
    <>
      <DialogHeader>
        <DialogTitle>Settings of {data.name}</DialogTitle>
        <DialogDescription className="wrap-anywhere">
          {info?.file ?? data.module}
          {data.module === CLOCK_GENERATOR && (
            <>
              , for simulation only. A cycle starts at every posedge of clk.
              Both resets are on from cycle RST_START until cycle RST_END.
            </>
          )}
        </DialogDescription>
      </DialogHeader>
      <div className="-mx-6 grid max-h-[60svh] gap-5 overflow-y-auto px-6">
        {info && info.parameters.length > 0 && (
          <section className="grid gap-2">
            <h3 className="font-medium">Parameters</h3>
            {info.parameters.map(({ name, value, real }) => (
              <ParamInput
                key={name}
                name={name}
                value={data.params[name] ?? ""}
                standard={value}
                real={real}
                onApply={(next) => changeParam(id, name, next)}
              />
            ))}
          </section>
        )}
        {clocks.includes(node) && (
          <section className="grid justify-items-start gap-2">
            <h3 className="font-medium">Primary Clock</h3>
            <p className="text-xs text-muted-foreground">
              {clocks[0] === node
                ? "This is the primary clock: a run counts its cycles."
                : `Now it's ${clocks[0].data.name}. A run counts the cycles of the primary clock.`}
            </p>
            {clocks[0] !== node && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPrimaryClock(id)}
              >
                Make Primary
              </Button>
            )}
          </section>
        )}
        <ProblemList
          title="Errors"
          textClass="text-destructive"
          texts={problems
            .filter(({ level }) => level === "error")
            .map(({ text }) => text)}
        />
        <ProblemList
          title="Warnings"
          texts={problems
            .filter(({ level }) => level === "warning")
            .map(({ text }) => text)}
        />
      </div>
    </>
  )
}

function ProblemList({
  title,
  texts,
  textClass = "",
}: {
  title: string
  texts: string[]
  textClass?: string
}) {
  return (
    <section className="grid gap-2">
      <h3 className="font-medium">{title}</h3>
      {texts.length ? (
        <ul className="grid gap-2 rounded-lg border px-3 py-2 font-mono text-xs">
          {texts.map((text) => (
            <li
              key={text}
              className={`whitespace-pre-wrap wrap-anywhere ${textClass}`}
            >
              {text}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">None</p>
      )}
    </section>
  )
}

// Applied on Enter or when leaving the field, because it runs the compiler.
export function ParamInput({
  name,
  value,
  standard,
  real = false,
  onApply,
}: {
  name: string
  value: string
  standard: string
  real?: boolean
  onApply: (value: string) => Promise<string | undefined> // what is wrong
}) {
  const [text, setText] = React.useState(value)
  const [error, setError] = React.useState("")
  const asked = React.useRef<string | null>(value) // `value` follows later

  async function apply() {
    const next = text.trim()
    if (next === asked.current) return
    const format = real ? /^-?\d+(\.\d+)?$/ : /^-?\d+$/
    if (next && !format.test(next)) {
      return setError(
        real ? "Use a number, for example 12.5." : "Use a whole number."
      )
    }
    asked.current = next
    const problem = await onApply(next)
    if (asked.current !== next) return
    setError(problem ?? "")
    if (problem) asked.current = null // can be tried again
  }

  return (
    <div className="grid gap-1">
      <label className="grid grid-cols-2 items-center gap-2">
        <span className="truncate font-mono text-xs" title={name}>
          {name}
        </span>
        <Input
          value={text}
          placeholder={standard}
          autoComplete="off"
          aria-invalid={!!error}
          onChange={(event) => {
            setText(event.target.value)
            setError("")
          }}
          onBlur={apply}
          onKeyDown={(event) => event.key === "Enter" && apply()}
        />
      </label>
      {error && (
        <p role="alert" className="text-xs wrap-anywhere text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
