import * as React from "react"
import { DownloadIcon } from "lucide-react"

import { SelectField } from "@/components/common/select-field"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { download } from "@/lib/download"
import { columnsOf, csvLines, type CsvOptions } from "@/lib/waves/csv"
import { useTableView } from "@/lib/waves/table-view"
import { radixes, type Radix, type Vcd, type Wave } from "@/lib/waves/vcd"
import { rowsOf, tableRowsOf } from "@/lib/waves/wave-rows"

const PREVIEW = 6 // rows

type Props = {
  vcd: Vcd
  all: Wave[] // also what isn't in this part of the design
  name: string // of the file
  viewKey: string
  view: "wave" | "table"
  markers: [from: number, to: number] | undefined // cycles
}

export function ExportCsv(props: Props) {
  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button variant="ghost" size="xs" title="Save the values as a file" />
        }
      >
        <DownloadIcon />
        Export CSV
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Export CSV</DialogTitle>
          <DialogDescription>
            The recorded values for other programs.
          </DialogDescription>
        </DialogHeader>
        <CsvForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

function CsvForm({ vcd, all, name, viewKey, view, markers }: Props) {
  const tableView = useTableView(viewKey)
  const shown =
    view === "table"
      ? tableRowsOf(vcd, tableView)
      : rowsOf(vcd, all, tableView).flatMap((row) =>
          "wave" in row ? [row.wave] : []
        )
  const [isAll, setIsAll] = React.useState(false)
  const [layout, setLayout] = React.useState<CsvOptions["layout"]>("cycles")
  const [radix, setRadix] = React.useState<Radix>("Unsigned")
  const [hasNames, setHasNames] = React.useState(true)
  const [clock, setClock] = React.useState(1)
  const last = vcd.waves[clock].times.length - 1
  const [range, setRange] = React.useState(() => ({
    from: String(markers?.[0] ?? 0),
    to: String(markers?.[1] ?? last),
  }))

  const clocks = vcd.waves.flatMap(({ isCycle }, index) =>
    isCycle ? [index] : []
  )
  const [from, to] = [range.from, range.to].map((text) =>
    /^\d+$/.test(text.trim()) ? Number(text) : -1
  )
  const isValid = from >= 0 && from <= to && to <= last
  const options: CsvOptions = {
    waves: isAll ? all : shown,
    clock,
    from,
    to,
    radix,
    hasNames,
    layout,
  }
  const count = (waves: Wave[]) => columnsOf(vcd, { ...options, waves }).length
  const columns = columnsOf(vcd, options)
  const states = columns.some(({ names }) => names)
  const preview = isValid
    ? csvLines(vcd, { ...options, to: Math.min(to, from + PREVIEW - 1) })
    : []

  function handleSave() {
    const part = from === 0 && to === last ? "" : `_${from}-${to}`
    const lines = csvLines(vcd, options)
    download(`${name}${part}.csv`, new Blob(lines, { type: "text/csv" }))
  }

  return (
    <form
      className="grid min-w-0 gap-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault()
        if (isValid && columns.length) handleSave()
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Signals"
          value={isAll ? "all" : "shown"}
          onChange={(value) => setIsAll(value === "all")}
          options={[
            ["shown", `Shown here (${count(shown)})`],
            ["all", `Everything recorded (${count(all)})`],
          ]}
        />
        <SelectField
          label="Rows"
          value={layout}
          onChange={setLayout}
          options={[
            ["cycles", "One per cycle"],
            ["changes", "One per change of a signal"],
          ]}
        />
        <SelectField
          label="Numbers"
          value={radix}
          onChange={setRadix}
          options={radixes.map((item) => [item, item])}
        />
        {clocks.length > 1 && (
          <SelectField
            label="Cycles of"
            value={String(clock)}
            onChange={(value) => {
              const next = Number(value)
              setClock(next)
              const end = vcd.waves[next].times.length - 1
              setRange({ from: "0", to: String(end) })
            }}
            options={clocks.map((index) => [
              String(index),
              vcd.waves[index].label.replace(/\.cycle$/, ""),
            ])}
          />
        )}
        <div className="grid gap-1.5">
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
                  aria-invalid={!isValid}
                  className="h-7 w-20 px-2 text-xs text-foreground md:text-xs"
                  onChange={(event) =>
                    setRange({ ...range, [side]: event.target.value })
                  }
                />
              </React.Fragment>
            ))}
            of 0 to {last}
          </div>
        </div>
      </div>
      {states && radix !== "Binary" && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={hasNames}
            className="size-4 shrink-0 accent-foreground"
            onChange={(event) => setHasNames(event.target.checked)}
          />
          Names of states instead of their numbers
        </label>
      )}
      {isValid ? (
        <pre
          aria-label="First rows"
          className="max-h-48 overflow-auto rounded-lg border bg-muted/50 p-3 font-mono text-xs"
        >
          {preview.slice(0, PREVIEW + 1).join("")}
        </pre>
      ) : (
        <p role="alert" className="text-xs text-destructive">
          Choose cycles from 0 to {last}.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {layout === "cycles"
          ? "The values at the end of each cycle, like in the table. Clocks have no column. "
          : "First what every signal is at the start, then every change. "}
        x is unknown and z isn't driven.
      </p>
      <DialogFooter>
        <Button type="submit" disabled={!isValid || !columns.length}>
          <DownloadIcon />
          Save CSV
        </Button>
      </DialogFooter>
    </form>
  )
}
