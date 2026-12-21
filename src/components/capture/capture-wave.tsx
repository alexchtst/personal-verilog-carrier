import * as React from "react"

import { CaptureFrame, Check } from "@/components/capture/capture-frame"
import { SelectField } from "@/components/common/select-field"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useLoaded } from "@/hooks/use-loaded"
import { useTraces } from "@/hooks/use-traces"
import { wavePicture } from "@/lib/capture/wave-picture"
import type { Scope } from "@/lib/flow/flow-design"
import type { Source } from "@/lib/capture/capture-items"
import { withNames } from "@/lib/waves/signal-sources"
import { useTableView } from "@/lib/waves/table-view"
import { radixes, type Radix, type Vcd } from "@/lib/waves/vcd"
import { rowsOf } from "@/lib/waves/wave-rows"

const FIRST_CYCLES = 20
const MAX_CYCLES = 300 // more doesn't fit on paper
const FIRST_SIGNALS = 12
const MAX_LISTED = 300

type Props = { root: string; source: Source }

// Part of the waves of a simulation.
export function CaptureWave(props: Props) {
  const { load } = props.source
  const { value, error } = useLoaded(load)
  if (value?.vcd) {
    return <WaveForm {...props} recorded={value.vcd} scopes={value.scopes} />
  }
  return (
    <CaptureFrame
      name=""
      message={
        error ?? (value ? "This run ended before the first cycle." : "Loading…")
      }
    >
      {null}
    </CaptureFrame>
  )
}

function WaveForm({
  root,
  source: { name, viewKey },
  recorded,
  scopes,
}: Props & { recorded: Vcd; scopes: Scope[] }) {
  const view = useTableView(viewKey)
  const traces = useTraces(root, scopes)
  // In the order of the Wave page, also what is in a closed group there.
  const { vcd, rows } = React.useMemo(() => {
    const waves = withNames(recorded.waves, scopes, traces)
    const groups = view.groups.map((group) => ({ ...group, closed: false }))
    const vcd = { ...recorded, waves }
    return { vcd, rows: rowsOf(vcd, waves, { ...view, groups }) }
  }, [recorded, scopes, traces, view])
  const labels = rows.flatMap((row) => ("wave" in row ? [row.wave.label] : []))

  // The clock, and what was pinned or grouped. Otherwise the first signals.
  const [selected, setSelected] = React.useState(() => {
    const [clock, , ...others] = labels
    const marked = others.filter(
      (label) =>
        view.pinned.includes(label) ||
        view.groups.some((group) => group.labels.includes(label))
    )
    const outside = others.filter((label) => !label.includes("."))
    const first = outside.length ? outside : others
    return [clock, ...(marked.length ? marked : first.slice(0, FIRST_SIGNALS))]
  })
  const last = vcd.waves[1].times.length - 1
  const [range, setRange] = React.useState({
    from: "0",
    to: String(Math.min(last, FIRST_CYCLES)),
  })
  const [cycleWidth, setCycleWidth] = React.useState("40")
  const [radix, setRadix] = React.useState<Radix>("Hex")
  const [isShort, setIsShort] = React.useState(false)
  const [hasGrid, setHasGrid] = React.useState(true)
  const [query, setQuery] = React.useState("")

  const numberOf = (text: string) =>
    /^\d+$/.test(text.trim()) ? Number(text) : -1
  const from = numberOf(range.from)
  const to = numberOf(range.to)
  const problem =
    from < 0 || to < from || to > last
      ? `Choose cycles from 0 to ${last}.`
      : to - from >= MAX_CYCLES
        ? `A picture has at most ${MAX_CYCLES} cycles.`
        : ""

  const draw = React.useMemo(() => {
    const isChosen = new Set(selected)
    const found = rows.filter(
      (row) => "group" in row || isChosen.has(row.wave.label)
    )
    // A group without any signal left has no title either.
    const shown = found.filter((row, index) => {
      if ("wave" in row) return true
      const next = found.at(index + 1)
      return !!next && "wave" in next && next.section === row.group
    })
    if (problem || !shown.length) return
    return (background?: string) =>
      wavePicture(vcd, shown, {
        from,
        to,
        cycleWidth: Number(cycleWidth),
        radix,
        isShort,
        hasGrid,
        background,
      })
  }, [
    vcd,
    rows,
    selected,
    problem,
    from,
    to,
    cycleWidth,
    radix,
    isShort,
    hasGrid,
  ])

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = labels.filter((label) =>
    words.every((word) => label.toLowerCase().includes(word))
  )
  const isEverything = found.every((label) => selected.includes(label))

  return (
    <CaptureFrame
      name={`${name}_wave_${from}-${to}`}
      draw={draw}
      message={problem || "Choose at least one signal."}
    >
      <div className="grid gap-1.5 text-sm">
        <span className="font-medium">Cycles</span>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {(["from", "to"] as const).map((side) => (
            <React.Fragment key={side}>
              {side === "to" && "to"}
              <Input
                value={range[side]}
                inputMode="numeric"
                autoComplete="off"
                aria-label={side === "from" ? "First cycle" : "Last cycle"}
                aria-invalid={!!problem}
                className="h-7 w-16 px-2 text-xs text-foreground md:text-xs"
                onChange={(event) =>
                  setRange({ ...range, [side]: event.target.value })
                }
              />
            </React.Fragment>
          ))}
          of 0 to {last}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          label="Numbers"
          value={radix}
          options={radixes.map((item) => [item, item])}
          onChange={setRadix}
        />
        <SelectField
          label="Width of a cycle"
          value={cycleWidth}
          options={[
            ["16", "Narrow"],
            ["40", "Normal"],
            ["72", "Wide"],
            ["120", "Very wide"],
          ]}
          onChange={setCycleWidth}
        />
      </div>
      <div className="grid gap-2">
        <Check
          label="Names without their block"
          checked={isShort}
          onChange={setIsShort}
        />
        <Check label="Grid" checked={hasGrid} onChange={setHasGrid} />
      </div>
      <fieldset className="grid min-w-0 gap-1.5 text-sm">
        <legend className="mb-1.5 font-medium">
          Signals ({selected.length})
        </legend>
        <Input
          type="search"
          value={query}
          aria-label="Search signals"
          placeholder="Search signals"
          className="h-7 px-2 text-xs md:text-xs"
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="max-h-72 overflow-auto rounded-lg border p-2">
          {found.slice(0, MAX_LISTED).map((label) => (
            <label
              key={label}
              title={label}
              className="flex items-center gap-2 py-0.5 font-mono text-xs"
            >
              <input
                type="checkbox"
                checked={selected.includes(label)}
                className="size-3.5 shrink-0 accent-foreground"
                onChange={(event) =>
                  setSelected(
                    event.target.checked
                      ? [...selected, label]
                      : selected.filter((item) => item !== label)
                  )
                }
              />
              <span className="truncate">{label}</span>
            </label>
          ))}
          {found.length > MAX_LISTED && (
            <p className="py-1 text-xs text-muted-foreground">
              {found.length - MAX_LISTED} more, search to find them.
            </p>
          )}
          {!found.length && (
            <p className="text-xs text-muted-foreground">Nothing found.</p>
          )}
        </div>
        <Button
          variant="ghost"
          size="xs"
          className="justify-self-start"
          disabled={!found.length || found.length > MAX_LISTED}
          onClick={() =>
            setSelected(
              isEverything
                ? selected.filter((label) => !found.includes(label))
                : [...new Set([...selected, ...found])]
            )
          }
        >
          {isEverything ? "Clear" : "Select"} {words.length ? "Found" : "All"}
        </Button>
        <p className="text-xs text-muted-foreground">
          The order, pins and groups are those of the Wave page.
        </p>
      </fieldset>
    </CaptureFrame>
  )
}
