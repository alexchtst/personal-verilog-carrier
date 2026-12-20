import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import { ActivityIcon, MemoryStickIcon, WorkflowIcon } from "lucide-react"

import { NameForm } from "@/components/common/name-form"
import { SimDialog, type SimRequest } from "@/components/testbench/sim-dialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu"
import { createDesign } from "@/lib/flow/flow-store"
import { errorMessage } from "@/lib/project/files-api"
import { openFile } from "@/lib/project/open-files"
import { moduleNameError } from "@/lib/project/verilog"

// What the app can make for tb. `children` is the trigger of the menu. Without
// `onSaved` a new part is opened in the editor, and a testbench can be made too.
export function TestbenchMenu({
  root,
  projectId,
  onSaved,
  onCreated,
  children,
}: {
  root: string
  projectId: string
  onSaved?: (module: string) => void
  onCreated?: () => void // a file in tb
  children: React.ReactNode
}) {
  const [request, setRequest] = React.useState<SimRequest>()
  const [naming, setNaming] = React.useState(false)

  return (
    <>
      <DropdownMenu>
        {children}
        <DropdownMenuContent className="w-fit" align="start">
          <DropdownMenuItem onClick={() => setRequest({ kind: "memory" })}>
            <MemoryStickIcon />
            Memory Reader
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setRequest({ kind: "trigger" })}>
            <ActivityIcon />
            Data Streamer
          </DropdownMenuItem>
          {!onSaved && (
            <DropdownMenuItem onClick={() => setNaming(true)}>
              <WorkflowIcon />
              Testbench Canvas
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <SimDialog
        request={request}
        root={root}
        projectId={projectId}
        onClose={() => setRequest(undefined)}
        onSaved={(module, path) => {
          setRequest(undefined)
          onCreated?.()
          if (onSaved) onSaved(module)
          else openFile(root, path)
        }}
      />
      <NewTestbench
        root={root}
        projectId={projectId}
        open={naming}
        onOpenChange={setNaming}
      />
    </>
  )
}

export function NewTestbench({
  root,
  projectId,
  open,
  onOpenChange,
  getError = moduleNameError,
}: {
  root: string
  projectId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  getError?: (name: string) => string | undefined
}) {
  const navigate = useNavigate()
  const [error, setError] = React.useState("")

  async function handleCreate(name: string) {
    try {
      await createDesign(root, name, true)
      onOpenChange(false)
      navigate({
        to: "/project/$id/flow-generator/{-$design}",
        params: { id: projectId, design: name },
      })
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        setError("")
        onOpenChange(isOpen)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New Testbench</DialogTitle>
          <DialogDescription>
            Put modules on a canvas and connect them. It starts with a clock and
            a reset.
          </DialogDescription>
        </DialogHeader>
        <NameForm
          placeholder="e.g. spi_burst_tb"
          getError={getError}
          submitError={error}
          getHint={(name) => `Becomes tb/${name || "spi_burst_tb"}.v`}
          onSubmit={handleCreate}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}
