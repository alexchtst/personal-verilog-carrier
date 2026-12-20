import type * as React from "react"
import { cn } from "cn"
import { XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  isClockName,
  isResetName,
  newStimulus,
  stimulusKinds,
  type Stimulus,
  type StimulusKind,
} from "@/lib/behavior/behavior"
import { rangeOf, type Port } from "@/lib/flow/flow-design"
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
  clock: "Clock",
}

// On the same clock as before.
function changedKind(
  { name, drive: { clock } }: Pick<Output, "name" | "drive">,
  kind: StimulusKind
): Stimulus {
  return { ...newStimulus(kind, name), ...(clock && { clock }) }
}

// What a trigger drives the inputs of the module with: one row per output.
export function BehaviorInputs({
  trigger,
  free,
  clocks,
  errors,
  onChange,
}: {
  trigger: Trigger
  free: Port[] // inputs that nothing drives yet
  clocks: string[] // of all triggers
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
      const drive = newStimulus("pulse", name)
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
                    ? { ...output, drive: changedKind(output, kind) }
                    : output
                )
              )
            }}
          >
            <option value="" disabled>
              Set all to…
            </option>
            {stimulusKinds
              .filter((kind) => kind !== "clock")
              .map((kind) => (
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
  clocks,
  standardClock,
  error,
  onChange,
  onRemove,
}: {
  output: Output
  clocks: string[]
  standardClock?: string
  error?: string
  onChange: (drive: Stimulus) => void
  onRemove: () => void
}) {
  // Only offered where it makes sense: for a clock, or when there is none yet.
  const canBeClock =
    width === 1 &&
    (drive.kind === "clock" || isClockName(name) || !clocks.length)
  const kinds = stimulusKinds.filter((kind) => kind !== "clock" || canBeClock)
  const canChooseClock = clocks.length > 1 && needsClock(drive)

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
              onChange(changedKind({ name, drive }, kind))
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
        <Fields name={name} drive={drive} isValid={!error} set={onChange} />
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

function Fields({
  name,
  drive,
  isValid,
  set,
}: {
  name: string
  drive: Stimulus
  isValid: boolean
  set: (next: Stimulus) => void
}) {
  const field = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    title: string,
    placeholder?: string
  ) => (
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
          {field(
            "Start cycle",
            drive.from,
            (from) => set({ ...drive, from }),
            "The cycle in which the pulse starts"
          )}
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
            "From the start cycle until the end"
          )}
          {field(
            "Start cycle",
            drive.from,
            (from) => set({ ...drive, from }),
            "The first cycle with this value. 0: always the same"
          )}
          {drive.from.trim() !== "0" &&
            field(
              "Value before start",
              drive.idle,
              (idle) => set({ ...drive, idle }),
              "Until the start cycle"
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
            "Added in every cycle"
          )}
          {field(
            "Start cycle",
            drive.from,
            (from) => set({ ...drive, from }),
            "The cycle from which it counts"
          )}
        </>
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
