import { arrange, type Section, type TableView } from "@/lib/waves/table-view"
import type { Vcd, Wave } from "@/lib/waves/vcd"

// The order of the waves, on the Wave page and everywhere they are exported.

export type WaveRow =
  | { wave: Wave; section: Section | "clock" }
  | { group: number; name: string; count: number; closed: boolean }

// Every wave in its place: the clock, the pinned ones, the groups, the rest.
export function rowsOf(
  vcd: Vcd,
  all: Wave[],
  { pinned, groups, order }: TableView,
  query = ""
): WaveRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const isFound = ({ label }: Wave) =>
    words.every((word) => label.toLowerCase().includes(word))
  const shown = new Map(vcd.waves.slice(2).map((wave) => [wave.label, wave]))
  // A pinned one can be from another part of the design.
  const everywhere = new Map(all.map((wave) => [wave.label, wave]))
  const placed = new Set([...pinned, ...groups.flatMap(({ labels }) => labels)])
  const find = (labels: string[], from: Map<string, Wave>) =>
    labels.flatMap((label) => from.get(label) ?? []).filter(isFound)
  return [
    ...vcd.waves
      .slice(0, 2)
      .map((wave) => ({ wave, section: "clock" as const })),
    ...find(pinned, everywhere).map((wave) => ({
      wave,
      section: "pinned" as const,
    })),
    ...groups.flatMap(({ name, labels, closed = false }, group): WaveRow[] => {
      const waves = find(labels, everywhere)
      if (!waves.length && (words.length || labels.length)) return []
      return [
        { group, name, count: waves.length, closed },
        ...(closed && !words.length
          ? []
          : waves.map((wave) => ({ wave, section: group }))),
      ]
    }),
    ...arrange(
      [...shown.values()].filter(({ label }) => !placed.has(label)),
      order
    )
      .filter(isFound)
      .map((wave) => ({ wave, section: "rest" as const })),
  ]
}

// What the Table page shows: without the clocks, those are its columns.
export const tableRowsOf = (vcd: Vcd, { order, hidden }: TableView) =>
  arrange(
    vcd.waves.filter(
      (_, index) => index !== 1 && !vcd.waves[index + 1]?.isCycle
    ),
    order
  ).filter(({ label }) => !hidden.includes(label))
