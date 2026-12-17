import { useNavigate, useParams } from "@tanstack/react-router"
import { PlayIcon, SquareIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { MAX_CYCLES, inspectKey, nextRunName } from "@/lib/flow/flow-design"
import {
  changeCycles,
  runDesign,
  stopRun,
  useFlow,
} from "@/lib/flow/flow-store"

// How long to simulate, and start or stop.
export function RunControls() {
  const { id = "", design: name = "" } = useParams({ strict: false })
  const navigate = useNavigate()
  const { design, runs, running, resultView } = useFlow()
  const cycles = design?.cycles ?? 0
  const isValid =
    Number.isInteger(cycles) && cycles >= 1 && cycles <= MAX_CYCLES

  // Running the same signals again updates the run they already have.
  const own = runs.filter((run) => run.design === name)
  const inspect = design && inspectKey(design)
  const updated = own.find((run) => run.name && run.inspect === inspect)
  const runName =
    updated?.name ?? nextRunName(own.flatMap((run) => run.name ?? []))

  async function handleRun() {
    const run = await runDesign()
    if (!run) return
    navigate({
      to: "/project/$id/flow-generator/$design/run/$run/{-$view}",
      params: { id, design: name, run, view: resultView },
    })
  }

  return (
    <div className="flex shrink-0 items-center gap-1">
      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Input
          type="number"
          min={1}
          max={MAX_CYCLES}
          value={cycles || ""}
          disabled={running}
          aria-invalid={!isValid}
          title={`1 to ${MAX_CYCLES}`}
          className="h-6 w-20 px-2 text-xs md:text-xs"
          onChange={(event) => changeCycles(Number(event.target.value))}
          onKeyDown={(event) => {
            if (event.key === "Enter" && isValid) handleRun()
          }}
        />
        cycles
      </label>
      <span
        title={
          updated
            ? `These signals were run before, so ${runName} is updated`
            : "These signals weren't run before, so this makes a new run"
        }
        className="max-w-40 truncate px-1 text-xs text-muted-foreground"
      >
        {updated ? `updates ${runName}` : `new ${runName}`}
      </span>
      {running ? (
        <Button variant="destructive" size="xs" onClick={stopRun}>
          <SquareIcon />
          Stop
        </Button>
      ) : (
        <Button size="xs" disabled={!isValid} onClick={handleRun}>
          <PlayIcon />
          Run
        </Button>
      )}
    </div>
  )
}
