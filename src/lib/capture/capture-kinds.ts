import { useParams } from "@tanstack/react-router"
import {
  ActivityIcon,
  BlocksIcon,
  ComponentIcon,
  NetworkIcon,
  WorkflowIcon,
  type LucideIcon,
} from "lucide-react"

import { isKind, type Kind } from "@/lib/capture/capture-items"
import { useEntries } from "@/lib/project/entries"

export const kinds: Record<
  Kind,
  { text: string; icon: LucideIcon; items: string; empty: string }
> = {
  diagram: {
    text: "Block Diagram",
    icon: BlocksIcon,
    items: "designs",
    empty: "No designs yet. Make one in the Flow Generator of this project.",
  },
  flow: {
    text: "Flow Design",
    icon: ComponentIcon,
    items: "modules",
    empty:
      "No modules with submodules in rtl. A module that has instances of other modules can be shown as a flow design.",
  },
  wave: {
    text: "Waveform",
    icon: ActivityIcon,
    items: "simulations",
    empty:
      "Nothing is simulated yet. Run something in the Behavior Inspector or the Flow Generator of this project.",
  },
  machine: {
    text: "State Machine",
    icon: WorkflowIcon,
    items: "state machines",
    empty:
      "No state machines in rtl. They are found by a register that gets names such as IDLE, with case (state) or if (state == IDLE).",
  },
  hierarchy: {
    text: "Hierarchy",
    icon: NetworkIcon,
    items: "modules",
    empty: "There are no modules yet.",
  },
}

export const snapshotPath = (project?: string, kind?: Kind, item?: string) =>
  ["/snapshot", project, kind, item && encodeURIComponent(item)]
    .filter(Boolean)
    .join("/")

// What Snapshot shows, from the URL: a project with a folder, the
// first one when the URL has none.
export function useSnapshot() {
  const params = useParams({ strict: false })
  const projects = useEntries().filter(({ rootFolder }) => rootFolder)
  const project =
    projects.find((item) => item.id === params.project) ?? projects.at(0)
  const kind: Kind = isKind(params.kind) ? params.kind : "diagram"
  return { projects, project, kind, itemId: params.item }
}
