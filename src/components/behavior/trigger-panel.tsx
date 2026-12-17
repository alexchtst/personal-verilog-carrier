import * as React from "react"
import { EditorState } from "@codemirror/state"
import { EditorView } from "@codemirror/view"
import { PencilIcon, Undo2Icon, XIcon } from "lucide-react"

import { BehaviorInputs } from "@/components/behavior/behavior-inputs"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  changeTrigger,
  errorsOf,
  returnToHelper,
  setCode,
  setEditing,
  writeByHand,
} from "@/lib/behavior/behavior-store"
import {
  codeEditExtensions,
  codeViewExtensions,
} from "@/lib/project/codemirror"
import type { ModuleInfo } from "@/lib/flow/flow-design"
import { useFlow } from "@/lib/flow/flow-store"
import {
  clockNames,
  freeInputs,
  triggerVerilog,
  type Bench,
  type Trigger,
} from "@/lib/behavior/trigger"

const tabs = ["helper", "verilog"] as const

// Next to the canvas: what one trigger does. Made with the helper, or written as
// Verilog. React Flow ignores keys in what has the class nokey.
export function TriggerPanel({
  trigger,
  info,
  bench,
}: {
  trigger: Trigger
  info: ModuleInfo
  bench: Bench
}) {
  const { modules } = useFlow()
  const { id, name, code } = trigger
  const isCode = code !== undefined
  const [tab, setTab] = React.useState<(typeof tabs)[number]>(
    isCode ? "verilog" : "helper"
  )
  const [confirming, setConfirming] = React.useState(false)
  const clocks = clockNames(bench.triggers)
  const errors = errorsOf(trigger, { bench }, modules)

  return (
    <aside
      aria-label={`Trigger ${name}`}
      className="nokey absolute inset-0 z-10 flex flex-col bg-background text-sm md:static md:w-104 md:shrink-0 md:border-l"
    >
      <div className="grid shrink-0 gap-2 border-b p-3">
        <div className="flex items-center gap-2">
          <Input
            value={name}
            aria-label="Name of the trigger"
            aria-invalid={!!errors.name}
            title={isCode ? "The name comes from the code" : undefined}
            readOnly={isCode}
            autoComplete="off"
            spellCheck={false}
            className="h-8 font-mono text-sm read-only:text-muted-foreground"
            onChange={(event) =>
              changeTrigger(id, { name: event.target.value.trim() })
            }
          />
          <Button
            variant="ghost"
            size="icon-sm"
            title="Close"
            onClick={() => setEditing(undefined)}
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </Button>
        </div>
        {errors.name && (
          <p role="alert" className="text-xs text-destructive">
            {errors.name}
          </p>
        )}
        <div className="flex gap-1">
          {tabs.map((item) => (
            <Button
              key={item}
              variant={item === tab ? "secondary" : "ghost"}
              size="xs"
              aria-pressed={item === tab}
              className="capitalize"
              onClick={() => setTab(item)}
            >
              {item}
            </Button>
          ))}
          {tab === "verilog" && (
            <Button
              variant="outline"
              size="xs"
              className="ml-auto"
              disabled={!isCode && Object.keys(errors).length > 0}
              onClick={() => (isCode ? setConfirming(true) : writeByHand(id))}
            >
              {isCode ? <Undo2Icon /> : <PencilIcon />}
              {isCode ? "Back to Helper" : "Edit as Code"}
            </Button>
          )}
        </div>
      </div>

      {tab === "helper" ? (
        isCode ? (
          <div className="grid justify-items-start gap-3 p-4 text-muted-foreground">
            <p>
              This trigger is written as Verilog now, so the helper isn't used.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirming(true)}
            >
              <Undo2Icon />
              Back to Helper
            </Button>
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 content-start gap-6 overflow-y-auto p-3">
            <BehaviorInputs
              trigger={trigger}
              free={freeInputs(info.ports, bench).filter(
                (port) =>
                  !trigger.outputs.some((item) => item.name === port.name)
              )}
              clocks={clocks}
              errors={errors}
            />
            <p className="text-xs text-muted-foreground">
              Values change just after a posedge, so the module reads them at
              the next one.
            </p>
          </div>
        )
      ) : isCode ? (
        <>
          <Code
            key="edit"
            path={`${name}.v`}
            text={code}
            onChange={(text) => setCode(id, text)}
          />
          {errors.code && (
            <pre
              role="alert"
              className="max-h-40 shrink-0 overflow-auto border-t p-3 text-xs whitespace-pre-wrap text-destructive"
            >
              {errors.code}
            </pre>
          )}
        </>
      ) : Object.keys(errors).length ? (
        <p className="p-4 text-muted-foreground">
          First correct what is red in the helper.
        </p>
      ) : (
        <GeneratedCode
          path={`${name}.v`}
          text={triggerVerilog(trigger, clocks)}
        />
      )}

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="nokey">
          <DialogHeader>
            <DialogTitle>Back to the helper?</DialogTitle>
            <DialogDescription>
              The code of {name} is thrown away. The inputs are driven again as
              they were before it was edited as code.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirming(false)
                setTab("helper")
                returnToHelper(id)
              }}
            >
              Throw Away Code
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  )
}

const GeneratedCode = (props: { path: string; text: string }) => (
  <Code key={props.text} {...props} />
)

// Only starts with the text, after that the editor has its own.
function Code({
  path,
  text,
  onChange,
}: {
  path: string
  text: string
  onChange?: (text: string) => void // without it, it can only be read
}) {
  const start = React.useRef({ path, text, onChange })
  React.useEffect(() => {
    start.current.onChange = onChange
  })
  const attach = React.useCallback((parent: HTMLDivElement) => {
    const { path, text, onChange } = start.current
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: text,
        extensions: onChange
          ? [
              codeEditExtensions(path),
              EditorView.updateListener.of((update) => {
                if (!update.docChanged) return
                start.current.onChange?.(update.state.doc.toString())
              }),
            ]
          : codeViewExtensions(path),
      }),
    })
    return () => view.destroy()
  }, [])
  return (
    <div ref={attach} className="min-h-0 flex-1 overflow-hidden font-mono" />
  )
}
