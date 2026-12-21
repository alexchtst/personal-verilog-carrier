import * as React from "react"

// What the settings card of a picture starts with: given by the page, shown
// by the frame of each kind of picture.
export const CaptureHeading = React.createContext<{
  context: string
  title: string
  detail?: string
}>({ context: "", title: "" })
