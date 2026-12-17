import { cn } from "cn"

import {
  isLate,
  statusNames,
  type Status,
  type Step,
} from "@/lib/scheduling/plan"

const colors: Record<Status, string> = {
  planned: "border-muted-foreground",
  progress: "border-sky-500 bg-sky-500",
  review: "border-amber-500 bg-amber-500",
  done: "border-green-600 bg-green-600",
}

// The color of a status, with red around it for what is late.
export function StatusDot({
  status,
  isLate = false,
}: {
  status: Status
  isLate?: boolean
}) {
  const text = statusNames[status] + (isLate ? ", late" : "")
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      className={cn(
        "size-2.5 shrink-0 rounded-full border-2",
        colors[status],
        isLate && "ring-2 ring-destructive ring-offset-2 ring-offset-background"
      )}
    />
  )
}

export function StepDot({ step }: { step: Step }) {
  return <StatusDot status={step.status} isLate={isLate(step)} />
}
