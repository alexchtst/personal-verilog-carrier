import * as React from "react"
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CircleXIcon,
  TerminalIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { setResultView, useFlow } from "@/lib/flow/flow-store"

const MIN_HEIGHT = 80
const ROOM_ABOVE = 200 // always left for the table or the waves

type Kind = "error" | "warning" | "text"

// Neighboring lines of the same kind together: "rtl/a.v:3: error: ...".
function readLog(log: string) {
  const blocks: { kind: Kind; lines: string[] }[] = []
  let errors = 0
  let warnings = 0
  for (const line of log.split("\n")) {
    const last = blocks.at(-1)
    const hasPlace = /^\S+?:\d+: /.test(line)
    let kind: Kind = "text"
    // The compiler continues a message with "rtl/a.v:3:      : ...".
    if (last && /^\S+?:\d+:\s+:/.test(line)) kind = last.kind
    else if (hasPlace && line.includes("warning:")) {
      kind = "warning"
      warnings++
    } else if (hasPlace && /error/i.test(line)) {
      kind = "error"
      errors++
    }
    if (last?.kind === kind) last.lines.push(line)
    else blocks.push({ kind, lines: [line] })
  }
  return { blocks, errors, warnings }
}

// The log below the result, like the terminal in VS Code: it folds to its title
// and its top edge can be dragged. Without a result it takes the whole page.
export function LogPanel({
  log,
  isAlone,
  startOpen,
}: {
  log: string
  isAlone: boolean
  startOpen: boolean
}) {
  const { logOpen, logHeight } = useFlow()
  const [chosen, setChosen] = React.useState<boolean>()
  const ref = React.useRef<HTMLElement>(null)
  const id = React.useId()
  const text = log.trim()
  const { blocks, errors, warnings } = React.useMemo(
    () => readLog(text),
    [text]
  )
  const isOpen = isAlone || (chosen ?? (startOpen || logOpen))

  function toggle() {
    setChosen(!isOpen)
    setResultView({ logOpen: !isOpen })
  }
  const latestToggle = React.useEffectEvent(toggle)
  React.useEffect(() => {
    if (isAlone) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.code !== "Backquote" || !event.ctrlKey) return
      event.preventDefault()
      latestToggle()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [isAlone])

  function resize(height: number) {
    const room = ref.current!.parentElement!.clientHeight - ROOM_ABOVE
    const most = Math.max(room, MIN_HEIGHT)
    setResultView({
      logHeight: Math.round(Math.min(Math.max(height, MIN_HEIGHT), most)),
    })
  }

  return (
    <section
      ref={ref}
      aria-label="Log"
      className={cn(
        "relative flex flex-col",
        isAlone ? "min-h-0 flex-1" : "max-h-[70%] shrink-0 border-t"
      )}
      style={isOpen && !isAlone ? { height: logHeight } : undefined}
    >
      {isOpen && !isAlone && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Height of the log"
          aria-valuemin={MIN_HEIGHT}
          aria-valuenow={logHeight}
          tabIndex={0}
          className="absolute inset-x-0 -top-1 z-20 h-2 cursor-row-resize touch-none outline-hidden after:absolute after:inset-x-0 after:top-0.5 after:h-0.5 hover:after:bg-sky-500 focus-visible:after:bg-sky-500 active:after:bg-sky-500"
          onPointerDown={(event) => {
            const element = event.currentTarget
            const start = event.clientY
            element.setPointerCapture(event.pointerId)
            element.onpointermove = (move) =>
              resize(logHeight + start - move.clientY)
            element.onpointerup = element.onpointercancel = () => {
              element.onpointermove = null
            }
          }}
          onKeyDown={(event) => {
            const step = { ArrowUp: 20, ArrowDown: -20 }[event.key]
            if (!step) return
            event.preventDefault()
            resize(logHeight + step)
          }}
        />
      )}
      <div className="flex h-8 shrink-0 items-center gap-3 bg-muted/30 pr-2 pl-3 text-xs">
        <button
          type="button"
          disabled={isAlone}
          aria-expanded={isOpen}
          aria-controls={id}
          title={isAlone ? undefined : "Show or hide the log (Ctrl + `)"}
          className="flex h-full min-w-0 flex-1 items-center gap-3 outline-hidden focus-visible:underline"
          onClick={toggle}
        >
          <span className="flex items-center gap-1.5 font-medium">
            <TerminalIcon className="size-3.5" />
            Log
          </span>
          {errors > 0 && (
            <span className="flex items-center gap-1 text-destructive">
              <CircleXIcon className="size-3.5" />
              {errors}
              <span className="sr-only">errors</span>
            </span>
          )}
          {warnings > 0 && (
            <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
              <TriangleAlertIcon className="size-3.5" />
              {warnings}
              <span className="sr-only">warnings</span>
            </span>
          )}
          {!isOpen && (
            <span className="truncate font-mono text-muted-foreground">
              {text.split("\n").at(-1) || "Nothing was printed"}
            </span>
          )}
        </button>
        {!isAlone && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={isOpen ? "Hide Log" : "Show Log"}
            onClick={toggle}
          >
            {isOpen ? <ChevronDownIcon /> : <ChevronUpIcon />}
          </Button>
        )}
      </div>
      {isOpen && (
        <pre
          id={id}
          tabIndex={0}
          className="min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-xs leading-5 whitespace-pre-wrap wrap-anywhere outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {text ? (
            blocks.map(({ kind, lines }, index) => (
              <div
                key={index}
                className={
                  {
                    error: "text-destructive",
                    warning: "text-amber-600 dark:text-amber-400",
                    text: "min-h-5",
                  }[kind]
                }
              >
                {lines.join("\n")}
              </div>
            ))
          ) : (
            <span className="text-muted-foreground">Nothing was printed.</span>
          )}
        </pre>
      )}
    </section>
  )
}
