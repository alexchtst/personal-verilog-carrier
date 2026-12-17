import * as React from "react"
import { useParams } from "@tanstack/react-router"
import { ArrowLeftIcon, BoxIcon, BracesIcon, ScanEyeIcon } from "lucide-react"
import { cn } from "cn"

import { NavLink } from "@/components/common/nav-link"
import { Button } from "@/components/ui/button"
import { entryPath } from "@/lib/project/entries"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import {
  inspectedSignals,
  probeKey,
  rangeOf,
  signalOf,
  type Internals,
  type Scope,
} from "@/lib/flow/flow-design"
import { toggleProbe, useFlow } from "@/lib/flow/flow-store"

// SIDB, "see internal data build": what is inside a block after it is compiled
// with the block's parameter values.
export function FlowInternals({
  root,
  designName,
  block,
}: {
  root: string
  designName: string
  block: string
}) {
  const { id: projectId = "" } = useParams({ strict: false })
  const { design, modules, loading } = useFlow()
  const [result, setResult] = React.useState<Internals>()
  const [selectedId, setSelectedId] = React.useState<string>()

  const node = design?.nodes.find(
    (item) => item.type === "module" && item.data.name === block
  )
  const data = node?.type === "module" ? node.data : undefined
  const module = data?.module
  const params = JSON.stringify(data?.params ?? {})

  // Also again after the modules are read again from the sidebar.
  React.useEffect(() => {
    if (!module || loading) return
    let isCurrent = true
    filesApi
      .flowInternals(root, module, JSON.parse(params))
      .catch((reason): Internals => ({
        scopes: [],
        error: errorMessage(reason),
      }))
      .then((found) => isCurrent && setResult(found))
    return () => {
      isCurrent = false
    }
  }, [root, module, params, modules, loading])

  const scopes = result?.scopes ?? []
  const selected = scopes.find(({ id }) => id === selectedId) ?? scopes.at(0)

  return (
    <>
      <div className="flex h-11 shrink-0 items-center gap-2 border-b bg-muted/50 px-3">
        <Button
          variant="ghost"
          size="icon-sm"
          title={`Back to ${designName}`}
          nativeButton={false}
          render={
            <NavLink
              url={`${entryPath("projects", projectId)}/flow-generator/${designName}`}
            />
          }
        >
          <ArrowLeftIcon />
          <span className="sr-only">Back to {designName}</span>
        </Button>
        <h1 className="truncate text-sm font-medium">{block}</h1>
        <span className="truncate text-xs text-muted-foreground">{module}</span>
      </div>
      {!module ? (
        <Message>There is no block named {block} in this design.</Message>
      ) : !result ? (
        <Message>Reading the module…</Message>
      ) : (
        <>
          {result.error && (
            <p
              role="alert"
              className="max-h-32 shrink-0 overflow-y-auto border-b px-4 py-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-destructive"
            >
              {result.error}
            </p>
          )}
          {selected ? (
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
              <nav
                aria-label="Inside this block"
                className="max-h-48 shrink-0 overflow-auto border-b p-2 md:max-h-none md:w-72 md:border-r md:border-b-0"
              >
                {scopes.map((scope) => (
                  <ScopeButton
                    key={scope.id}
                    scope={scope}
                    label={scope.depth ? scope.name : block}
                    isSelected={scope === selected}
                    onClick={() => setSelectedId(scope.id)}
                  />
                ))}
              </nav>
              <ScopeDetails
                key={selected.id}
                scope={selected}
                label={selected.depth ? selected.name : block}
                nodeId={node?.id ?? ""}
              />
            </div>
          ) : (
            <Message>
              The inside can be shown when the errors above are fixed.
            </Message>
          )}
        </>
      )}
    </>
  )
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center p-4 text-center text-sm text-muted-foreground">
      <p>{children}</p>
    </div>
  )
}

export function ScopeButton({
  scope,
  label,
  isSelected,
  onClick,
}: {
  scope: Scope
  label: string
  isSelected: boolean
  onClick: () => void
}) {
  const Icon = scope.module ? BoxIcon : BracesIcon
  return (
    <button
      type="button"
      aria-current={isSelected || undefined}
      className={cn(
        "flex h-8 w-full items-center gap-2 rounded-md pr-2 text-left text-sm outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
        isSelected && "bg-muted font-medium"
      )}
      title={`${label} (${scope.module ?? scope.kind})`}
      // Deep inside there has to be room left for the name.
      style={{ paddingLeft: 8 + Math.min(scope.depth, 6) * 16 }}
      onClick={onClick}
    >
      <Icon className="size-4 shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  )
}

function ScopeDetails({
  scope,
  label,
  nodeId,
}: {
  scope: Scope
  label: string
  nodeId: string
}) {
  const { design } = useFlow()
  const edges = design?.edges ?? []
  const inspected = inspectedSignals(edges, design?.probes ?? [])
  // The inspect button of a signal in this scope.
  function inspect(name: string) {
    const probe = { node: nodeId, scope: scope.path, name }
    return {
      isInspected: inspected.has(probeKey(signalOf(edges, probe))),
      onToggle: () => toggleProbe(probe),
    }
  }
  const { module, kind, file, ports, parameters, signals } = scope
  const isEmpty = !ports.length && !parameters.length && !signals.length
  return (
    <div className="min-w-0 flex-1 space-y-6 overflow-auto p-4 text-sm">
      <div>
        <h2 className="font-medium">{label}</h2>
        <p className="text-xs text-muted-foreground">
          {module ?? kind}
          {file && `, ${file}`}
        </p>
      </div>
      <Table
        title="Parameters"
        head={["Name", "Value", "Type"]}
        rows={parameters.map(({ name, value, local }) => [
          name,
          value,
          local ? "localparam" : "parameter",
        ])}
      />
      <Table
        title="Ports"
        head={["Name", "Width", "Direction"]}
        rows={ports.map(({ name, width, direction }) => [
          name,
          rangeOf(width) || "1 bit",
          direction,
        ])}
        inspect={inspect}
      />
      <Table
        title="Internal signals"
        head={["Name", "Width", "Type"]}
        rows={signals.map(({ name, range, type, words }) => [
          name,
          range || "1 bit",
          words === undefined ? type : `memory, ${words} words`,
        ])}
        inspect={inspect}
      />
      {isEmpty && (
        <p className="text-muted-foreground">Nothing is declared in here.</p>
      )}
      <p className="text-xs text-muted-foreground">
        Signals that aren't used anywhere are left out by the compiler.
      </p>
    </div>
  )
}

function Table({
  title,
  head,
  rows,
  inspect,
}: {
  title: string
  head: string[]
  rows: string[][]
  inspect?: (name: string) => { isInspected: boolean; onToggle: () => void }
}) {
  if (!rows.length) return null
  return (
    <section className="grid gap-2">
      <h3 className="font-medium">
        {title}{" "}
        <span className="font-normal text-muted-foreground">{rows.length}</span>
      </h3>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full table-fixed text-left text-xs">
          <thead className="border-b text-muted-foreground">
            <tr>
              {head.map((text) => (
                <th key={text} scope="col" className="px-3 py-2 font-normal">
                  {text}
                </th>
              ))}
              {inspect && (
                <th scope="col" className="w-12">
                  <span className="sr-only">Inspect</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="font-mono">
            {rows.map((cells) => (
              <tr key={cells[0]} className="border-b last:border-b-0">
                {cells.map((text, index) => (
                  <td key={index} className="px-3 py-1.5 wrap-anywhere">
                    {text}
                  </td>
                ))}
                {inspect && (
                  <td className="pr-2 text-right">
                    <InspectToggle name={cells[0]} {...inspect(cells[0])} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function InspectToggle({
  name,
  isInspected,
  onToggle,
}: {
  name: string
  isInspected: boolean
  onToggle: () => void
}) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      title={isInspected ? "Stop inspecting" : "Inspect"}
      aria-label={`Inspect ${name}`}
      aria-pressed={isInspected}
      className={
        isInspected
          ? "text-sky-600 dark:text-sky-400"
          : "text-muted-foreground/60"
      }
      onClick={onToggle}
    >
      <ScanEyeIcon />
    </Button>
  )
}
