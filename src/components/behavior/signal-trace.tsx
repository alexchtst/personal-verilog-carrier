import { useNavigate, useParams } from "@tanstack/react-router"
import { ArrowUpRightIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { Scope } from "@/lib/flow/flow-design"
import { fileName } from "@/lib/project/files"
import { openFileAt } from "@/lib/project/open-files"
import { sourcesOf, type Traces } from "@/lib/waves/signal-sources"
import { textAt, valueColor, type Radix, type Wave } from "@/lib/waves/vcd"

// The lines of code that give a signal its value, with the signals in them. A click
// on one of those goes a step further back.
export function SignalTrace({
  root,
  label,
  waves,
  scopes,
  traces,
  cursor,
  radix,
  onSelect,
  onClose,
}: {
  root: string
  label: string
  waves: Wave[]
  scopes: Scope[]
  traces: Traces
  cursor: number
  radix: Radix
  onSelect: (label: string) => void
  onClose: () => void
}) {
  const { id = "" } = useParams({ strict: false })
  const navigate = useNavigate()
  const byLabel = new Map(waves.map((wave) => [wave.label, wave]))
  const sources = sourcesOf(label, scopes, traces, (name) => byLabel.has(name))
  const isPort = scopes[0].ports.some(
    ({ name, direction }) => name === label && direction === "input"
  )

  async function open(file: string, line: number) {
    await openFileAt(root, file, line)
    navigate({ to: "/project/$id", params: { id } })
  }
  // Where it gets another value, what matters is how things were just before.
  const hasChanged = cursor > 0 && byLabel.get(label)?.times.includes(cursor)
  const moment = hasChanged ? cursor - 1 : cursor
  function value(name: string, time = moment) {
    const wave = byLabel.get(name)
    return wave ? textAt(wave, time, radix) : ""
  }
  const chips = (names: string[]) =>
    names.map((name) => (
      <button
        key={name}
        type="button"
        title={`Show ${name}`}
        disabled={name === label}
        className="max-w-full truncate rounded-md bg-muted px-1.5 py-0.5 text-left outline-hidden enabled:hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onSelect(name)}
      >
        {name}{" "}
        <b className={valueColor(value(name)) ?? "font-medium"}>
          {value(name)}
        </b>
      </button>
    ))

  return (
    <aside
      aria-label={`Where ${label} comes from`}
      className="flex w-80 shrink-0 flex-col border-l text-xs"
    >
      <div className="flex min-h-8 items-center gap-2 border-b py-1 pr-1 pl-3">
        <span className="min-w-0 flex-1 truncate font-mono" title={label}>
          {label}{" "}
          <b className={valueColor(value(label, cursor))}>
            {value(label, cursor)}
          </b>
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          title="Close"
          aria-label="Close"
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </div>
      <div className="grid min-h-0 content-start gap-3 overflow-y-auto p-3">
        {hasChanged && sources.length > 0 && (
          <p className="text-muted-foreground">
            It changes here. The values below are from just before that.
          </p>
        )}
        {sources.map(
          ({ file, line, text, clocked, conditions, signals }, index) => (
            <section
              key={index}
              className="grid min-w-0 gap-2 rounded-lg border p-2.5"
            >
              {conditions.map((condition, depth) => (
                <div key={depth} className="grid min-w-0 gap-1">
                  <code className="text-muted-foreground wrap-anywhere">
                    {condition.text}
                  </code>
                  <div className="flex flex-wrap gap-1 font-mono">
                    {chips(condition.signals)}
                  </div>
                </div>
              ))}
              <code className="line-clamp-6 font-medium wrap-anywhere">
                {text}
              </code>
              <div className="flex flex-wrap gap-1 font-mono">
                {chips(signals)}
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                {clocked && <span className="truncate">at {clocked}</span>}
                {file && (
                  <button
                    type="button"
                    title={`Open ${file}`}
                    className="ml-auto flex shrink-0 items-center gap-1 rounded-sm underline-offset-2 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => open(file, line)}
                  >
                    {fileName(file)}:{line}
                    <ArrowUpRightIcon className="size-3" />
                  </button>
                )}
              </div>
            </section>
          )
        )}
        {!sources.length && (
          <p className="text-muted-foreground">
            {isPort
              ? "An input of this module. A trigger on the canvas drives it."
              : "No line in the code gives this a value."}
          </p>
        )}
      </div>
    </aside>
  )
}
