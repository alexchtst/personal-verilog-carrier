import * as React from "react"
import { cn } from "cn"
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react"

import { DayInput } from "@/components/scheduling/plan-panel"
import { StepDot } from "@/components/scheduling/plan-status"
import { Button } from "@/components/ui/button"
import { usePlanPage } from "@/hooks/use-plan-page"
import {
  addMonths,
  barsOf,
  monthOf,
  monthText,
  weeksOf,
  type Bar,
} from "@/lib/scheduling/calendar"
import {
  addDays,
  dayText,
  daysBetween,
  isLate,
  progressOf,
  scheduleText,
  shownStep,
  summaryOf,
  timingText,
  today,
  type Plan,
  type Status,
  type Step,
} from "@/lib/scheduling/plan"
import { changeStep, usePlan } from "@/lib/scheduling/plan-store"
import { STEP_DRAG_TYPE } from "@/lib/scheduling/plan-view"

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
// How long a step is held at the arrow before the next month shows.
const TURN_DELAY = 600

const colors: Record<Status, string> = {
  planned: "bg-secondary text-secondary-foreground border-border",
  progress: "bg-sky-500/20 border-sky-500/60",
  review: "bg-amber-500/20 border-amber-500/60",
  done: "bg-green-600/20 border-green-600/60",
}

// Without days: not in the calendar.
type Placed = { id: string; start?: string; due?: string }
// What of a bar is held: all of it, or one of its ends.
type Grip = "move" | "start" | "due"

const elementsAt = (x: number, y: number) =>
  document.elementsFromPoint(x, y) as HTMLElement[]
const dayAt = (elements: HTMLElement[]) =>
  elements.find(({ dataset }) => dataset.day)?.dataset.day

// The Scheduling section: a month with the process steps in it. Steps come from the
// sidebar, and are moved and made longer by dragging.
export function PlanCalendar({
  plan,
  saveError,
}: {
  plan: Plan
  saveError?: string
}) {
  const { open, openStep } = usePlanPage()
  const { dragged } = usePlan()
  const step = shownStep(plan, open)
  const [month, setMonth] = React.useState(() =>
    monthOf((open && step?.start) || today())
  )
  const weeks = weeksOf(month)

  // A step that is opened from somewhere else is brought into view.
  const [seen, setSeen] = React.useState(open)
  if (seen !== open) {
    setSeen(open)
    const start = open && step?.start
    if (start && step.due) {
      const isVisible = start <= weeks.at(-1)![6] && step.due >= weeks[0][0]
      if (!isVisible) setMonth(monthOf(start))
    }
  }

  // Where the step would be when it's let go now.
  const [preview, setPreview] = React.useState<Placed>()
  const stopDrag = React.useRef<() => void>(undefined)
  const turning = React.useRef<{ to: string; timer: number }>(undefined)
  React.useEffect(
    () => () => {
      stopDrag.current?.()
      clearInterval(turning.current?.timer)
    },
    []
  )

  // Turns the page while a step is held at one of the arrows.
  function turnAt(elements: HTMLElement[]) {
    const to = elements.find(({ dataset }) => dataset.turn)?.dataset.turn
    if (to === turning.current?.to) return
    clearInterval(turning.current?.timer)
    turning.current = to
      ? {
          to,
          timer: window.setInterval(
            () => setMonth((shown) => addMonths(shown, Number(to))),
            TURN_DELAY
          ),
        }
      : undefined
  }

  function place({ id, start, due }: Placed) {
    changeStep(id, { start, due })
  }

  function startDrag(
    event: React.PointerEvent,
    { id, start = "", due = "" }: Step,
    grip: Grip
  ) {
    if (event.button !== 0) return
    event.stopPropagation()
    const { clientX, clientY } = event
    const held = dayAt(elementsAt(clientX, clientY)) ?? start
    const length = daysBetween(start, due)
    let next: Placed | undefined

    function handleMove({ clientX: x, clientY: y }: PointerEvent) {
      // A click that moved a little is still a click.
      if (!next && Math.hypot(x - clientX, y - clientY) < 5) return
      next ??= { id, start, due }
      const elements = elementsAt(x, y)
      turnAt(elements)
      const day = dayAt(elements)
      if (
        grip === "move" &&
        elements.some(({ dataset }) => dataset.unschedule)
      ) {
        next = { id }
      } else if (day && grip === "move") {
        const first = addDays(start, daysBetween(held, day))
        next = { id, start: first, due: addDays(first, length) }
      } else if (day && grip === "start") {
        next = { id, start: day < due ? day : due, due }
      } else if (day) {
        next = { id, start, due: day > start ? day : start }
      }
      setPreview(next)
    }
    function stop() {
      window.removeEventListener("pointermove", handleMove)
      window.removeEventListener("pointerup", handleUp)
      window.removeEventListener("pointercancel", stop)
      window.removeEventListener("keydown", handleKey)
      turnAt([])
      setPreview(undefined)
      stopDrag.current = undefined
    }
    function handleUp() {
      stop()
      if (next) place(next)
      openStep(id)
    }
    function handleKey(key: KeyboardEvent) {
      if (key.key === "Escape") stop()
    }
    stopDrag.current?.()
    stopDrag.current = stop
    window.addEventListener("pointermove", handleMove)
    window.addEventListener("pointerup", handleUp)
    window.addEventListener("pointercancel", stop)
    window.addEventListener("keydown", handleKey)
  }

  function handleKeyDown(event: React.KeyboardEvent, held: Step) {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[
      event.key
    ]
    if (!by || !held.start || !held.due) return
    event.preventDefault()
    const due = addDays(held.due, by)
    if (!event.shiftKey) {
      place({ id: held.id, start: addDays(held.start, by), due })
    } else if (due >= held.start) {
      place({ id: held.id, start: held.start, due })
    }
  }

  // From the sidebar. The browser doesn't say yet what is dragged, the store does.
  function handleDragOver(event: React.DragEvent) {
    if (!event.dataTransfer.types.includes(STEP_DRAG_TYPE)) return
    const elements = elementsAt(event.clientX, event.clientY)
    turnAt(elements)
    const held = plan.steps.find(({ id }) => id === dragged)
    const day = dayAt(elements)
    if (!held || !day) return
    event.preventDefault()
    event.dataTransfer.dropEffect = "move"
    if (preview?.id === held.id && preview.start === day) return
    const { id, start, due } = held
    const length = start && due ? daysBetween(start, due) : 0
    setPreview({ id, start: day, due: addDays(day, length) })
  }

  function stopDragOver() {
    turnAt([])
    setPreview(undefined)
  }

  const steps = plan.steps.map((item) =>
    item.id === preview?.id
      ? { ...item, start: preview.start, due: preview.due }
      : item
  )
  const { total, scheduled, late } = summaryOf(plan)
  const isLeaving = !!preview && !preview.start
  const now = today()

  return (
    <section
      aria-label="Calendar"
      className={cn(
        "flex h-[calc(100svh-5rem)] min-h-120 min-w-0 flex-col gap-4 rounded-xl border p-4 select-none sm:p-6",
        preview && "cursor-grabbing"
      )}
      onDragOver={handleDragOver}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          stopDragOver()
        }
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes(STEP_DRAG_TYPE)) return
        event.preventDefault()
        stopDragOver()
        if (!preview) return
        place(preview)
        openStep(preview.id)
      }}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-lg font-medium" aria-live="polite">
          {monthText(month)}
        </h1>
        <span className="text-sm text-muted-foreground">
          {scheduled} of {total} scheduled
          {late > 0 && <span className="text-destructive">, {late} late</span>}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            title="Previous month"
            data-turn="-1"
            onClick={() => setMonth(addMonths(month, -1))}
          >
            <ChevronLeftIcon />
            <span className="sr-only">Previous month</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setMonth(monthOf(now))}
          >
            Today
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Next month"
            data-turn="1"
            onClick={() => setMonth(addMonths(month, 1))}
          >
            <ChevronRightIcon />
            <span className="sr-only">Next month</span>
          </Button>
        </div>
      </div>

      {step && <StepDays step={step} />}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-lg border">
        <div className="sticky top-0 z-10 grid shrink-0 grid-cols-7 border-b bg-muted text-xs font-medium">
          {weekdays.map((name) => (
            <div key={name} className="px-2 py-1.5">
              {name}
            </div>
          ))}
        </div>
        {weeks.map((week) => {
          const bars = barsOf(week, steps)
          const lanes = Math.max(0, ...bars.map(({ lane }) => lane + 1))
          return (
            <div
              key={week[0]}
              className="relative grid flex-1 grid-cols-7 border-b last:border-b-0"
              style={{ minHeight: `${2.5 + Math.max(lanes, 1) * 1.75}rem` }}
            >
              {week.map((day, index) => (
                <div
                  key={day}
                  data-day={day}
                  aria-label={dayText(day)}
                  aria-current={day === now ? "date" : undefined}
                  className={cn(
                    "min-w-0 border-r p-1 text-xs last:border-r-0",
                    index > 4 && "bg-muted/40",
                    monthOf(day) !== month && "text-muted-foreground/60"
                  )}
                >
                  <span
                    className={cn(
                      "flex h-6 w-fit min-w-6 items-center justify-center rounded-full px-1",
                      day === now && "bg-primary text-primary-foreground"
                    )}
                  >
                    {Number(day.slice(8))}
                  </span>
                </div>
              ))}
              <div className="pointer-events-none absolute inset-x-0 top-8 grid auto-rows-[1.75rem] grid-cols-7">
                {bars.map((bar) => (
                  <StepBar
                    key={bar.step.id}
                    bar={bar}
                    progress={progressOf(plan, bar.step)}
                    isShown={bar.step.id === step?.id}
                    isHeld={bar.step.id === preview?.id}
                    onGrip={(event, grip) => startDrag(event, bar.step, grip)}
                    onKeyDown={(event) => handleKeyDown(event, bar.step)}
                    onOpen={() => openStep(bar.step.id)}
                  />
                ))}
              </div>
            </div>
          )
        })}
      </div>

      <p
        role={saveError ? "alert" : undefined}
        className={cn(
          "text-xs wrap-anywhere text-muted-foreground",
          saveError && "text-destructive"
        )}
      >
        {saveError
          ? `Not saved: ${saveError}`
          : isLeaving
            ? "Let go to take it out of the calendar."
            : preview?.start
              ? scheduleText(preview)
              : "Drag a step from the sidebar to a day. Drag it to move it, its ends to change how long it takes, or back to the sidebar to take it out."}
      </p>
    </section>
  )
}

// The days of the open step, for when dragging isn't handy.
function StepDays({ step }: { step: Step }) {
  const { id, name, start, due } = step
  const timing = timingText(step)
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <StepDot step={step} />
      <span title={name} className="max-w-60 truncate font-medium">
        {name}
      </span>
      <DayInput
        aria-label="Start"
        className="h-8 w-36"
        value={start}
        onChange={(day) =>
          changeStep(id, {
            start: day,
            due: day && due && due > day ? due : day,
          })
        }
      />
      <span className="text-muted-foreground">to</span>
      <DayInput
        aria-label="Due"
        className="h-8 w-36"
        value={due}
        onChange={(day) =>
          changeStep(id, {
            start: day && start && start < day ? start : day,
            due: day,
          })
        }
      />
      {start && (
        <Button
          variant="ghost"
          size="icon-sm"
          title="Take it out of the calendar"
          className="text-muted-foreground"
          onClick={() => changeStep(id, { start: undefined, due: undefined })}
        >
          <XIcon />
          <span className="sr-only">Take it out of the calendar</span>
        </Button>
      )}
      <span
        className={cn(
          "text-muted-foreground",
          timing?.endsWith("late") && "text-destructive"
        )}
      >
        {timing ?? "Not scheduled"}
      </span>
    </div>
  )
}

function StepBar({
  bar: { step, from, to, lane, isStart, isEnd },
  progress,
  isShown,
  isHeld,
  onGrip,
  onKeyDown,
  onOpen,
}: {
  bar: Bar
  progress: { done: number; total: number }
  isShown: boolean
  isHeld: boolean
  onGrip: (event: React.PointerEvent, grip: Grip) => void
  onKeyDown: (event: React.KeyboardEvent) => void
  onOpen: () => void
}) {
  const { name, status } = step
  const late = isLate(step)
  const timing = timingText(step)
  return (
    <button
      type="button"
      title={[name, scheduleText(step), timing].filter(Boolean).join("\n")}
      aria-label={`${name}, ${scheduleText(step)}`}
      className={cn(
        "group pointer-events-auto relative mx-1 flex h-6 min-w-0 cursor-grab touch-none items-center gap-1 rounded-md border px-2 text-left text-xs font-medium ring-ring outline-hidden focus-visible:ring-2",
        colors[status],
        late && "border-destructive",
        !isStart && "ml-0 rounded-l-none border-l-0",
        !isEnd && "mr-0 rounded-r-none border-r-0",
        isShown && "ring-1 ring-foreground/60",
        isHeld && "cursor-grabbing opacity-80 shadow-md"
      )}
      style={{ gridColumn: `${from + 1} / ${to + 2}`, gridRow: lane + 1 }}
      onPointerDown={(event) => onGrip(event, "move")}
      onKeyDown={onKeyDown}
      onClick={onOpen}
    >
      <span className="truncate">{name}</span>
      {progress.total > 0 && (
        <span className="ml-auto shrink-0 font-normal opacity-70 max-sm:hidden">
          {progress.done}/{progress.total}
        </span>
      )}
      {isStart && (
        <End side="left" onGrip={(event) => onGrip(event, "start")} />
      )}
      {isEnd && <End side="right" onGrip={(event) => onGrip(event, "due")} />}
    </button>
  )
}

function End({
  side,
  onGrip,
}: {
  side: "left" | "right"
  onGrip: (event: React.PointerEvent) => void
}) {
  return (
    <span
      data-end={side}
      className={cn(
        "absolute inset-y-0 flex w-2 cursor-ew-resize items-center justify-center",
        side === "left" ? "left-0" : "right-0"
      )}
      onPointerDown={onGrip}
    >
      <span className="h-3 w-0.5 rounded-full bg-current opacity-0 group-hover:opacity-50" />
    </span>
  )
}
