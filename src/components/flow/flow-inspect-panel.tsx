import * as React from "react"
import { useParams } from "@tanstack/react-router"
import { useReactFlow } from "@xyflow/react"
import { CpuIcon, XIcon } from "lucide-react"

import { NavLink } from "@/components/common/nav-link"
import { Button } from "@/components/ui/button"
import { entryPath } from "@/lib/project/entries"
import {
  inspectedSignals,
  rangeOf,
  type Design,
  type FlowNode,
  type ModuleNode,
  type Probe,
  type Scope,
} from "@/lib/flow/flow-design"
import { clearProbes, toggleProbe } from "@/lib/flow/flow-store"
import { filesApi } from "@/lib/project/files-api"

type Row = {
  name: string
  width?: string
  from?: string // what drives it
  to?: string // what it goes to
  problem?: string
  nodes: string[] // the blocks it belongs to
  inside?: string // the block that has it inside
}

// Below the canvas: the signals that were chosen to inspect.
export function InspectPanel({
  root,
  design,
}: {
  root: string
  design: Design
}) {
  const { id = "", design: designName } = useParams({ strict: false })
  const { fitView } = useReactFlow()
  const signals = [...inspectedSignals(design.edges, design.probes)]
  const internals = useInternals(
    root,
    design.nodes.filter(
      (node): node is ModuleNode =>
        node.type === "module" &&
        signals.some(
          ([, probe]) => probe.node === node.id && !isPin(node, probe)
        )
    )
  )
  const path = `${entryPath("projects", id)}/flow-generator/${designName}`

  return (
    <section
      aria-label="Inspected signals"
      className="flex h-56 max-h-[45%] shrink-0 flex-col border-t"
    >
      <div className="flex shrink-0 items-center gap-2 border-b px-3 py-2 text-xs text-muted-foreground">
        <p className="mr-auto">
          Click a line or a pin name to add or remove it. Signals inside a block
          are in its SIDB.
        </p>
        {signals.length > 0 && (
          <Button variant="ghost" size="xs" onClick={clearProbes}>
            Remove All
          </Button>
        )}
      </div>
      {signals.length === 0 ? (
        <p className="flex flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
          No signals chosen yet
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-2xl text-left text-xs">
            <thead className="sticky top-0 bg-background text-muted-foreground">
              <tr>
                {["Signal", "Width", "From", "To"].map((text) => (
                  <th key={text} scope="col" className="px-3 py-2 font-normal">
                    {text}
                  </th>
                ))}
                <th scope="col" className="w-20">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {signals.map(([key, probe]) => {
                const row = describe(probe, design, internals)
                return (
                  <tr key={key} className="border-t align-top">
                    <td className="px-3 py-1.5">
                      <button
                        type="button"
                        title="Show on the canvas"
                        className="text-left wrap-anywhere outline-hidden hover:underline focus-visible:underline"
                        onClick={() =>
                          fitView({
                            nodes: row.nodes.map((node) => ({ id: node })),
                            duration: 300,
                            maxZoom: 1,
                            padding: 0.2,
                          })
                        }
                      >
                        {row.name}
                      </button>
                    </td>
                    <td className="px-3 py-1.5">{row.width}</td>
                    {row.problem ? (
                      <td colSpan={2} className="px-3 py-1.5 text-destructive">
                        {row.problem}
                      </td>
                    ) : (
                      <>
                        <td className="px-3 py-1.5 wrap-anywhere">
                          {row.from ?? (
                            <span className="text-destructive">
                              not connected
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 wrap-anywhere">
                          {row.to || (
                            <span className="text-muted-foreground">
                              not connected
                            </span>
                          )}
                        </td>
                      </>
                    )}
                    <td className="px-2 py-0.5 text-right whitespace-nowrap">
                      {row.inside && (
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          title="Open SIDB"
                          nativeButton={false}
                          render={
                            <NavLink url={`${path}/sidb/${row.inside}`} />
                          }
                        >
                          <CpuIcon />
                          <span className="sr-only">
                            Open SIDB of {row.inside}
                          </span>
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        title="Stop inspecting"
                        aria-label={`Stop inspecting ${row.name}`}
                        onClick={() => toggleProbe(probe)}
                      >
                        <XIcon />
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function isPin(node: FlowNode, { scope, name }: Probe) {
  return (
    node.type === "port" ||
    (!scope && node.data.ports.some((port) => port.name === name))
  )
}

const insideKey = ({ data }: ModuleNode) =>
  `${data.module} ${JSON.stringify(data.params)}`

// What is inside the blocks, undefined as long as it's being read.
function useInternals(root: string, nodes: ModuleNode[]) {
  const [found, setFound] = React.useState<Record<string, Scope[]>>({})
  const wanted = JSON.stringify(
    [...new Map(nodes.map((node) => [insideKey(node), node.data]))].map(
      ([key, { module, params }]) => ({ key, module, params })
    )
  )
  React.useEffect(() => {
    let isCurrent = true
    const list = JSON.parse(wanted) as {
      key: string
      module: string
      params: Record<string, string>
    }[]
    for (const { key, module, params } of list) {
      filesApi
        .flowInternals(root, module, params)
        .then(
          ({ scopes }) => scopes,
          (): Scope[] => []
        )
        .then((scopes) => {
          if (isCurrent) setFound((before) => ({ ...before, [key]: scopes }))
        })
    }
    return () => {
      isCurrent = false
    }
  }, [root, wanted])
  return found
}

function describe(
  probe: Probe,
  { nodes, edges }: Design,
  internals: Record<string, Scope[]>
): Row {
  const node = nodes.find(({ id }) => id === probe.node)
  if (!node) return { name: probe.name, problem: "Deleted", nodes: [] }

  if (isPin(node, probe)) {
    const port =
      node.type === "port"
        ? node.data
        : node.data.ports.find(({ name }) => name === probe.name)!
    const targets = edges.filter(
      ({ source, sourceHandle }) =>
        source === node.id && sourceHandle === probe.name
    )
    const label = (id: string, handle?: string | null) => {
      const item = nodes.find((other) => other.id === id)
      return item?.type === "module"
        ? `${item.data.name}.${handle}`
        : (item?.data.name ?? "")
    }
    const name = label(node.id, probe.name)
    // The pin itself drives the signal, unless it's an input of a block.
    const isDriver =
      node.type === "port"
        ? port.direction !== "output"
        : port.direction === "output"
    return {
      name,
      width: rangeOf(port.width) || "1 bit",
      from: isDriver ? name : undefined,
      to: isDriver
        ? targets
            .map(({ target, targetHandle }) => label(target, targetHandle))
            .join(", ")
        : name,
      nodes: [node.id, ...targets.map(({ target }) => target)],
    }
  }

  // A signal inside a block.
  const { module, name: block } = (node as ModuleNode).data
  const row: Row = {
    name: [block, probe.scope, probe.name].filter(Boolean).join("."),
    nodes: [node.id],
    inside: block,
  }
  const scopes = internals[insideKey(node as ModuleNode)]
  if (!scopes) return { ...row, from: "…", to: "…" }
  if (!scopes.length) {
    return { ...row, problem: `${module} can't be read, see Settings` }
  }
  const scope = scopes.find(({ path }) => path === probe.scope)
  const inside = `inside ${scope?.module ?? module}`
  const port = scope?.ports.find(({ name }) => name === probe.name)
  if (port) {
    const width = rangeOf(port.width) || "1 bit"
    const isOutput = port.direction === "output"
    const [from, to] = isOutput ? [inside, "outside"] : ["outside", inside]
    return { ...row, width, from, to }
  }
  const signal = scope?.signals.find(({ name }) => name === probe.name)
  if (!signal) return { ...row, problem: `No longer in ${module}` }
  const words = signal.words === undefined ? "" : ` × ${signal.words}`
  return {
    ...row,
    width: (signal.range || "1 bit") + words,
    from: `${signal.type}, ${inside}`,
    to: inside,
  }
}
