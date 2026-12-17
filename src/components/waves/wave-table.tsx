import * as React from "react"

import { CycleTable } from "@/components/waves/cycle-table"
import type { Radix, Vcd } from "@/lib/waves/vcd"

// Everything that was recorded, per cycle of one of the clocks.
export function WaveTable({
  vcd,
  viewKey,
  radix,
  cursor,
  onSelect,
}: {
  vcd: Vcd
  viewKey: string
  radix: Radix
  cursor: number
  onSelect: (time: number) => void
}) {
  const [clock, setClock] = React.useState(1)
  const { waves } = vcd
  const clocks = waves.flatMap(({ isCycle }, index) => (isCycle ? [index] : []))
  // A clk has the same value at the end of every cycle of its own, so the cycles
  // of the other clocks are shown instead.
  const rows = [
    ...waves.filter((wave) => wave.isCycle && wave !== waves[clock]),
    ...waves.filter(
      (wave, index) => !wave.isCycle && !waves[index + 1]?.isCycle
    ),
  ].map((wave) => ({ label: wave.label, wave }))

  return (
    <CycleTable
      vcd={vcd}
      clock={clock}
      rows={rows}
      viewKey={viewKey}
      radix={radix}
      cursor={cursor}
      onSelect={onSelect}
      empty="No signals here."
    >
      {clocks.length > 1 && (
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          A column per cycle of
          <select
            value={clock}
            className="h-6 rounded-lg border bg-background px-1.5 text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            onChange={(event) => setClock(Number(event.target.value))}
          >
            {clocks.map((index) => (
              <option key={index} value={index}>
                {waves[index].label.replace(/\.cycle$/, "")}
                {index === 1 && " (primary)"}
              </option>
            ))}
          </select>
        </label>
      )}
    </CycleTable>
  )
}
