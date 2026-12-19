import * as React from "react"

import type { FlowEdge, FlowNode } from "@/lib/flow/flow-design"
import type { Route } from "@/lib/flow/flow-wires"

// Lets the parts of the lines be dragged to another place. Not on every canvas.
export const WireEditContext = React.createContext<
  | {
      nodes: FlowNode[]
      edges: FlowEdge[]
      // Without a route the line finds its own way again.
      onRoute: (id: string, route?: Route) => void
    }
  | undefined
>(undefined)
