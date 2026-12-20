import * as React from "react"
import { useNavigate } from "@tanstack/react-router"
import { CableIcon, FileCode2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useCurrentEntry } from "@/hooks/use-current-entry"
import {
  connectByName,
  generateTestbench,
  loadProject,
  showNotice,
} from "@/lib/flow/flow-store"
import { addProjectFiles, entryPath } from "@/lib/project/entries"
import { errorMessage, type SavedTestbench } from "@/lib/project/files-api"
import { openFile, refreshFile } from "@/lib/project/open-files"

// Above the canvas of a testbench.
export function TestbenchControls({
  root,
  name,
}: {
  root: string
  name: string
}) {
  const project = useCurrentEntry()?.entry
  const navigate = useNavigate()
  const [result, setResult] = React.useState<SavedTestbench>()
  const [open, setOpen] = React.useState(false)
  const [working, setWorking] = React.useState(false)
  if (!project) return null

  async function handleGenerate(overwrite: boolean) {
    setWorking(true)
    showNotice()
    try {
      const saved = await generateTestbench(false, overwrite)
      if (!saved.exists) {
        const paths = [saved.path, ...saved.added]
        addProjectFiles(
          project!.id,
          paths.map((path) => ({ path }))
        )
        await refreshFile(root, saved.path)
        // clk_rst_gen can be in tb now.
        if (saved.added.length) loadProject(root)
      }
      setResult(saved)
      setOpen(true)
    } catch (reason) {
      setOpen(false)
      showNotice(errorMessage(reason))
    }
    setWorking(false)
  }

  function handleConnect() {
    const count = connectByName()
    showNotice(
      count
        ? `${count} line${count > 1 ? "s" : ""} added.`
        : "There is nothing more to connect by name. Draw the other lines yourself."
    )
  }

  return (
    <>
      <Button
        variant="outline"
        size="xs"
        title="Connects the open inputs to the outputs with the same name, such as o_valid to i_valid"
        onClick={handleConnect}
      >
        <CableIcon />
        Connect
      </Button>
      <Button
        variant="outline"
        size="xs"
        title={`Writes tb/${name}.v`}
        disabled={working}
        onClick={() => handleGenerate(false)}
      >
        <FileCode2Icon />
        Generate
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {result?.exists ? (
            <>
              <DialogHeader>
                <DialogTitle>Overwrite {result.path}?</DialogTitle>
                <DialogDescription>
                  This file was changed by hand or wasn't made from this canvas.
                  What is in it now is lost.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  disabled={working}
                  onClick={() => handleGenerate(true)}
                >
                  Overwrite
                </Button>
              </DialogFooter>
            </>
          ) : (
            result && (
              <>
                <DialogHeader>
                  <DialogTitle>Saved {result.path}</DialogTitle>
                  <DialogDescription>
                    {result.check.ok
                      ? "It compiles with Icarus Verilog."
                      : "It doesn't compile yet:"}
                  </DialogDescription>
                </DialogHeader>
                {result.check.output && (
                  <pre className="max-h-60 overflow-auto rounded-lg border p-3 text-xs whitespace-pre-wrap">
                    {result.check.output}
                  </pre>
                )}
                {result.oldMakefile && <MakefileHint />}
                <DialogFooter>
                  <Button variant="outline" onClick={() => setOpen(false)}>
                    Close
                  </Button>
                  <Button
                    onClick={async () => {
                      setOpen(false)
                      await navigate({ to: entryPath("projects", project.id) })
                      openFile(root, result.path)
                    }}
                  >
                    Open File
                  </Button>
                </DialogFooter>
              </>
            )
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

const MakefileHint = () => (
  <p className="text-xs text-muted-foreground">
    <code>make sim</code> doesn't find other modules in tb yet. Change{" "}
    <code>iverilog -g2012</code> to <code>iverilog -g2012 -y tb</code> in the
    Makefile of this project. Run on the canvas works without it.
  </p>
)
