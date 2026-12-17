import * as React from "react"
import { CodeIcon, PlusIcon, RefreshCwIcon, Trash2Icon } from "lucide-react"

import { DocDiagram } from "@/components/docs/doc-diagram"
import { CodeDialog, RunDialog } from "@/components/docs/doc-dialogs"
import { Part } from "@/components/docs/doc-view"
import { Field, IconButton, TextArea } from "@/components/scheduling/plan-panel"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { directions, portsOf, type Doc, type DocPort } from "@/lib/docs/doc"
import type { ModuleInfo } from "@/lib/flow/flow-design"

const below = (text: string, added: string) =>
  text.trim() ? `${text.trimEnd()}\n\n${added}` : added

// The same as the view, to write in. `module` is the one in the linked project.
export function DocForm({
  name,
  doc,
  projectRoot,
  module,
  onChange,
}: {
  name: string
  doc: Doc
  projectRoot?: string
  module?: ModuleInfo
  onChange: (changes: Partial<Doc>) => void
}) {
  const [dialog, setDialog] = React.useState<"code" | "run">()
  const { ports, diagramText } = doc

  // What is hard to write down without an example gets one as a placeholder.
  const text = (
    field: "problem" | "limits" | "idea" | "what" | "how",
    label: string,
    placeholder: string
  ) => (
    <Field label={label}>
      <TextArea
        value={doc[field]}
        placeholder={placeholder}
        className="max-h-[60svh]"
        onChange={(value) => onChange({ [field]: value })}
      />
    </Field>
  )

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Every text can have Markdown: **bold**, `code`, lists, tables and
        ```verilog.
      </p>
      <Part title="Problem">
        {text(
          "problem",
          "Problem",
          "What goes wrong without this module, or what is missing"
        )}
        {text(
          "limits",
          "Limits",
          "What it has to keep to, and what it can't do"
        )}
      </Part>

      <Part title="Works">
        {text("idea", "Idea", "How it solves the problem, in a few sentences")}
        <div className="grid min-w-0 gap-2">
          <div className="flex min-h-8 flex-wrap items-center gap-2">
            <h3 className="mr-auto text-sm">Ports</h3>
            {module && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                title={`Takes the ports from ${module.file}, and keeps the descriptions`}
                onClick={() => onChange({ ports: portsOf(module, ports) })}
              >
                <RefreshCwIcon />
                Update from Code
              </Button>
            )}
          </div>
          <PortFields ports={ports} onChange={(ports) => onChange({ ports })} />
        </div>
        <div className="grid min-w-0 gap-2">
          <h3 className="text-sm">Diagram</h3>
          {diagramText ? (
            <>
              <p className="text-xs text-muted-foreground">
                This wasn't drawn here, so it's text. Empty it to draw a
                diagram.
              </p>
              <TextArea
                value={diagramText}
                placeholder=""
                className="font-mono"
                onChange={(diagramText) => onChange({ diagramText })}
              />
            </>
          ) : (
            <DocDiagram
              diagram={doc.diagram}
              onChange={(diagram) => onChange({ diagram })}
            />
          )}
        </div>
        <Field label="Code">
          <TextArea
            value={doc.code}
            placeholder="The pieces of code that matter most, with what they do"
            className="max-h-[60svh] font-mono"
            onChange={(code) => onChange({ code })}
          />
        </Field>
        {module && projectRoot && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="-mt-3 justify-self-start"
            onClick={() => setDialog("code")}
          >
            <CodeIcon />
            Add Code from {module.file}
          </Button>
        )}
      </Part>

      <Part title="Test">
        {text("what", "What is tested", "The cases that can go wrong")}
        {text("how", "How", "The testbench or trigger, and what it checks")}
        <Field label="Result">
          <TextArea
            value={doc.result}
            placeholder="What came out, and what isn't tested yet"
            className="max-h-[60svh]"
            onChange={(result) => onChange({ result })}
          />
        </Field>
        {projectRoot && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="-mt-3 justify-self-start"
            onClick={() => setDialog("run")}
          >
            <PlusIcon />
            Add Simulation Result
          </Button>
        )}
      </Part>

      {module && projectRoot && (
        <CodeDialog
          root={projectRoot}
          file={module.file}
          open={dialog === "code"}
          onOpenChange={(open) => setDialog(open ? "code" : undefined)}
          onInsert={(code) => onChange({ code: below(doc.code, code) })}
        />
      )}
      {projectRoot && (
        <RunDialog
          root={projectRoot}
          module={name}
          open={dialog === "run"}
          onOpenChange={(open) => setDialog(open ? "run" : undefined)}
          onInsert={(run) => onChange({ result: below(doc.result, run) })}
        />
      )}
    </div>
  )
}

function PortFields({
  ports,
  onChange,
}: {
  ports: DocPort[]
  onChange: (ports: DocPort[]) => void
}) {
  const change = (index: number, changes: Partial<DocPort>) =>
    onChange(
      ports.map((port, other) =>
        other === index ? { ...port, ...changes } : port
      )
    )
  return (
    <div className="grid gap-2">
      {ports.map((port, index) => (
        <div
          key={index}
          role="group"
          aria-label={`Port ${port.name || index + 1}`}
          className="flex flex-wrap gap-2 max-sm:border-b max-sm:pb-2"
        >
          <Input
            value={port.name}
            aria-label="Name"
            placeholder="name"
            spellCheck={false}
            className="w-36 font-mono max-sm:flex-1"
            onChange={(event) => change(index, { name: event.target.value })}
          />
          <select
            value={port.direction}
            aria-label="Direction"
            className="h-9 rounded-lg border bg-background px-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            onChange={(event) =>
              change(index, {
                direction: event.target.value as DocPort["direction"],
              })
            }
          >
            {directions.map((direction) => (
              <option key={direction}>{direction}</option>
            ))}
          </select>
          <Input
            value={port.width}
            aria-label="Width"
            placeholder="width"
            spellCheck={false}
            className="w-20 font-mono"
            onChange={(event) => change(index, { width: event.target.value })}
          />
          <Input
            value={port.description}
            aria-label="Description"
            placeholder="What it's for"
            className="min-w-40 flex-1"
            onChange={(event) =>
              change(index, { description: event.target.value })
            }
          />
          <IconButton
            title={`Remove ${port.name || "port"}`}
            onClick={() =>
              onChange(ports.filter((_, other) => other !== index))
            }
          >
            <Trash2Icon />
          </IconButton>
        </div>
      ))}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="justify-self-start"
        onClick={() =>
          onChange([
            ...ports,
            { name: "", direction: "input", width: "1", description: "" },
          ])
        }
      >
        <PlusIcon />
        Add Port
      </Button>
    </div>
  )
}
