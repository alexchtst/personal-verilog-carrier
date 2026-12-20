import * as React from "react"
import {
  ChevronRightIcon,
  EllipsisVerticalIcon,
  FolderMinusIcon,
  FolderPlusIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  RouteIcon,
  Trash2Icon,
} from "lucide-react"
import { cn } from "cn"

import { NameForm } from "@/components/common/name-form"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  changeView,
  moveWaves,
  useTableView,
  type Section,
} from "@/lib/waves/table-view"
import { splitLabel, type Wave } from "@/lib/waves/vcd"

export const ROW = 28
const DRAG_TYPE = "application/x-waves"

export type WaveRow =
  | { wave: Wave; section: Section | "clock" }
  | { group: number; name: string; count: number; closed: boolean }

// The names of the waves. They can be dragged to another place, pinned above the
// others and put in groups.
export function WaveNames({
  rows,
  viewKey,
  selected,
  onSelect,
  onTrace,
}: {
  rows: WaveRow[]
  viewKey: string
  selected: string[] // the last one is the main one
  onSelect: (labels: string[]) => void
  onTrace?: (label: string) => void
}) {
  const view = useTableView(viewKey)
  const [over, setOver] = React.useState<number>()
  const [naming, setNaming] = React.useState<{
    labels?: string[] // for a new group
    group?: number // to rename
  }>()
  const waves = rows.flatMap((row) => ("wave" in row ? [row] : []))
  const rest = waves
    .filter(({ section }) => section === "rest")
    .map(({ wave }) => wave.label)
  const movable = waves
    .filter(({ section }) => section !== "clock")
    .map(({ wave }) => wave.label)

  const move = (labels: string[], to: Section, before?: string) =>
    changeView(viewKey, moveWaves(view, labels, to, rest, before))
  // What is done to one of the selected waves is done to all of them.
  const withOthers = (label: string) =>
    selected.includes(label)
      ? movable.filter((item) => selected.includes(item))
      : [label]

  function handleClick(event: React.MouseEvent, label: string) {
    const main = selected.at(-1)
    if (event.ctrlKey || event.metaKey) {
      return onSelect(
        selected.includes(label)
          ? selected.filter((item) => item !== label)
          : [...selected, label]
      )
    }
    if (event.shiftKey && main && movable.includes(main)) {
      const [from, to] = [movable.indexOf(main), movable.indexOf(label)]
      if (to >= 0) {
        const range = movable.slice(Math.min(from, to), Math.max(from, to) + 1)
        return onSelect([...range.filter((item) => item !== label), label])
      }
    }
    onSelect([label])
  }

  function handleDrop(event: React.DragEvent, row: WaveRow) {
    setOver(undefined)
    const data = event.dataTransfer.getData(DRAG_TYPE)
    if (!data) return
    event.preventDefault()
    const labels = JSON.parse(data) as string[]
    if ("group" in row) return move(labels, row.group)
    if (row.section === "clock" || labels.includes(row.wave.label)) return
    move(labels, row.section, row.wave.label)
  }

  function saveName(name: string) {
    if (naming?.group !== undefined) {
      const { group } = naming
      changeView(viewKey, {
        groups: view.groups.with(group, { ...view.groups[group], name }),
      })
    } else if (naming?.labels) {
      const { labels } = naming
      const taken = moveWaves(view, labels, "rest", rest)
      changeView(viewKey, {
        pinned: taken.pinned,
        groups: [...taken.groups!, { name, labels }],
      })
    }
    setNaming(undefined)
  }

  return (
    <div className="min-w-0 font-mono text-xs">
      {rows.map((row, index) => {
        const dragging = {
          onDragOver: (event: React.DragEvent) => {
            if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
            event.preventDefault()
            if (over !== index) setOver(index)
          },
          onDragLeave: () => setOver(undefined),
          onDrop: (event: React.DragEvent) => handleDrop(event, row),
        }
        const mark = over === index && "shadow-[inset_0_2px_0_0_#0ea5e9]"
        if ("group" in row) {
          const change = (closed: boolean) =>
            changeView(viewKey, {
              groups: view.groups.with(row.group, {
                ...view.groups[row.group],
                closed,
              }),
            })
          return (
            <div
              key={`group ${row.group}`}
              className={cn(
                "group/name relative flex items-center border-b bg-muted/40 font-sans",
                mark
              )}
              style={{ height: ROW }}
              {...dragging}
            >
              <button
                type="button"
                aria-expanded={!row.closed}
                className="flex h-full min-w-0 flex-1 items-center gap-1 pr-7 pl-2 text-left font-medium outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                onClick={() => change(!row.closed)}
              >
                <ChevronRightIcon
                  className={cn(
                    "size-3.5 shrink-0",
                    !row.closed && "rotate-90"
                  )}
                />
                <span className="truncate">{row.name}</span>
                <span className="font-normal text-muted-foreground">
                  {row.count}
                </span>
              </button>
              <RowMenu label={row.name}>
                <DropdownMenuItem
                  onClick={() => setNaming({ group: row.group })}
                >
                  <PencilIcon />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    changeView(viewKey, {
                      groups: view.groups.toSpliced(row.group, 1),
                    })
                  }
                >
                  <Trash2Icon />
                  Remove Group, Keep Signals
                </DropdownMenuItem>
              </RowMenu>
            </div>
          )
        }
        const { wave, section } = row
        const { label } = wave
        const isClock = section === "clock"
        const { block, name } = splitLabel(label)
        return (
          <div
            key={label}
            title={label}
            draggable={!isClock}
            className={cn(
              "group/name relative border-b hover:bg-muted/50",
              selected.includes(label) && "bg-muted hover:bg-muted",
              mark
            )}
            style={{ height: ROW }}
            onDragStart={(event) => {
              const labels = withOthers(label)
              event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(labels))
              event.dataTransfer.effectAllowed = "move"
            }}
            {...dragging}
          >
            <button
              type="button"
              aria-pressed={selected.includes(label)}
              // The end of a long name says the most.
              className={cn(
                "block size-full truncate pr-7 pl-3 text-left outline-hidden [direction:rtl] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                typeof section === "number" && "pl-6"
              )}
              onClick={(event) => handleClick(event, label)}
              onDoubleClick={() => onTrace?.(label)}
            >
              <bdi>
                <span className="text-muted-foreground">{block}</span>
                {name}
              </bdi>
              {section === "pinned" && (
                <PinIcon className="mr-1 inline size-3 text-muted-foreground" />
              )}
            </button>
            {!isClock && (
              <RowMenu label={label}>
                {onTrace && (
                  <>
                    <DropdownMenuItem onClick={() => onTrace(label)}>
                      <RouteIcon />
                      Where It Comes From
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem
                  onClick={() =>
                    move(
                      withOthers(label),
                      section === "pinned" ? "rest" : "pinned"
                    )
                  }
                >
                  {section === "pinned" ? <PinOffIcon /> : <PinIcon />}
                  {section === "pinned" ? "Unpin" : "Pin to Top"}
                </DropdownMenuItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <FolderPlusIcon />
                    Move to Group
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    {view.groups.map((group, to) => (
                      <DropdownMenuItem
                        key={to}
                        disabled={to === section}
                        onClick={() => move(withOthers(label), to)}
                      >
                        {group.name}
                      </DropdownMenuItem>
                    ))}
                    {view.groups.length > 0 && <DropdownMenuSeparator />}
                    <DropdownMenuItem
                      onClick={() => setNaming({ labels: withOthers(label) })}
                    >
                      New Group…
                    </DropdownMenuItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                {typeof section === "number" && (
                  <DropdownMenuItem
                    onClick={() => move(withOthers(label), "rest")}
                  >
                    <FolderMinusIcon />
                    Out of the Group
                  </DropdownMenuItem>
                )}
              </RowMenu>
            )}
          </div>
        )
      })}
      <Dialog
        open={!!naming}
        onOpenChange={(isOpen) => !isOpen && setNaming(undefined)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {naming?.group === undefined ? "New Group" : "Rename Group"}
            </DialogTitle>
          </DialogHeader>
          <NameForm
            placeholder="e.g. handshake"
            initialName={
              naming?.group === undefined ? "" : view.groups[naming.group]?.name
            }
            submitLabel={naming?.group === undefined ? "Add" : "Rename"}
            onSubmit={saveName}
            onCancel={() => setNaming(undefined)}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}

function RowMenu({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Options for ${label}`}
        className="absolute inset-y-0 right-1 my-auto flex size-5 items-center justify-center rounded-sm text-muted-foreground outline-hidden hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:opacity-100 pointer-fine:opacity-0 pointer-fine:group-focus-within/name:opacity-100 pointer-fine:group-hover/name:opacity-100"
      >
        <EllipsisVerticalIcon className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-fit font-sans" align="start">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
