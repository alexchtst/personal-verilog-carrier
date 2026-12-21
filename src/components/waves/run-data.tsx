import * as React from "react"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PauseIcon,
  PlayIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ExportCsv } from "@/components/waves/export-csv"
import { WaveTable } from "@/components/waves/wave-table"
import { WaveView, type Markers, type View } from "@/components/waves/wave-view"
import { setResultView, useFlow } from "@/lib/flow/flow-store"
import { changeView, useTableView } from "@/lib/waves/table-view"
import {
  indexAt,
  radixes,
  textAt,
  type Radix,
  type Vcd,
  type Wave,
} from "@/lib/waves/vcd"

const FIRST_CYCLES = 30 // visible at the start
const speeds = [1, 2, 5, 10, 30, 100, 1000] // cycles per second

// What was recorded in a simulation. The waves and the table are separate pages
// with the same cursor: a cycle chosen in the table is also where the waves are.
export function RunData({
  vcd,
  all = vcd.waves,
  trace,
  name,
  viewKey,
  view: resultView,
  startCycle = 0,
  onCycleChange,
  children,
}: {
  vcd: Vcd
  all?: Wave[] // also what isn't in this part of the design
  trace?: React.ComponentProps<typeof WaveView>["trace"]
  name: string // of an exported file
  viewKey: string // what the choices for the table are saved for
  view: "wave" | "table"
  startCycle?: number
  onCycleChange?: (cycle: number) => void
  // Shown instead of the waves or the table.
  children?: (props: {
    cursor: number
    radix: Radix
    onSelect: (time: number) => void
  }) => React.ReactNode
}) {
  const { waves, end, picoseconds } = vcd
  const primary = waves[1]
  const clocks = waves.flatMap(({ isCycle }, index) => (isCycle ? [index] : []))
  const { radix } = useFlow()
  const last = primary.times.length - 1
  const [cursor, setCursor] = React.useState(
    () => primary.times[Math.min(startCycle, last)]
  )
  const { speed } = useTableView(viewKey)
  const [markers, setMarkers] = React.useState<Markers>({})
  const [isPlaying, setIsPlaying] = React.useState(false)
  const [view, setView] = React.useState<View>(() => {
    const span = primary.times[FIRST_CYCLES] ?? Math.max(end, 1)
    const isVisible = cursor <= span
    const from = isVisible ? 0 : Math.min(cursor - span / 2, end - span)
    return { from, to: from + span }
  })

  function handleSelect(time: number) {
    setCursor(time)
    if (time >= view.from && time <= view.to) return
    const span = view.to - view.from
    const from = Math.min(Math.max(time - span / 2, 0), end - span)
    setView({ from, to: from + span })
  }

  const cycle = Math.max(indexAt(primary.times, cursor), 0)
  React.useEffect(() => onCycleChange?.(cycle), [cycle, onCycleChange])

  function togglePlay() {
    if (!isPlaying && cycle === last) handleSelect(primary.times[0])
    setIsPlaying(!isPlaying)
  }

  // Follows the clock on the wall, so a slow drawing skips cycles.
  const advance = React.useEffectEvent((cycles: number) => {
    const next = Math.min(cycle + cycles, last)
    handleSelect(primary.times[next])
    if (next === last) setIsPlaying(false)
  })
  React.useEffect(() => {
    if (!isPlaying) return
    const start = performance.now()
    let done = 0
    let frame = requestAnimationFrame(function play(now) {
      const due = Math.floor(((now - start) / 1000) * speed)
      if (due > done) {
        advance(due - done)
        done = due
      }
      frame = requestAnimationFrame(play)
    })
    return () => cancelAnimationFrame(frame)
  }, [isPlaying, speed])

  // The arrow keys step through the cycles and the space bar plays them, except
  // where they do something else.
  const step = React.useEffectEvent((event: KeyboardEvent) => {
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    const target = event.target as Element
    if (event.ctrlKey || event.altKey || event.metaKey) return
    if (target.closest("input, textarea, select, canvas, [role=menu]")) return
    if (event.key === " " && !target.closest("button, a, [role=dialog]")) {
      event.preventDefault()
      if (!event.repeat) togglePlay()
    }
    if (!direction || event.shiftKey) return
    event.preventDefault()
    const next = Math.min(Math.max(cycle + direction, 0), last)
    handleSelect(primary.times[next])
  })
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => step(event)
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [])

  const cycleAt = (time: number) => Math.max(indexAt(primary.times, time), 0)
  const { a, b } = markers
  const exportCsv = (
    <ExportCsv
      vcd={vcd}
      all={all}
      name={name}
      viewKey={viewKey}
      view={resultView}
      markers={
        a === undefined || b === undefined
          ? undefined
          : [cycleAt(Math.min(a, b)), cycleAt(Math.max(a, b))]
      }
    />
  )
  const clockName = (index: number) =>
    waves[index].label.replace(/\.cycle$/, "")
  const toolbar = (extra?: React.ReactNode) => (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5">
      <div className="mr-auto flex items-center gap-3 text-xs tabular-nums">
        <div className="flex items-center gap-0.5">
          <CycleField
            label={clocks.length > 1 ? `${clockName(1)} cycle` : "Cycle"}
            cycle={cycle}
            last={last}
            onChange={(next) => handleSelect(primary.times[next])}
          />
          <Button
            variant="ghost"
            size="icon-xs"
            title="Previous cycle (←)"
            aria-label="Previous cycle"
            disabled={cycle === 0}
            onClick={() => handleSelect(primary.times[cycle - 1])}
          >
            <ChevronLeftIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            title="Next cycle (→)"
            aria-label="Next cycle"
            disabled={cycle === last}
            onClick={() => handleSelect(primary.times[cycle + 1])}
          >
            <ChevronRightIcon />
          </Button>
          <Button
            variant={isPlaying ? "secondary" : "ghost"}
            size="xs"
            title={
              isPlaying
                ? "Stop at this cycle (Space)"
                : "Go through the cycles until the last one (Space)"
            }
            disabled={last === 0}
            onClick={togglePlay}
          >
            {isPlaying ? <PauseIcon /> : <PlayIcon />}
            {isPlaying ? "Pause" : "Play"}
          </Button>
          <select
            value={speed}
            aria-label="Speed"
            title="Cycles per second"
            className="h-6 rounded-lg border bg-background px-1 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            onChange={(event) =>
              changeView(viewKey, { speed: Number(event.target.value) })
            }
          >
            {speeds.map((item) => (
              <option key={item} value={item}>
                {item}/s
              </option>
            ))}
          </select>
        </div>
        {clocks.slice(1).map((index) => (
          <span key={index}>
            <span className="text-muted-foreground">
              {clockName(index)} cycle
            </span>{" "}
            {textAt(waves[index], cursor, "Unsigned")}
          </span>
        ))}
        <span className="text-muted-foreground">
          {+((cursor * picoseconds) / 1000).toFixed(3)} ns
        </span>
      </div>
      <Choice
        label="Number format"
        options={radixes}
        value={radix}
        onChange={(next) => setResultView({ radix: next })}
      />
      {extra && <div className="flex items-center gap-1">{extra}</div>}
    </div>
  )

  if (children) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {toolbar()}
        {children({ cursor, radix, onSelect: handleSelect })}
      </div>
    )
  }
  if (resultView === "wave") {
    return (
      <WaveView
        vcd={vcd}
        all={all}
        trace={trace}
        viewKey={viewKey}
        radix={radix}
        cursor={cursor}
        setCursor={setCursor}
        onGo={handleSelect}
        markers={markers}
        setMarkers={setMarkers}
        view={view}
        setView={setView}
        toolbar={(buttons) =>
          toolbar(
            <>
              {buttons}
              {exportCsv}
            </>
          )
        }
      />
    )
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {toolbar(exportCsv)}
      <WaveTable
        vcd={vcd}
        viewKey={viewKey}
        radix={radix}
        cursor={cursor}
        onSelect={handleSelect}
      />
    </div>
  )
}

// Where the cursor is, and a way to go to another cycle.
function CycleField({
  label,
  cycle,
  last,
  onChange,
}: {
  label: string
  cycle: number
  last: number
  onChange: (cycle: number) => void
}) {
  const [draft, setDraft] = React.useState<string>() // while typing

  function apply() {
    const next = Math.min(Math.max(Math.round(Number(draft)), 0), last)
    if (draft?.trim() && !Number.isNaN(next)) onChange(next)
    setDraft(undefined)
  }
  return (
    <label className="flex items-center gap-1.5">
      {label}
      <Input
        value={draft ?? cycle}
        inputMode="numeric"
        autoComplete="off"
        title={`Go to a cycle, 0 to ${last}`}
        className="h-6 w-16 px-2 text-xs md:text-xs"
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.target.select()}
        onBlur={apply}
        onKeyDown={(event) => event.key === "Enter" && apply()}
      />
    </label>
  )
}

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly T[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-1">
      {options.map((option) => (
        <Button
          key={option}
          size="xs"
          variant={option === value ? "secondary" : "ghost"}
          aria-pressed={option === value}
          className="capitalize"
          onClick={() => onChange(option)}
        >
          {option}
        </Button>
      ))}
    </div>
  )
}
