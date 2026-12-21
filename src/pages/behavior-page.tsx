import * as React from "react"
import { useParams } from "@tanstack/react-router"
import { cn } from "cn"
import { PlayIcon, SquareIcon } from "lucide-react"

import {
  BehaviorCanvas,
  EmptyCanvas,
} from "@/components/behavior/behavior-canvas"
import { BehaviorCode } from "@/components/behavior/behavior-code"
import { selectClass } from "@/components/behavior/behavior-inputs"
import { BehaviorSignals } from "@/components/behavior/behavior-signals"
import { SignalTrace } from "@/components/behavior/signal-trace"
import { ScopeButton } from "@/components/flow/flow-internals"
import { Note } from "@/components/flow/flow-run"
import { LogPanel } from "@/components/common/log-panel"
import { RunData } from "@/components/waves/run-data"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useCurrentEntry } from "@/hooks/use-current-entry"
import { useTraces } from "@/hooks/use-traces"
import { cyclesError } from "@/lib/behavior/behavior"
import {
  errorsOf,
  flushBench,
  openBehavior,
  runBehavior,
  setCycle,
  setCycles,
  setPrimary,
  setScope,
  stopBehavior,
  useBehavior,
  viewOf,
  type BehaviorView,
  type Result,
} from "@/lib/behavior/behavior-store"
import { MAX_CYCLES } from "@/lib/flow/flow-design"
import { runTime, statusText } from "@/lib/flow/flow-runs"
import { loadProject, useFlow } from "@/lib/flow/flow-store"
import { clockNames, type Bench } from "@/lib/behavior/trigger"
import { withNames } from "@/lib/waves/signal-sources"
import type { Vcd } from "@/lib/waves/vcd"
import { NotFoundPage } from "@/pages/not-found-page"

const MAX_WAVES = 200

// All that matters for a simulation, so not where the blocks are.
const contentOf = ({ params, cycles, primary, triggers, edges }: Bench) =>
  JSON.stringify([
    params,
    cycles,
    primary,
    triggers.map((trigger) => ({ ...trigger, position: undefined })),
    edges,
  ])

export function BehaviorPage() {
  const current = useCurrentEntry()
  const { module } = useParams({ strict: false })
  if (!current?.entry) return <NotFoundPage />

  const { rootFolder } = current.entry
  if (!rootFolder) {
    return (
      <p className="text-sm text-muted-foreground">
        Set a root project first, under Options on the project's page.
      </p>
    )
  }
  return <Inspector root={rootFolder} module={module} />
}

function Inspector({ root, module }: { root: string; module?: string }) {
  const { view: viewName } = useParams({ strict: false })
  const { modules } = useFlow()
  const behavior = useBehavior()
  const isCurrent = behavior.root === root && behavior.module === module
  const { info, bench, result, error, saveError } = behavior
  const view = viewOf(viewName)

  React.useEffect(() => {
    loadProject(root)
  }, [root])
  // Also after the files were read again, they can have other ports now.
  React.useEffect(() => {
    if (module) openBehavior(root, module)
    return () => {
      flushBench()
    }
  }, [root, module, modules])

  return (
    // The page height minus the header (4rem) and the bottom padding (1rem).
    <div className="flex h-[calc(100svh-5rem)] min-h-64 flex-col overflow-hidden rounded-xl border">
      {!module ? (
        <EmptyCanvas />
      ) : isCurrent && info && bench ? (
        <>
          <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b bg-muted/50 px-3 py-1">
            <h1 className="truncate text-sm font-medium">
              <span className="text-muted-foreground">{module} / </span>
              <span className="capitalize">{view}</span>
            </h1>
            <RunState result={result} />
            <RunControls
              module={module}
              bench={bench}
              canRun={
                !cyclesError(bench.cycles) &&
                bench.triggers.length > 0 &&
                bench.triggers.every(
                  (trigger) =>
                    !Object.keys(errorsOf(trigger, behavior, modules)).length
                )
              }
            />
          </div>
          {error && <Note isError>{error}</Note>}
          {saveError && <Note isError>Not saved: {saveError}</Note>}
          {!error && info.error && <Note isError>{info.error}</Note>}
          {view === "canvas" ? (
            <>
              <BehaviorCanvas key={module} info={info} bench={bench} />
              {result && (
                <LogPanel
                  key={result.info.createdAt}
                  log={result.log}
                  isAlone={false}
                  startOpen={result.info.status !== "done"}
                />
              )}
            </>
          ) : result ? (
            <Results
              root={root}
              view={view}
              result={result}
              isOutdated={
                // Runs of the first version have no bench.
                !result.info.bench ||
                contentOf(result.info.bench) !== contentOf(bench)
              }
            />
          ) : (
            <Message>
              Nothing is simulated yet. Make a trigger on the canvas, then press
              Run.
            </Message>
          )}
        </>
      ) : (
        <Message isError={isCurrent && !!error}>
          {isCurrent && error ? error : "Loading…"}
        </Message>
      )}
    </div>
  )
}

function Message({
  children,
  isError,
}: {
  children: React.ReactNode
  isError?: boolean
}) {
  return (
    <div
      role={isError ? "alert" : undefined}
      className="flex flex-1 items-center justify-center p-4 text-center text-sm whitespace-pre-wrap text-muted-foreground"
    >
      {children}
    </div>
  )
}

function RunState({ result }: { result?: Result }) {
  return (
    <span className="mr-auto truncate text-xs text-muted-foreground">
      {result && (
        <>
          {runTime(result.info.createdAt)},{" "}
          <span
            className={
              result.info.status === "done" ? undefined : "text-destructive"
            }
          >
            {statusText[result.info.status]}
          </span>
        </>
      )}
    </span>
  )
}

function RunControls({
  module,
  bench: { cycles, primary, triggers },
  canRun,
}: {
  module: string
  bench: Bench
  canRun: boolean
}) {
  const { running } = useBehavior()
  const clocks = clockNames(triggers)
  return (
    <div className="flex shrink-0 items-center gap-2">
      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Input
          type="number"
          min={1}
          max={MAX_CYCLES}
          value={cycles || ""}
          aria-invalid={!!cyclesError(cycles)}
          title={`1 to ${MAX_CYCLES}`}
          className="h-6 w-20 px-2 text-xs text-foreground md:text-xs"
          onChange={(event) => setCycles(Number(event.target.value))}
          onKeyDown={(event) =>
            event.key === "Enter" && canRun && runBehavior()
          }
        />
        cycles
      </label>
      {clocks.length > 1 && (
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          of
          <select
            value={clocks.find((name) => name === primary) ?? clocks[0]}
            aria-label="Clock that counts the cycles"
            className={cn(selectClass, "h-6")}
            onChange={(event) => setPrimary(event.target.value)}
          >
            {clocks.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      )}
      {running === module ? (
        <Button variant="destructive" size="xs" onClick={stopBehavior}>
          <SquareIcon />
          Stop
        </Button>
      ) : (
        <Button size="xs" disabled={!canRun || !!running} onClick={runBehavior}>
          <PlayIcon />
          Run
        </Button>
      )}
    </div>
  )
}

// The same cycle and part of the module in every view.
function Results({
  root,
  view,
  result: { info, vcd: recorded, log, changed },
  isOutdated,
}: {
  root: string
  view: Exclude<BehaviorView, "canvas">
  result: Result
  isOutdated: boolean
}) {
  const { scope, cycle } = useBehavior()
  const { scopes, skipped } = info
  const viewKey = `${root} behavior ${info.module}`
  // Another version of the module may not have it anymore.
  const chosen = scopes.some(({ path }) => path === scope) ? scope : undefined
  const isChart = view === "wave" || view === "table"
  const traces = useTraces(root, scopes)
  const vcd = React.useMemo(
    () =>
      recorded && {
        ...recorded,
        waves: withNames(recorded.waves, scopes, traces),
      },
    [recorded, scopes, traces]
  )
  const inScope = React.useMemo(
    () => (vcd && isChart ? wavesOf(vcd, scopes, chosen) : undefined),
    [vcd, isChart, scopes, chosen]
  )

  return (
    <>
      {isOutdated && (
        <Note>The canvas was changed after this run. Run again to see it.</Note>
      )}
      {changed.length > 0 && (
        <Note>Changed after this run: {changed.join(", ")}</Note>
      )}
      {skipped.length > 0 && view === "signals" && (
        <Note>Couldn't be recorded: {skipped.join(", ")}</Note>
      )}
      {inScope && inScope.hidden > 0 && (
        <Note>
          {inScope.hidden} more signals and memory words aren't shown here.
          Choose a smaller part, or find them under Signals.
        </Note>
      )}
      {vcd && (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav
            aria-label="Inside this module"
            className="max-h-32 shrink-0 overflow-auto border-b p-2 md:max-h-none md:w-56 md:border-r md:border-b-0"
          >
            {view !== "code" && (
              <button
                type="button"
                aria-current={chosen === undefined || undefined}
                className="flex h-8 w-full items-center rounded-md px-2 text-left text-sm outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-[current]:bg-muted aria-[current]:font-medium"
                onClick={() => setScope()}
              >
                Everything
              </button>
            )}
            {scopes.map((item) => (
              <ScopeButton
                key={item.id}
                scope={item}
                label={item.depth ? item.name : info.module}
                isSelected={
                  item.path === (view === "code" ? (chosen ?? "") : chosen)
                }
                onClick={() => setScope(item.path)}
              />
            ))}
          </nav>
          <RunData
            key={info.createdAt}
            vcd={inScope?.vcd ?? vcd}
            all={vcd.waves}
            trace={(props) => (
              <SignalTrace
                root={root}
                waves={vcd.waves}
                scopes={scopes}
                traces={traces}
                {...props}
              />
            )}
            name={info.module}
            viewKey={viewKey}
            view={view === "table" ? "table" : "wave"}
            startCycle={cycle}
            onCycleChange={setCycle}
          >
            {isChart
              ? undefined
              : ({ cursor, radix, onSelect }) =>
                  view === "code" ? (
                    <BehaviorCode
                      root={root}
                      vcd={vcd}
                      scopes={scopes}
                      scope={chosen}
                      radix={radix}
                      cursor={cursor}
                    />
                  ) : (
                    <BehaviorSignals
                      vcd={vcd}
                      viewKey={viewKey}
                      scopes={scopes}
                      scope={chosen}
                      radix={radix}
                      cursor={cursor}
                      onSelect={onSelect}
                    />
                  )}
          </RunData>
        </div>
      )}
      <LogPanel log={log} isAlone={!vcd} startOpen={info.status !== "done"} />
    </>
  )
}

// The clocks and the signals of one part. Words of memories are left out, those
// are too many to look at as waves.
function wavesOf(
  vcd: Vcd,
  scopes: Result["info"]["scopes"],
  path: string | undefined
) {
  const labels = new Set(
    scopes
      .filter((scope) => path === undefined || scope.path === path)
      .flatMap(({ path, ports, signals }) =>
        [...ports, ...signals].map(({ name }) =>
          path ? `${path}.${name}` : name
        )
      )
  )
  const clockCount = vcd.waves.findLastIndex(({ isCycle }) => isCycle) + 1
  const others = vcd.waves.slice(clockCount)
  const found = others.filter(({ label }) => labels.has(label))
  const isIn = (label: string) =>
    path === undefined ||
    label.slice(0, Math.max(label.lastIndexOf("."), 0)) === path
  const total = others.filter(({ label }) => isIn(label)).length
  const shown = found.slice(0, MAX_WAVES)
  return {
    vcd: { ...vcd, waves: [...vcd.waves.slice(0, clockCount), ...shown] },
    hidden: total - shown.length,
  }
}
