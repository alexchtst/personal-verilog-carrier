import * as React from "react"

import { CaptureBlock } from "@/components/capture/capture-block"
import { CaptureDiagram } from "@/components/capture/capture-diagram"
import { CaptureHierarchy } from "@/components/capture/capture-hierarchy"
import { CaptureMachine } from "@/components/capture/capture-machine"
import { CaptureWave } from "@/components/capture/capture-wave"
import {
  chosenItem,
  rememberModule,
  useCaptureItems,
  type CaptureItem,
} from "@/lib/capture/capture-items"
import { CaptureHeading } from "@/lib/capture/capture-heading"
import { kinds, useSnapshot } from "@/lib/capture/capture-kinds"

// A picture of what is chosen in the sidebar, and the ways to save it.
export function SnapshotPage() {
  const { project, kind, itemId } = useSnapshot()
  const { value: items, error } = useCaptureItems(project?.rootFolder, kind)
  const item = items && chosenItem(items, itemId)
  React.useEffect(() => {
    if (item) rememberModule(item.module)
  }, [item])

  if (!project) {
    return (
      <Message>
        No projects with a folder yet. Make a project and set its root folder
        first.
      </Message>
    )
  }
  const { text, empty } = kinds[kind]
  const context = `${project.name} · ${text}`
  return (
    <div className="grid w-full gap-6 pt-4">
      {item ? (
        <CaptureHeading
          value={{ context, title: item.name, detail: item.detail }}
        >
          <Capture
            key={`${project.rootFolder} ${item.kind} ${item.id}`}
            root={project.rootFolder ?? ""}
            item={item}
          />
        </CaptureHeading>
      ) : (
        <>
          <div className="grid gap-1">
            <p className="text-xs text-muted-foreground">{context}</p>
            <h1 className="text-lg font-medium">{text}</h1>
          </div>
          <Message>{error ?? (items ? empty : "Loading…")}</Message>
        </>
      )}
    </div>
  )
}

function Capture({ root, item }: { root: string; item: CaptureItem }) {
  switch (item.kind) {
    case "diagram":
      return <CaptureDiagram root={root} name={item.id} />
    case "wave":
      return <CaptureWave root={root} source={item.source} />
    case "machine":
      return <CaptureMachine machine={item.machine} />
    case "hierarchy":
      return <CaptureHierarchy root={root} module={item.id} />
    case "flow":
      return <CaptureBlock root={root} module={item.id} />
  }
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex min-h-40 items-center justify-center rounded-xl border border-dashed p-4 text-center text-sm whitespace-pre-wrap text-muted-foreground wrap-anywhere">
      {children}
    </p>
  )
}
