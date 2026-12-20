import * as React from "react"
import { cn } from "cn"
import { XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  isClockName,
  dataOf,
  isResetName,
  isStream,
  newEvent,
  newStimulus,
  stimulusKinds,
  type Stimulus,
  type StimulusKind,
  type StreamStimulus,
} from "@/lib/behavior/behavior"
import { memoryFacts } from "@/lib/behavior/memory-file"
import { rangeOf, type Port } from "@/lib/flow/flow-design"
import { filesIn } from "@/lib/project/entries"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import {
  clockIn,
  needsClock,
  type Output,
  type Trigger,
} from "@/lib/behavior/trigger"

export const selectClass =
  "h-7 min-w-0 rounded-lg border bg-background px-2 text-xs text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
export const fieldClass =
  "h-7 px-2 font-mono text-xs text-foreground md:text-xs"

const OWN_CLOCK = " clock" // not a name that a port can have

const kindText: Record<StimulusKind, string> = {
  pulse: "Pulse",
  constant: "Constant",
  counter: "Counter",
  list: "List of values",
  random: "Random",
  memory: "Memory file",
  valid: "Valid, with data",
  done: "Done, after data",
  clock: "Clock",
}
const common: StimulusKind[] = [
  "pulse",
  "constant",
  "counter",
  "list",
  "random",
]

// On the same clock as before, and started by the same event.
function changedKind(
  { name, drive }: Pick<Output, "name" | "drive">,
  kind: StimulusKind,
  first: string,
  outputs: Output[] = []
): Stimulus {
  const next = newStimulus(kind, name)
  if ("from" in next && next.from !== "0" && !isResetName(name)) {
    next.from = first
  }
  if (next.kind === "valid" || next.kind === "done") {
    const streams = outputs.filter((output) => isStream(output.drive))
    next.of = dataOf(name, streams) ?? streams.at(0)?.name ?? ""
  }
  const { clock } = drive
  const start =
    "after" in drive && drive.after
      ? { after: drive.after, from: drive.from }
      : undefined
  return {
    ...next,
    ...("from" in next && start),
    ...(clock && { clock }),
  } as Stimulus
}

// What a trigger drives the inputs of the module with: one row per output.
export function BehaviorInputs({
  trigger,
  free,
  clocks,
  signals,
  root,
  first = "6",
  errors,
  onChange,
}: {
  trigger: Trigger
  free: Port[] // inputs that nothing drives yet
  clocks: string[] // of all triggers
  signals: Port[] // that an output can wait for, next to the other outputs
  root: string
  first?: string // the cycle in which something starts by itself
  errors: Record<string, string>
  onChange: (outputs: Output[]) => void
}) {
  const { outputs } = trigger
  const isPlain = ({ name, drive }: Output) =>
    drive.kind !== "clock" && !isResetName(name)

  function add(choice: string) {
    const port = free.find(({ name }) => name === choice)
    if (port) {
      const { name, width } = port
      const none = { name, drive: newStimulus("constant", name) }
      const drive = changedKind(none, "pulse", first)
      return onChange([...outputs, { name, width, drive }])
    }
    const names = [...outputs, ...free].map(({ name }) => name)
    let name = "clk"
    while (names.includes(name)) name = `trigger_${name}`
    const clock = { name, width: 1, drive: newStimulus("clock", name) }
    onChange([clock, ...outputs])
  }

  return (
    <section className="grid gap-2">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h3 className="font-medium">Inputs it drives</h3>
        {outputs.filter(isPlain).length > 1 && (
          <select
            value=""
            aria-label="Set all inputs to"
            title="All except clocks and resets"
            className={selectClass}
            onChange={(event) => {
              const kind = event.target.value as StimulusKind
              onChange(
                outputs.map((output) =>
                  isPlain(output)
                    ? { ...output, drive: changedKind(output, kind, first) }
                    : output
                )
              )
            }}
          >
            <option value="" disabled>
              Set all to…
            </option>
            {common.map((kind) => (
              <option key={kind} value={kind}>
                {kindText[kind]}
              </option>
            ))}
          </select>
        )}
      </div>
      {outputs.length > 0 && (
        <div className="divide-y rounded-lg border">
          {outputs.map((output, index) => (
            <OutputRow
              key={output.name}
              output={output}
              outputs={outputs}
              signals={signals}
              root={root}
              first={first}
              clocks={clocks}
              standardClock={clockIn(trigger, clocks)}
              error={errors[output.name]}
              onChange={(drive) =>
                onChange(outputs.with(index, { ...output, drive }))
              }
              onRemove={() => onChange(outputs.toSpliced(index, 1))}
            />
          ))}
        </div>
      )}
      {free.length > 0 || !clocks.length ? (
        <select
          value=""
          aria-label="Drive another input"
          className={cn(selectClass, "justify-self-start")}
          onChange={(event) => add(event.target.value)}
        >
          <option value="" disabled>
            Drive another input…
          </option>
          {free.map(({ name, width }) => (
            <option key={name} value={name}>
              {name} {rangeOf(width)}
            </option>
          ))}
          {!clocks.length && (
            <option value={OWN_CLOCK}>A clock, only to count cycles</option>
          )}
        </select>
      ) : (
        outputs.length === 0 && (
          <p className="text-xs text-muted-foreground">
            Every input is already driven. Remove a line on the canvas to drive
            that input from here.
          </p>
        )
      )}
    </section>
  )
}

function OutputRow({
  output: { name, width, drive },
  outputs,
  signals,
  root,
  first,
  clocks,
  standardClock,
  error,
  onChange,
  onRemove,
}: {
  output: Output
  outputs: Output[]
  signals: Port[]
  root: string
  first: string
  clocks: string[]
  standardClock?: string
  error?: string
  onChange: (drive: Stimulus) => void
  onRemove: () => void
}) {
  // Only offered where it makes sense: a clock for a clock, or when there is none
  // yet, and a valid next to data.
  const streams = outputs.filter(
    (output) => output.name !== name && isStream(output.drive)
  )
  const kinds = stimulusKinds.filter((kind) => {
    if (kind === drive.kind) return true
    if (kind === "clock") {
      return width === 1 && (isClockName(name) || !clocks.length)
    }
    if (kind === "valid" || kind === "done") {
      return width === 1 && streams.length > 0
    }
    return true
  })
  const canChooseClock = clocks.length > 1 && needsClock(drive)
  const others = [...signals, ...outputs].filter(
    (signal) => signal.name !== name && !clocks.includes(signal.name)
  )

  return (
    <div className="grid gap-1.5 px-3 py-2">
      <div className="grid grid-cols-2 items-center gap-2">
        <span className="flex min-w-0 gap-2 font-mono text-xs" title={name}>
          <span className="truncate">{name}</span>
          <span className="text-muted-foreground">{rangeOf(width)}</span>
        </span>
        <div className="flex items-center gap-1">
          <select
            value={drive.kind}
            aria-label={`What ${name} gets`}
            className={cn(selectClass, "flex-1")}
            onChange={(event) => {
              const kind = event.target.value as StimulusKind
              onChange(changedKind({ name, drive }, kind, first, outputs))
            }}
          >
            {kinds.map((kind) => (
              <option key={kind} value={kind}>
                {kindText[kind]}
              </option>
            ))}
          </select>
          <Button
            variant="ghost"
            size="icon-xs"
            title={`Don't drive ${name}`}
            className="-mr-1 text-muted-foreground"
            onClick={onRemove}
          >
            <XIcon />
            <span className="sr-only">Don't drive {name}</span>
          </Button>
        </div>
      </div>
      {/* The names of the fields on the left, the fields on the right. */}
      <div className="grid gap-1.5 text-xs text-muted-foreground">
        <Fields
          name={name}
          drive={drive}
          streams={streams.map((output) => output.name)}
          signals={others}
          root={root}
          isValid={!error}
          set={onChange}
        />
        {canChooseClock && (
          <Field label="Clock">
            <select
              value={
                clocks.find((item) => item === drive.clock) ?? standardClock
              }
              aria-label={`Clock of ${name}`}
              className={selectClass}
              onChange={(event) =>
                onChange({ ...drive, clock: event.target.value })
              }
            >
              {clocks.map((clock) => (
                <option key={clock}>{clock}</option>
              ))}
            </select>
          </Field>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}

function Field({
  label,
  title,
  children,
}: {
  label: string
  title?: string
  children: React.ReactNode
}) {
  return (
    <label title={title} className="grid grid-cols-2 items-center gap-2">
      <span className="truncate">{label}</span>
      {children}
    </label>
  )
}

type FieldsProps<T = Stimulus> = {
  name: string
  drive: T
  streams: string[]
  signals: Pick<Port, "name" | "width">[]
  root: string
  isValid: boolean
  set: (next: Stimulus) => void
}

function Text({
  label,
  name,
  title,
  value,
  placeholder,
  isValid,
  onChange,
}: {
  label: string
  name: string
  title: string
  value: string
  placeholder?: string
  isValid: boolean
  onChange: (value: string) => void
}) {
  return (
    <Field label={label} title={title}>
      <Input
        value={value}
        placeholder={placeholder}
        aria-label={`${label} of ${name}`}
        aria-invalid={!isValid}
        autoComplete="off"
        spellCheck={false}
        className={fieldClass}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  )
}

function Fields(props: FieldsProps) {
  const { name, drive, streams, isValid, set } = props
  const field = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    title: string,
    placeholder?: string
  ) => (
    <Text {...{ label, name, title, value, placeholder, isValid, onChange }} />
  )
  switch (drive.kind) {
    case "pulse":
      return (
        <>
          {field(
            "Value",
            drive.value,
            (value) => set({ ...drive, value }),
            "During the pulse"
          )}
          {field(
            "Idle value",
            drive.idle,
            (idle) => set({ ...drive, idle }),
            "The value before and after the pulse"
          )}
          <StartFields {...props} drive={drive} />
          {field(
            "Length (cycles)",
            drive.cycles,
            (cycles) => set({ ...drive, cycles }),
            "How many cycles. Empty: until the end",
            "until the end"
          )}
          {field(
            "Repeat every (cycles)",
            drive.every,
            (every) => set({ ...drive, every }),
            "Again after this many cycles. Empty: only once",
            "once"
          )}
        </>
      )
    case "constant":
      return (
        <>
          {field(
            "Value",
            drive.value,
            (value) => set({ ...drive, value }),
            "From the start until the end"
          )}
          <StartFields {...props} drive={drive} />
          {(drive.after || drive.from.trim() !== "0") &&
            field(
              "Value before start",
              drive.idle,
              (idle) => set({ ...drive, idle }),
              "Until it starts"
            )}
        </>
      )
    case "counter":
      return (
        <>
          {field(
            "Start value",
            drive.start,
            (start) => set({ ...drive, start }),
            "The first value"
          )}
          {field(
            "Step",
            drive.step,
            (step) => set({ ...drive, step }),
            "Added for every word"
          )}
          <StreamFields {...props} drive={drive} />
        </>
      )
    case "list":
      return (
        <>
          {field(
            "Values",
            drive.values,
            (values) => set({ ...drive, values }),
            "One after the other. 0xff*3 is three times 0xff",
            "1, 2, 0xff*3"
          )}
          <StreamFields {...props} drive={drive} />
        </>
      )
    case "random":
      return (
        <>
          {field(
            "Seed",
            drive.seed,
            (seed) => set({ ...drive, seed }),
            "The same number gives the same words in every run"
          )}
          <StreamFields {...props} drive={drive} />
        </>
      )
    case "memory":
      return (
        <>
          <MemoryFields {...props} drive={drive} />
          <StreamFields {...props} drive={drive} />
        </>
      )
    case "valid":
    case "done":
      return (
        <Field
          label={
            drive.kind === "valid" ? "1 with every word of" : "1 when finished"
          }
          title={
            drive.kind === "valid"
              ? "It's 1 in the cycles with a new word"
              : "It becomes 1 after the last word"
          }
        >
          <select
            value={streams.includes(drive.of) ? drive.of : ""}
            aria-label={`Data of ${name}`}
            className={selectClass}
            onChange={(event) => set({ ...drive, of: event.target.value })}
          >
            <option value="" disabled>
              Choose the data…
            </option>
            {streams.map((stream) => (
              <option key={stream}>{stream}</option>
            ))}
          </select>
        </Field>
      )
    case "clock":
      return field(
        "Frequency (MHz)",
        drive.mhz,
        (mhz) => set({ ...drive, mhz }),
        "The frequency"
      )
  }
}

// When it starts: at a cycle, or when a signal gets a value.
function StartFields({
  name,
  drive,
  signals,
  isValid,
  set,
}: FieldsProps<Exclude<Stimulus, { kind: "valid" | "done" | "clock" }>>) {
  const { after, from } = drive
  const change = (changes: object) => set({ ...drive, ...changes })
  const known = after
    ? signals.some((signal) => signal.name === after.signal)
    : true
  return (
    <>
      <Field
        label="Starts"
        title="At a cycle, or when a signal of the module gets a value"
      >
        <select
          value={after ? "event" : "cycle"}
          aria-label={`What starts ${name}`}
          className={selectClass}
          onChange={(event) => {
            if (event.target.value === "cycle") {
              return change({ after: undefined })
            }
            // Most likely a ready.
            const signal =
              signals.find((item) => /ready|rdy/i.test(item.name)) ?? signals[0]
            change({ after: newEvent(signal.name, signal.width) })
          }}
        >
          <option value="cycle">At a cycle</option>
          <option value="event" disabled={!after && !signals.length}>
            When a signal changes
          </option>
        </select>
      </Field>
      {after && (
        <>
          <Field label="Signal" title="An output of the module">
            <select
              value={after.signal}
              aria-label={`Signal that starts ${name}`}
              className={selectClass}
              onChange={(event) => {
                const signal = event.target.value
                const width = signals.find(
                  (item) => item.name === signal
                )?.width
                change({
                  after: { ...after, signal, width: width ?? after.width },
                })
              }}
            >
              {!known && <option>{after.signal}</option>}
              {signals.map((signal) => (
                <option key={signal.name} value={signal.name}>
                  {signal.name} {rangeOf(signal.width)}
                </option>
              ))}
            </select>
          </Field>
          <Text
            name={name}
            label="Becomes"
            title="1 for a rising edge, 0 for a falling edge, or any other value"
            value={after.value}
            isValid={isValid}
            onChange={(value) => change({ after: { ...after, value } })}
          />
          <Text
            name={name}
            label="Then wait (cycles)"
            title="0: in the next cycle"
            value={after.wait}
            isValid={isValid}
            onChange={(wait) => change({ after: { ...after, wait } })}
          />
          {drive.kind !== "constant" && (
            <Field label="How often">
              <select
                value={after.again ? "again" : "once"}
                aria-label={`How often ${name} starts`}
                className={selectClass}
                onChange={(event) =>
                  change({
                    after: { ...after, again: event.target.value === "again" },
                  })
                }
              >
                <option value="again">Every time</option>
                <option value="once">Only the first time</option>
              </select>
            </Field>
          )}
        </>
      )}
      <Text
        name={name}
        label={after ? "Not before cycle" : "Start cycle"}
        title={
          after
            ? "What the signal does before this cycle doesn't count, for example during the reset"
            : "The cycle in which it starts"
        }
        value={from}
        isValid={isValid}
        onChange={(value) => change({ from: value })}
      />
    </>
  )
}

// How the words come after each other.
function StreamFields(props: FieldsProps<StreamStimulus>) {
  const { name, drive, signals, isValid, set } = props
  const change = (changes: object) => set({ ...drive, ...changes })
  const hasSize = drive.kind === "list" || drive.kind === "memory"
  const readies = signals.filter(({ width }) => width === 1)
  const text = (
    key: "every" | "count" | "pauses",
    label: string,
    title: string,
    placeholder: string
  ) => (
    <Text
      {...{ name, label, title, placeholder, isValid }}
      value={drive[key] ?? ""}
      onChange={(value) => change({ [key]: value })}
    />
  )
  return (
    <>
      <StartFields {...props} />
      {text(
        "count",
        drive.after ? "Words per start" : "Words",
        "How many words it sends. Empty: as many as there are",
        hasSize ? "all" : "until the end"
      )}
      {text(
        "every",
        "A word every (cycles)",
        "1: a new word in every cycle",
        "1"
      )}
      {hasSize && (
        <Field label="After the last word">
          <select
            value={drive.loop ? "loop" : "stop"}
            aria-label={`After the last word of ${name}`}
            className={selectClass}
            onChange={(event) =>
              change({ loop: event.target.value === "loop" })
            }
          >
            <option value="stop">Stop</option>
            <option value="loop">Start over</option>
          </select>
        </Field>
      )}
      {(readies.length > 0 || drive.ready) && (
        <Field
          label="Waits for"
          title="A word stays until this signal is 1, as with valid and ready"
        >
          <select
            value={drive.ready ?? ""}
            aria-label={`Ready of ${name}`}
            className={selectClass}
            onChange={(event) =>
              change({ ready: event.target.value || undefined })
            }
          >
            <option value="">Nothing</option>
            {drive.ready &&
              !readies.some((signal) => signal.name === drive.ready) && (
                <option>{drive.ready}</option>
              )}
            {readies.map((signal) => (
              <option key={signal.name}>{signal.name}</option>
            ))}
          </select>
        </Field>
      )}
      {text(
        "pauses",
        "Pauses",
        "20-30: nothing new in these cycles. @3+10: 10 cycles more after word 3, counted from 0. Without the second number it stops for good",
        "20-30, @3+10"
      )}
    </>
  )
}

function MemoryFields({
  name,
  drive,
  root,
  set,
}: FieldsProps<Extract<Stimulus, { kind: "memory" }>>) {
  const [error, setError] = React.useState("")
  const files = filesIn(root)
    .map(({ path }) => path)
    .filter((path) => /\.mem$/i.test(path))

  async function choose(file: string, radix?: "hex" | "binary") {
    setError("")
    try {
      const { content } = await filesApi.read(root, file)
      set({ ...drive, file, ...memoryFacts(content, radix) })
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  return (
    <>
      <Field label="File">
        <select
          value={drive.file}
          aria-label={`Memory file of ${name}`}
          className={selectClass}
          onChange={(event) => choose(event.target.value)}
        >
          <option value="" disabled>
            {files.length ? "Choose a .mem file…" : "No .mem files yet"}
          </option>
          {drive.file && !files.includes(drive.file) && (
            <option>{drive.file}</option>
          )}
          {files.map((file) => (
            <option key={file}>{file}</option>
          ))}
        </select>
      </Field>
      {drive.file && (
        <Field label={`Written as, ${drive.size} words`}>
          <select
            value={drive.radix}
            aria-label={`Radix of ${name}`}
            className={selectClass}
            onChange={(event) =>
              choose(drive.file, event.target.value as "hex" | "binary")
            }
          >
            <option value="hex">Hexadecimal</option>
            <option value="binary">Binary</option>
          </select>
        </Field>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </>
  )
}
