import * as React from "react"
import { cn } from "cn"
import { ArrowRightIcon } from "lucide-react"

import { StatusDot, StepDot } from "@/components/scheduling/plan-status"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { usePlanPage } from "@/hooks/use-plan-page"
import {
  isLate,
  partsOf,
  progressText,
  scheduleText,
  statusNames,
  statuses,
  subOf,
  timingText,
  type Plan,
  type Status,
  type Step,
} from "@/lib/scheduling/plan"
import { changeItem, changeStep } from "@/lib/scheduling/plan-store"

const selectClass =
  "h-8 w-full min-w-0 rounded-lg border bg-background px-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring"

// The left card of Status: how far every part of a step is, and the evaluation when
// they are all done.
export function StatusPanel({
  plan,
  step,
  children,
}: {
  plan: Plan
  step: Step
  children: React.ReactNode
}) {
  const { openStep } = usePlanPage()
  const { id, name, items, status, doneAt } = step
  const timing = timingText(step)
  const progress = progressText(plan, step)
  const sub = subOf(plan, step)
  const parts = partsOf(plan, step)

  return (
    <section
      aria-label={`Step ${name}`}
      className="grid min-w-0 gap-6 rounded-xl border p-6"
    >
      <div className="grid gap-1">
        <h1 className="flex items-center gap-2 text-lg font-medium">
          <StepDot step={step} />
          <span className="min-w-0 wrap-anywhere">{name}</span>
        </h1>
        <p className="text-sm text-muted-foreground">
          {statusNames[status]}
          {progress && `, ${progress}`}
        </p>
        <p className="text-sm text-muted-foreground">
          {scheduleText(step)}
          {timing && (
            <>
              {", "}
              <span
                className={cn(timing.endsWith("late") && "text-destructive")}
              >
                {timing.toLowerCase()}
              </span>
            </>
          )}
        </p>
      </div>

      <Group title={sub ? "Sub workflow" : "Registry"}>
        {sub && parts.length > 0 ? (
          // Each of these has its own registry, so its status is set there.
          <ul className="grid gap-1">
            {parts.map((part) => (
              <li key={part.id}>
                <button
                  type="button"
                  className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ring-ring outline-hidden hover:bg-muted focus-visible:ring-2"
                  onClick={() => openStep(part.id)}
                >
                  <StatusDot status={part.status} />
                  <span title={part.name} className="mr-auto truncate">
                    {part.name}
                  </span>
                  <span className="shrink-0 text-muted-foreground">
                    {statusNames[part.status]}
                  </span>
                  <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        ) : parts.length > 0 ? (
          <ul className="grid gap-2">
            {items.map((item) => (
              <li key={item.id}>
                <label className="flex items-center gap-2 text-sm">
                  <StatusDot status={item.status} />
                  <span
                    title={item.name}
                    className={cn(
                      "mr-auto truncate",
                      item.module === item.name && "font-mono"
                    )}
                  >
                    {item.name}
                  </span>
                  <StatusSelect
                    value={item.status}
                    onChange={(next) =>
                      changeItem(id, item.id, { status: next })
                    }
                  />
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {sub
                ? "The sub workflow of this step is empty"
                : "The registry of this step is empty"}
              , so its status is chosen here. With something in it, the status
              follows from that.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <StatusSelect
                label="Status"
                value={status}
                onChange={(next) => changeStep(id, { status: next })}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => openStep(sub?.id ?? id, "workflows")}
              >
                {sub ? "Open Sub Workflow" : "Open Registry"}
              </Button>
            </div>
          </>
        )}
      </Group>

      {status === "done" && (
        <Group title="Evaluation">
          <Field label="Done on">
            <DayInput
              value={doneAt}
              onChange={(day) => day && changeStep(id, { doneAt: day })}
            />
          </Field>
          <Field label="Result">
            <TextArea
              value={step.result}
              placeholder="What works, and how you know"
              onChange={(result) => changeStep(id, { result })}
            />
          </Field>
          <Field label="Obstacles">
            <TextArea
              value={step.obstacles}
              placeholder="What went wrong or took longer, and why"
              onChange={(obstacles) => changeStep(id, { obstacles })}
            />
          </Field>
        </Group>
      )}
      {isLate(step) && (
        <p className="text-sm text-muted-foreground">
          Needs more time? Move it in the calendar under{" "}
          <button
            type="button"
            className="rounded-sm underline underline-offset-4 ring-ring outline-hidden hover:text-foreground focus-visible:ring-2"
            onClick={() => openStep(id, "schedule")}
          >
            Scheduling
          </button>
          .
        </p>
      )}

      {children}
    </section>
  )
}

function StatusSelect({
  value,
  label,
  onChange,
}: {
  value: Status
  label?: string
  onChange: (status: Status) => void
}) {
  return (
    <select
      value={value}
      aria-label={label}
      className={cn(selectClass, "w-36 shrink-0")}
      onChange={(event) => onChange(event.target.value as Status)}
    >
      {statuses.map((status) => (
        <option key={status} value={status}>
          {statusNames[status]}
        </option>
      ))}
    </select>
  )
}

export function IconButton({
  title,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { title: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      title={title}
      className="shrink-0 text-muted-foreground"
      {...props}
    >
      {children}
      <span className="sr-only">{title}</span>
    </Button>
  )
}

export function Group({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <fieldset className="grid min-w-0 gap-4">
      <legend className="mb-3 text-sm font-medium text-muted-foreground">
        {title}
      </legend>
      {children}
    </fieldset>
  )
}

export function Field({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <label className="grid min-w-0 content-start gap-2 text-sm">
      <span>{label}</span>
      {children}
    </label>
  )
}

export function DayInput({
  value,
  onChange,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "value" | "onChange"> & {
  value?: string
  onChange: (day?: string) => void
}) {
  return (
    <Input
      type="date"
      value={value ?? ""}
      min="2000-01-01"
      max="2099-12-31"
      onChange={(event) => {
        // While typing a year it's 0002, 0020, ...
        const day = event.target.value
        if (!day || day >= "2000") onChange(day || undefined)
      }}
      {...props}
    />
  )
}

export function TextArea({
  value,
  placeholder,
  className,
  onChange,
}: {
  value: string
  placeholder: string
  className?: string
  onChange: (value: string) => void
}) {
  return (
    <textarea
      value={value}
      placeholder={placeholder}
      rows={3}
      className={cn(
        "field-sizing-content max-h-80 min-h-20 w-full resize-none rounded-lg border bg-background px-3 py-2 text-sm outline-hidden placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}
