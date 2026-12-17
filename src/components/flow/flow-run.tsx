import * as React from "react"
import { useParams } from "@tanstack/react-router"
import { ActivityIcon, ArrowLeftIcon, InfoIcon, TableIcon } from "lucide-react"
import { cn } from "cn"

import { RunControls } from "@/components/flow/flow-run-controls"
import { LogPanel } from "@/components/common/log-panel"
import { NavLink } from "@/components/common/nav-link"
import { Button } from "@/components/ui/button"
import { RunData } from "@/components/waves/run-data"
import { entryPath } from "@/lib/project/entries"
import { errorMessage, filesApi, type RunResult } from "@/lib/project/files-api"
import { runLabel, runTime, statusText } from "@/lib/flow/flow-runs"
import { setResultView, useFlow } from "@/lib/flow/flow-store"
import { readVcd, type Vcd } from "@/lib/waves/vcd"

// The result of a simulation: the waves of the inspected signals, and the log.
export function FlowRun({
  root,
  designName,
  run,
}: {
  root: string
  designName: string
  run: string
}) {
  const { id: projectId = "", view } = useParams({ strict: false })
  const resultView = view === "table" ? "table" : "wave"
  const ViewIcon = resultView === "table" ? TableIcon : ActivityIcon
  // The next run opens in the same view.
  React.useEffect(() => setResultView({ resultView }), [resultView])
  const { notice, runs } = useFlow()
  const summary = runs.find((item) => item.run === run) // has the latest name
  const [result, setResult] = React.useState<RunResult & { vcd?: Vcd }>()
  const [error, setError] = React.useState("")
  const path = `${entryPath("projects", projectId)}/flow-generator/${designName}`

  React.useEffect(() => {
    let isCurrent = true
    filesApi.flowLoadRun(root, run).then(
      (found) => {
        if (!isCurrent) return
        const { clock, signals, status } = found.info
        const vcd = found.wave
          ? readVcd(found.wave, clock, signals, status === "done")
          : undefined
        // Without a cycle it was ended before anything was recorded.
        const hasWave = !!vcd?.waves[1].times.length
        setResult({ ...found, vcd: hasWave ? vcd : undefined })
      },
      (reason) => isCurrent && setError(errorMessage(reason))
    )
    return () => {
      isCurrent = false
    }
  }, [root, run])

  const info = result?.info
  return (
    <>
      <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b bg-muted/50 px-3 py-1">
        <Button
          variant="ghost"
          size="icon-sm"
          title={`Back to ${designName}`}
          nativeButton={false}
          render={<NavLink url={path} />}
        >
          <ArrowLeftIcon />
          <span className="sr-only">Back to {designName}</span>
        </Button>
        <h1 className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
          <span className="truncate text-muted-foreground">
            {designName}
            {summary?.name && ` / ${runLabel(summary)}`} /
          </span>
          <ViewIcon className="size-4 shrink-0" />
          {resultView === "table" ? "Table" : "Wave"}
        </h1>
        <span className="mr-auto truncate text-xs text-muted-foreground">
          {info && (
            <>
              {runTime(info.createdAt)},{" "}
              <span
                className={
                  info.status === "done" ? undefined : "text-destructive"
                }
              >
                {statusText[info.status]}
              </span>
            </>
          )}
        </span>
        <RunControls />
      </div>
      {notice && <Note isError>{notice}</Note>}
      {result && result.changed.length > 0 && (
        <Note>Changed after this run: {result.changed.join(", ")}</Note>
      )}
      {info && info.skipped.length > 0 && (
        <Note>Couldn't be recorded: {info.skipped.join(", ")}</Note>
      )}
      {result?.vcd && info?.signals.length === 0 && (
        <Note>
          Only the clock was recorded. Choose signals with Inspect on the
          canvas, then run again.
        </Note>
      )}
      {result?.vcd ? (
        <RunData
          vcd={result.vcd}
          viewKey={`${root} flow ${designName}`}
          view={resultView}
        />
      ) : (
        !result && (
          <p className="flex flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
            {error || "Loading…"}
          </p>
        )
      )}
      {result && (
        <LogPanel
          log={result.log}
          isAlone={!result.vcd}
          startOpen={result.info.status !== "done"}
        />
      )}
    </>
  )
}

export function Note({
  children,
  isError,
}: {
  children: React.ReactNode
  isError?: boolean
}) {
  return (
    <p
      role={isError ? "alert" : undefined}
      className={cn(
        "flex shrink-0 items-start gap-2 border-b px-3 py-1.5 text-xs whitespace-pre-wrap wrap-anywhere",
        isError ? "text-destructive" : "text-muted-foreground"
      )}
    >
      <InfoIcon className="mt-px size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  )
}
