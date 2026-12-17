import type { RunStatus, RunSummary } from "@/lib/flow/flow-design"

// How the simulation runs are described.

export const statusText: Record<RunStatus, string> = {
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
  timeout: "Ended after 60 seconds",
  full: "Ended, the wave got too large",
}

export const runTime = (createdAt: string) =>
  new Date(createdAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "medium",
  })

// Older runs don't have a name.
export const runLabel = ({
  name,
  createdAt,
}: Pick<RunSummary, "name" | "createdAt">) => name ?? runTime(createdAt)
