import * as React from "react"
import { cn } from "cn"
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeOffIcon,
  GripVerticalIcon,
  ListRestartIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import {
  MAX_COLUMNS,
  arrange,
  changeView,
  mergeOrder,
  useTableView,
} from "@/lib/waves/table-view"
import {
  clockLabels,
  endOfCycle,
  indexAt,
  splitLabel,
  textAt,
  valueColor,
  type Radix,
  type Vcd,
  type Wave,
} from "@/lib/waves/vcd"

const ROW = 28
const HEADER = 44
const TYPE_WIDTH = 104
const CHARACTER = 7.3
const BUTTONS = 76 // of a row, next to its name
const EXTRA = 8 // rows and columns drawn outside of what is visible
const MAX_LISTED = 100 // hidden signals in the menu
const DRAG_TYPE = "application/x-signal-rows"
const presets = [4, 8, 16, 32, 64]

export type SignalRow = { label: string; type?: string; wave?: Wave }

// A row per signal, with the chosen cycle (n) first and the ones before it next to
// it: n, n-1, n-2, ... A value is the last one in its cycle: what the next posedge
// reads. Rows can be hidden and put in another order.
export function CycleTable({
  vcd,
  clock,
  rows,
  pool = rows,
  viewKey,
  radix,
  cursor,
  onSelect,
  empty,
  children,
}: {
  vcd: Vcd
  clock: number // the index of the cycle signal in `waves`
  rows: SignalRow[] // what was found with the filters
  pool?: SignalRow[] // without the filters
  viewKey: string
  radix: Radix
  cursor: number
  onSelect: (time: number) => void
  empty: string
  children?: React.ReactNode // the filters
}) {
  const { order, hidden, cycles } = useTableView(viewKey)
  const { end, picoseconds } = vcd
  const counter = vcd.waves[clock]
  const { times } = counter
  const clocks = clockLabels(vcd)

  const isHidden = new Set(hidden)
  const shown = arrange(rows, order).filter(({ label }) => !isHidden.has(label))
  const everything = [
    ...new Map([...pool, ...rows].map((row) => [row.label, row])).values(),
  ]
  const hiddenHere = everything.filter(({ label }) => isHidden.has(label))

  const [selected, setSelected] = React.useState<string[]>([])
  const [anchor, setAnchor] = React.useState<string>() // of a range
  const [dragged, setDragged] = React.useState<string[]>([])
  const [dropAt, setDropAt] = React.useState<number>()
  const isSelected = new Set(selected)
  // The others were filtered out, they don't change without being seen.
  const chosen = shown.flatMap(({ label }) =>
    isSelected.has(label) ? [label] : []
  )

  const area = React.useRef<HTMLDivElement>(null)
  const [visible, setVisible] = React.useState({
    top: 0,
    left: 0,
    width: 0,
    height: 0,
  })
  React.useEffect(() => {
    const element = area.current!
    const measure = () =>
      setVisible({
        top: element.scrollTop,
        left: element.scrollLeft,
        width: element.clientWidth,
        height: element.clientHeight,
      })
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    element.addEventListener("scroll", measure)
    return () => {
      observer.disconnect()
      element.removeEventListener("scroll", measure)
    }
  }, [])

  // Every cycle has the same width, so nothing moves when n changes.
  const now = Math.max(indexAt(times, cursor), 0)
  const count = Math.min(cycles, now + 1)
  const hasType = rows.some(({ type }) => type)
  let letters = 5
  let digits = 6
  for (const { label, wave } of shown) {
    const width = wave?.width ?? 1
    letters = Math.max(letters, label.length)
    digits = Math.max(
      digits,
      radix === "Binary" ? width : width / (radix === "Hex" ? 4 : 3) + 1
    )
  }
  const nameWidth = Math.min(
    Math.max(letters * CHARACTER + 44 + BUTTONS, 200),
    320,
    Math.max(visible.width * 0.5, 130)
  )
  const cellWidth =
    Math.min(Math.ceil(digits), radix === "Binary" ? 34 : 20) * CHARACTER + 24
  const before = nameWidth + (hasType ? TYPE_WIDTH : 0)

  const firstRow = Math.max(Math.floor(visible.top / ROW) - EXTRA, 0)
  const lastRow = Math.min(
    Math.ceil((visible.top + visible.height) / ROW) + EXTRA,
    shown.length
  )
  const firstColumn = Math.min(
    Math.max(Math.floor((visible.left - before) / cellWidth) - EXTRA, 0),
    count - 1
  )
  const lastColumn = Math.min(
    Math.ceil((visible.left + visible.width) / cellWidth) + EXTRA,
    count
  )
  const columns = Array.from(
    { length: Math.max(lastColumn - firstColumn, 0) },
    (_, index) => now - firstColumn - index
  )
  // A clock is always 0 at the end of its own cycles.
  const textIn = (wave: Wave, cycle: number) =>
    textAt(
      wave,
      clocks.has(wave.label) ? times[cycle] : endOfCycle(counter, cycle, end),
      radix
    )
  const range =
    count > 1 ? `Cycle ${now} back to ${now - count + 1}` : `Cycle ${now}`

  const change = (changes: Parameters<typeof changeView>[1]) =>
    changeView(viewKey, changes)

  function hide(labels: string[]) {
    change({ hidden: [...new Set([...hidden, ...labels])] })
    setSelected(selected.filter((label) => !labels.includes(label)))
  }

  function showOnly(labels: string[]) {
    const kept = new Set(labels)
    hide(everything.flatMap(({ label }) => (kept.has(label) ? [] : [label])))
  }

  // To before the row that is now at this place.
  function move(labels: string[], place: number) {
    const moved = new Set(labels)
    const stays = ({ label }: SignalRow) => !moved.has(label)
    const rest = arrange(everything, order).filter(stays)
    const next = shown.slice(place).find(stays)
    const previous = shown.slice(0, place).findLast(stays)
    if (!next && !previous) return
    const index = next ? rest.indexOf(next) : rest.indexOf(previous!) + 1
    const result = rest.map(({ label }) => label)
    result.splice(index, 0, ...labels)
    change({ order: mergeOrder(order, result) })
  }

  function choose(event: React.MouseEvent | React.KeyboardEvent, row: number) {
    const { label } = shown[row]
    const from = shown.findIndex((item) => item.label === anchor)
    if (event.shiftKey && from >= 0) {
      const part = shown.slice(Math.min(from, row), Math.max(from, row) + 1)
      setSelected(part.map((item) => item.label))
      return
    }
    setAnchor(label)
    if (event.ctrlKey || event.metaKey) {
      setSelected(
        isSelected.has(label)
          ? selected.filter((item) => item !== label)
          : [...selected, label]
      )
    } else {
      const isOnly = chosen.length === 1 && chosen[0] === label
      setSelected(isOnly && event.type === "click" ? [] : [label])
    }
  }

  // Arrows choose another row, with Alt they move the chosen ones.
  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.target !== event.currentTarget) return
    const direction = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (event.key === "Escape") setSelected([])
    else if (event.key === "a" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      setSelected(shown.map(({ label }) => label))
    } else if (direction && shown.length) {
      event.preventDefault()
      const places = shown.flatMap(({ label }, index) =>
        isSelected.has(label) ? [index] : []
      )
      const edge = direction === 1 ? places.at(-1) : places.at(0)
      const row =
        edge === undefined
          ? 0
          : Math.min(Math.max(edge + direction, 0), shown.length - 1)
      if (event.altKey) {
        if (edge === undefined || row === edge) return
        move(chosen, direction === 1 ? row + 1 : row)
      } else {
        const { label } = shown[row]
        setSelected(
          event.shiftKey ? [...new Set([...selected, label])] : [label]
        )
        if (!event.shiftKey) setAnchor(label)
      }
      const element = event.currentTarget
      const room = element.clientHeight - HEADER - ROW
      const top = row * ROW
      if (top < element.scrollTop) element.scrollTop = top
      else if (top > element.scrollTop + room) element.scrollTop = top - room
    }
  }

  // Goes to the cycle in which the signal changes before or after this one.
  function jump(wave: Wave, direction: -1 | 1) {
    const isThere = (time: number) =>
      direction === 1
        ? indexAt(times, time) > now
        : indexAt(times, time) < now && indexAt(times, time) >= 0
    const time =
      direction === 1 ? wave.times.find(isThere) : wave.times.findLast(isThere)
    if (time !== undefined) onSelect(times[indexAt(times, time)])
  }

  const placeOf = (event: React.DragEvent) => {
    const y = event.clientY - area.current!.getBoundingClientRect().top
    const place = Math.round((y - HEADER + area.current!.scrollTop) / ROW)
    return Math.min(Math.max(place, 0), shown.length)
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5">
        {children}
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="xs"
            title="Hide the selected signals"
            disabled={!chosen.length}
            onClick={() => hide(chosen)}
          >
            <EyeOffIcon />
            Hide
          </Button>
          <Button
            variant="ghost"
            size="xs"
            title="Hide everything except the selected signals"
            disabled={!chosen.length}
            onClick={() => showOnly(chosen)}
          >
            <EyeIcon />
            Only selected
          </Button>
          {hiddenHere.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="secondary" size="xs" />}
              >
                Show hidden ({hiddenHere.length})
                <ChevronDownIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="max-h-80 w-fit max-w-80"
                align="end"
              >
                <DropdownMenuItem
                  onClick={() => {
                    const here = new Set(hiddenHere.map(({ label }) => label))
                    change({ hidden: hidden.filter((item) => !here.has(item)) })
                  }}
                >
                  <EyeIcon />
                  Show all
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {hiddenHere.slice(0, MAX_LISTED).map(({ label }) => (
                  <DropdownMenuItem
                    key={label}
                    title={label}
                    closeOnClick={false}
                    onClick={() =>
                      change({
                        hidden: hidden.filter((item) => item !== label),
                      })
                    }
                  >
                    <span className="truncate font-mono text-xs">{label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {order.length > 0 && (
            <Button
              variant="ghost"
              size="icon-xs"
              title="Back to the order of the code"
              aria-label="Back to the order of the code"
              onClick={() => change({ order: [] })}
            >
              <ListRestartIcon />
            </Button>
          )}
          <ColumnCount
            value={cycles}
            onChange={(next) => change({ cycles: next })}
          />
        </div>
      </div>
      <div
        ref={area}
        tabIndex={0}
        role="group"
        aria-label={`Signals. ${range}`}
        className="relative min-h-0 flex-1 overflow-auto outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onKeyDown={handleKeyDown}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = "move"
          setDropAt(placeOf(event))
        }}
        onDragLeave={(event) => {
          const to = event.relatedTarget as Node | null
          if (!event.currentTarget.contains(to)) setDropAt(undefined)
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
          event.preventDefault()
          move(dragged, placeOf(event))
          setDropAt(undefined)
        }}
        onDragEnd={() => setDropAt(undefined)}
      >
        <table
          aria-rowcount={shown.length + 1}
          className="table-fixed border-separate border-spacing-0 text-right font-mono text-xs"
          style={{ width: `max(100%, ${before + count * cellWidth}px)` }}
        >
          <colgroup>
            <col style={{ width: nameWidth }} />
            {hasType && <col style={{ width: TYPE_WIDTH }} />}
            <col style={{ width: firstColumn * cellWidth }} />
            {columns.map((cycle) => (
              <col key={cycle} style={{ width: cellWidth }} />
            ))}
            {/* What is left, also the columns that aren't drawn. */}
            <col />
          </colgroup>
          <thead className="text-muted-foreground">
            <tr style={{ height: HEADER }}>
              <th
                scope="col"
                className="sticky top-0 left-0 z-20 border-r border-b bg-background px-3 text-left font-sans font-normal"
              >
                Signal
              </th>
              {hasType && (
                <th
                  scope="col"
                  className="sticky top-0 z-10 border-b bg-background px-3 text-left font-sans font-normal"
                >
                  Type
                </th>
              )}
              <td className="sticky top-0 z-10 border-b bg-background p-0" />
              {columns.map((cycle) => (
                <th
                  key={cycle}
                  scope="col"
                  aria-current={cycle === now || undefined}
                  className={cn(
                    "sticky top-0 z-10 border-b p-0 font-normal",
                    cycle === now ? "bg-muted" : "bg-background"
                  )}
                >
                  <button
                    type="button"
                    tabIndex={-1}
                    title={`Cycle ${cycle}, at ${+((times[cycle] * picoseconds) / 1000).toFixed(3)} ns`}
                    className="size-full px-3 text-right hover:bg-muted"
                    onClick={() => {
                      onSelect(times[cycle])
                      area.current!.scrollLeft = 0
                    }}
                  >
                    <div className="text-foreground">{cycle}</div>
                    <div>{cycle === now ? "n" : `n-${now - cycle}`}</div>
                  </button>
                </th>
              ))}
              <td className="sticky top-0 z-10 border-b bg-background" />
            </tr>
          </thead>
          <tbody>
            <tr aria-hidden style={{ height: firstRow * ROW }} />
            {shown.slice(firstRow, lastRow).map((row, index) => {
              const { label, type, wave } = row
              const { block, name } = splitLabel(label)
              const isChosen = isSelected.has(label)
              return (
                <tr
                  key={label}
                  aria-rowindex={firstRow + index + 2}
                  aria-selected={isChosen}
                  draggable
                  className={cn(
                    "group cursor-default hover:bg-muted/50",
                    isChosen && "bg-muted"
                  )}
                  style={{ height: ROW }}
                  onClick={(event) => choose(event, firstRow + index)}
                  onDragStart={(event) => {
                    const labels = isChosen ? chosen : [label]
                    setDragged(labels)
                    if (!isChosen) setSelected(labels)
                    event.dataTransfer.setData(DRAG_TYPE, labels.join("\n"))
                    event.dataTransfer.effectAllowed = "move"
                    const cell = event.currentTarget.cells[0]
                    event.dataTransfer.setDragImage(cell, 12, ROW / 2)
                  }}
                >
                  <td
                    title={label}
                    className={cn(
                      "sticky left-0 z-[1] border-r border-b py-0 pr-2 pl-1 text-left group-hover:bg-muted",
                      isChosen
                        ? "bg-muted shadow-[inset_2px_0] shadow-sky-500"
                        : "bg-background"
                    )}
                  >
                    <div className="flex items-center gap-1">
                      <GripVerticalIcon className="size-3.5 shrink-0 cursor-grab text-muted-foreground opacity-40 group-hover:opacity-100" />
                      <span className="min-w-0 flex-1 truncate select-none">
                        <span className="text-muted-foreground">{block}</span>
                        {name}
                      </span>
                      <span
                        className="hidden shrink-0 font-sans group-hover:flex group-has-focus-visible:flex"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {wave && wave.times.length > 1 && (
                          <>
                            <RowButton
                              title="Where it changed before this"
                              label={`Previous change of ${label}`}
                              onClick={() => jump(wave, -1)}
                            >
                              <ChevronLeftIcon />
                            </RowButton>
                            <RowButton
                              title="Where it changes next"
                              label={`Next change of ${label}`}
                              onClick={() => jump(wave, 1)}
                            >
                              <ChevronRightIcon />
                            </RowButton>
                          </>
                        )}
                        <RowButton
                          title="Hide"
                          label={`Hide ${label}`}
                          onClick={() => hide([label])}
                        >
                          <EyeOffIcon />
                        </RowButton>
                      </span>
                    </div>
                  </td>
                  {hasType && (
                    <td className="truncate border-b px-3 text-left font-sans text-muted-foreground">
                      {type}
                    </td>
                  )}
                  <td className="border-b p-0" />
                  {wave ? (
                    columns.map((cycle) => {
                      const text = textIn(wave, cycle)
                      const isSame =
                        cycle > 0 && textIn(wave, cycle - 1) === text
                      return (
                        <td
                          key={cycle}
                          title={text}
                          className={cn(
                            "truncate border-b px-3",
                            cycle === now && "bg-muted/60",
                            // What changed stands out.
                            isSame
                              ? "text-muted-foreground"
                              : "bg-sky-500/10 font-medium",
                            valueColor(text)
                          )}
                        >
                          {text}
                        </td>
                      )
                    })
                  ) : (
                    <td
                      colSpan={columns.length}
                      className="truncate border-b px-3 font-sans text-muted-foreground"
                    >
                      not recorded
                    </td>
                  )}
                  <td className="border-b" />
                </tr>
              )
            })}
            <tr
              aria-hidden
              style={{ height: Math.max(shown.length - lastRow, 0) * ROW }}
            />
          </tbody>
        </table>
        {dropAt !== undefined && (
          <div
            className="pointer-events-none absolute left-0 z-30 h-0.5 bg-sky-500"
            style={{
              top: HEADER + dropAt * ROW - 1,
              width: `max(100%, ${before + count * cellWidth}px)`,
            }}
          />
        )}
        {shown.length === 0 && (
          <p className="sticky left-0 p-4 text-center font-sans text-sm text-muted-foreground">
            {rows.length ? "Every signal here is hidden." : empty}
          </p>
        )}
      </div>
    </div>
  )
}

function RowButton({
  label,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      className="text-muted-foreground"
      {...props}
    />
  )
}

// How many cycles are next to each other: one of the usual numbers, or another.
function ColumnCount({
  value,
  onChange,
}: {
  value: number
  onChange: (value: number) => void
}) {
  const [draft, setDraft] = React.useState<string>() // while typing
  function apply() {
    const next = Math.round(Number(draft))
    if (draft?.trim() && next >= 1) onChange(Math.min(next, MAX_COLUMNS))
    setDraft(undefined)
  }
  return (
    <div className="flex items-center gap-1 pl-2 text-xs text-muted-foreground">
      View
      <Input
        value={draft ?? value}
        inputMode="numeric"
        autoComplete="off"
        aria-label="Cycles in view"
        title={`How many cycles are shown, 1 to ${MAX_COLUMNS}`}
        className="h-6 w-12 px-2 text-xs text-foreground md:text-xs"
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.target.select()}
        onBlur={apply}
        onKeyDown={(event) => event.key === "Enter" && apply()}
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" size="xs" aria-label="Choose how many" />
          }
        >
          cycles
          <ChevronDownIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-fit" align="end">
          {presets.map((preset) => (
            <DropdownMenuItem key={preset} onClick={() => onChange(preset)}>
              {preset} cycles
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
