import * as React from "react"

// What the blocks on the canvas need to know about the inspected signals. Not
// from the store directly: that changes with every step of a dragged block.
export const InspectContext = React.createContext({
  inspecting: false,
  isInspected: (() => false) as (node: string, pin: string) => boolean,
})

// The id of the block with the primary clock.
export const PrimaryClockContext = React.createContext<string | undefined>(
  undefined
)
