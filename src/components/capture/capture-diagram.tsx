import * as React from "react"

import { CaptureFrame, Check } from "@/components/capture/capture-frame"
import { useLoaded } from "@/hooks/use-loaded"
import { diagramPicture, readDesign } from "@/lib/capture/diagram-picture"
import { filesApi } from "@/lib/project/files-api"

// The canvas of a design in the Flow Generator.
export function CaptureDiagram({ root, name }: { root: string; name: string }) {
  const { value: design, error } = useLoaded(
    React.useCallback(
      () =>
        filesApi
          .flowLoad(root, name)
          .then(({ content }) => readDesign(content)),
      [root, name]
    )
  )
  const [isConnectedOnly, setIsConnectedOnly] = React.useState(false)
  const draw = React.useMemo(
    () =>
      design?.nodes.length
        ? (background?: string) =>
            diagramPicture(design, { isConnectedOnly, background })
        : undefined,
    [design, isConnectedOnly]
  )
  return (
    <CaptureFrame
      name={`${name}_diagram`}
      draw={draw}
      message={error ?? (design ? "This design is still empty." : "Loading…")}
    >
      <Check
        label="Only connected pins"
        checked={isConnectedOnly}
        onChange={setIsConnectedOnly}
      />
      <p className="text-xs text-muted-foreground">
        Blocks and lines are where they are in the Flow Generator. A thick line
        is a bus.
      </p>
    </CaptureFrame>
  )
}
