import * as React from "react"
import type { EditorView } from "@codemirror/view"
import {
  BoxIcon,
  FlaskConicalIcon,
  SlidersHorizontalIcon,
  WandSparklesIcon,
} from "lucide-react"

import { SimDialog, type SimRequest } from "@/components/testbench/sim-dialog"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useCurrentEntry } from "@/hooks/use-current-entry"
import type { ModuleInfo } from "@/lib/flow/flow-design"
import { fileName } from "@/lib/project/files"
import { isUnsaved, type OpenFile } from "@/lib/project/open-files"
import { moduleName } from "@/lib/project/verilog"
import { loadModules, useModules } from "@/lib/testbench/modules"
import { isSimModule } from "@/lib/testbench/sim-module"
import { summonInto, summonable } from "@/lib/testbench/summon-editor"

// Above a file of tb in the editor.
export function TestbenchButtons({
  root,
  file,
  getView,
}: {
  root: string
  file: OpenFile
  getView: () => EditorView | undefined
}) {
  const { modules, loading, error } = useModules(root)
  const project = useCurrentEntry()?.entry
  const [request, setRequest] = React.useState<SimRequest>()
  // So that the names are known before something is typed.
  React.useEffect(() => {
    loadModules(root)
  }, [root])

  const { path } = file
  const all = summonable(modules, path)
  const groups = [
    { label: "Modules", items: all.filter((item) => !isPart(item)) },
    { label: "Simulation", items: all.filter(isPart) },
  ]

  return (
    <>
      {project && isSimModule(moduleName(fileName(path)) ?? "") && (
        <Button
          variant="ghost"
          size="xs"
          title={
            isUnsaved(file)
              ? "Save the file first"
              : "Change what this module does and generate it again"
          }
          disabled={isUnsaved(file)}
          onClick={() => setRequest({ path })}
        >
          <SlidersHorizontalIcon />
          Change Data
        </Button>
      )}
      <DropdownMenu
        onOpenChange={(isOpen) => {
          if (isOpen) loadModules(root)
        }}
      >
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="xs"
              title="Puts a module with its signals at the cursor"
            />
          }
        >
          <WandSparklesIcon />
          Summon
        </DropdownMenuTrigger>
        <DropdownMenuContent className="max-h-80 w-fit" align="end">
          {groups
            .filter(({ items }) => items.length)
            .map(({ label, items }) => (
              <DropdownMenuGroup key={label}>
                <DropdownMenuLabel>{label}</DropdownMenuLabel>
                {items.map((info) => (
                  <DropdownMenuItem
                    key={info.name}
                    title={info.error ?? info.file}
                    onClick={() => {
                      const view = getView()
                      if (view) summonInto(root, view, info)
                    }}
                  >
                    {isPart(info) ? <FlaskConicalIcon /> : <BoxIcon />}
                    {info.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            ))}
          {!all.length && (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              {error ?? (loading ? "Reading the files…" : "No modules yet")}
            </p>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {project && (
        <SimDialog
          request={request}
          root={root}
          projectId={project.id}
          onClose={() => setRequest(undefined)}
          onSaved={() => setRequest(undefined)}
        />
      )}
    </>
  )
}

const isPart = ({ builtIn, testbench }: ModuleInfo) => !!builtIn || !!testbench
