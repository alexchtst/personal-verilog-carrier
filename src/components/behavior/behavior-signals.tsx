import * as React from "react"
import { ListFilterIcon, SearchIcon } from "lucide-react"

import { CycleTable } from "@/components/waves/cycle-table"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { Scope } from "@/lib/flow/flow-design"
import {
  endOfCycle,
  indexAt,
  type Radix,
  type Vcd,
  type Wave,
} from "@/lib/waves/vcd"

const kinds = ["all", "ports", "reg", "wire"] as const
type Kind = (typeof kinds)[number]

type Row = {
  label: string // "u_ptr.count[3]"
  path: string // of the part it is in
  name: string
  type: string
  kind: Kind
  wave?: Wave
}

function rowsOf(scopes: Scope[], waves: Map<string, Wave>) {
  const rows: Row[] = []
  for (const { path, ports, signals } of scopes) {
    const add = (name: string, type: string, kind: Kind) => {
      const label = path ? `${path}.${name}` : name
      rows.push({ label, path, name, type, kind, wave: waves.get(label) })
    }
    for (const { name, direction } of ports) add(name, direction, "ports")
    for (const { name, type, words, first = 0 } of signals) {
      const kind = type.startsWith("wire") ? "wire" : "reg"
      if (words === undefined) {
        add(name, type, kind)
        continue
      }
      for (let index = first; index < first + words; index++) {
        // Only the first words are recorded.
        const word = `${name}[${index}]`
        if (!waves.has(path ? `${path}.${word}` : word)) break
        add(word, "memory", kind)
      }
    }
  }
  return rows
}

// The value of every signal in the chosen cycle and the ones before it.
export function BehaviorSignals({
  vcd,
  scopes,
  scope,
  viewKey,
  radix,
  cursor,
  onSelect,
}: {
  vcd: Vcd
  scopes: Scope[]
  scope?: string // undefined for everything
  viewKey: string
  radix: Radix
  cursor: number
  onSelect: (time: number) => void
}) {
  const [search, setSearch] = React.useState("")
  const [kind, setKind] = React.useState<Kind>("all")
  const [onlyChanged, setOnlyChanged] = React.useState(false)
  const [onlyUnknown, setOnlyUnknown] = React.useState(false)
  const { times } = vcd.waves[1]
  const waves = new Map(vcd.waves.map((wave) => [wave.label, wave]))
  const all = rowsOf(scopes, waves)

  const cycle = Math.max(indexAt(times, cursor), 0)
  const valueIn = (wave: Wave, cycle: number) =>
    wave.values[indexAt(wave.times, endOfCycle(vcd.waves[1], cycle, vcd.end))]
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const isInScope = ({ path }: Row) => scope === undefined || path === scope
  const found = all.filter((row) => {
    const { wave, label } = row
    const value = wave && valueIn(wave, cycle)
    return (
      // Searching looks in every part.
      (words.length
        ? words.every((word) => label.toLowerCase().includes(word))
        : isInScope(row)) &&
      (kind === "all" || row.kind === kind) &&
      (!onlyChanged ||
        (!!wave && cycle > 0 && valueIn(wave, cycle - 1) !== value)) &&
      (!onlyUnknown || /[xz]/.test(value ?? ""))
    )
  })

  const filter = (label: string, isOn: boolean, onClick: () => void) => (
    <Button
      variant={isOn ? "secondary" : "ghost"}
      size="xs"
      className="capitalize"
      aria-pressed={isOn}
      onClick={onClick}
    >
      {label}
    </Button>
  )

  return (
    <CycleTable
      vcd={vcd}
      clock={1}
      rows={found}
      pool={all.filter(isInScope)}
      viewKey={viewKey}
      radix={radix}
      cursor={cursor}
      onSelect={onSelect}
      empty={
        onlyChanged ? "Nothing here changed in this cycle." : "No signals here."
      }
    >
      <div className="relative w-44">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={search}
          aria-label="Search signals"
          placeholder="Search every signal"
          className="h-7 pl-7 text-xs md:text-xs"
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <div role="group" aria-label="Kind" className="flex gap-1">
        {kinds.map((item) => (
          <React.Fragment key={item}>
            {filter(item, item === kind, () => setKind(item))}
          </React.Fragment>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <ListFilterIcon className="size-3.5 text-muted-foreground" />
        {filter("Changed", onlyChanged, () => setOnlyChanged(!onlyChanged))}
        {filter("X / Z", onlyUnknown, () => setOnlyUnknown(!onlyUnknown))}
      </div>
    </CycleTable>
  )
}
