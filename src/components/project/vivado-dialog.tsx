import * as React from "react"
import { CheckIcon, CopyIcon } from "lucide-react"

import { selectClass } from "@/components/behavior/behavior-inputs"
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
import { addProjectFiles } from "@/lib/project/entries"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import { refreshFile } from "@/lib/project/open-files"
import {
  VIVADO_SCRIPT,
  partError,
  vivadoCommand,
  type VivadoInfo,
} from "@/lib/project/vivado"

type Props = { root: string; projectId: string }

// Makes the script that turns the project into a Vivado project.
export function VivadoDialog({
  open,
  onOpenChange,
  ...props
}: Props & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Export to Vivado</DialogTitle>
          <DialogDescription>
            Makes a script that puts rtl, tb, memory and constraints in a Vivado
            project. Your files stay where they are.
          </DialogDescription>
        </DialogHeader>
        <Loader {...props} />
      </DialogContent>
    </Dialog>
  )
}

function Loader(props: Props) {
  const { root } = props
  const [info, setInfo] = React.useState<VivadoInfo>()
  const [error, setError] = React.useState("")
  React.useEffect(() => {
    let isCurrent = true
    filesApi.vivado(root).then(
      (found) => isCurrent && setInfo(found),
      (reason) => isCurrent && setError(errorMessage(reason))
    )
    return () => {
      isCurrent = false
    }
  }, [root])
  if (info?.tops.length) return <VivadoForm info={info} {...props} />
  return (
    <p
      role={error ? "alert" : "status"}
      className="text-sm text-muted-foreground"
    >
      {error || (info ? "There are no modules in rtl yet." : "Loading…")}
    </p>
  )
}

function VivadoForm({ root, projectId, info }: Props & { info: VivadoInfo }) {
  const { settings, tops, testbenches, constraints, program } = info
  const [part, setPart] = React.useState(settings.part ?? "")
  const [top, setTop] = React.useState(
    tops.find(({ name }) => name === settings.top)?.name ?? tops[0].name
  )
  const [simTop, setSimTop] = React.useState(
    testbenches.find((name) => name === settings.simTop) ?? ""
  )
  const [state, setState] = React.useState<
    "ready" | "saving" | "exists" | "saved"
  >("ready")
  const [problem, setProblem] = React.useState("")
  const wrongPart = partError(part)
  const others = tops.filter(({ name }) => name !== top)

  async function handleSave(overwrite: boolean) {
    setState("saving")
    setProblem("")
    try {
      const choice = { part, top, simTop }
      const saved = await filesApi.vivadoSave(root, choice, overwrite)
      if (saved.exists) return setState("exists")
      addProjectFiles(projectId, [{ path: saved.path }])
      await refreshFile(root, saved.path)
      setState("saved")
    } catch (reason) {
      setProblem(errorMessage(reason))
      setState("ready")
    }
  }

  if (state === "saved") {
    return <Saved command={vivadoCommand(root, program)} />
  }
  return (
    <form
      className="grid min-w-0 gap-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault()
        if (!wrongPart && state === "ready") handleSave(false)
      }}
    >
      <Field label="Part" error={part ? wrongPart : undefined}>
        <Input
          value={part}
          placeholder="e.g. xc7a35tcpg236-1"
          aria-invalid={!!part && !!wrongPart}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setPart(event.target.value.trim())}
        />
      </Field>
      <Field
        label="Top module"
        hint={
          others.length
            ? `Not inside ${top}: ${others.map(({ name }) => name).join(", ")}. Vivado leaves these out.`
            : undefined
        }
      >
        <select
          value={top}
          className={selectClass}
          onChange={(event) => setTop(event.target.value)}
        >
          {tops.map(({ name, uses }) => (
            <option key={name} value={name}>
              {name}
              {uses > 0 && `, with ${uses} modules inside`}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Testbench">
        <select
          value={simTop}
          className={selectClass}
          onChange={(event) => setSimTop(event.target.value)}
        >
          <option value="">
            {testbenches.length ? "Vivado chooses" : "None in tb yet"}
          </option>
          {testbenches.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </Field>
      <p className="text-xs text-muted-foreground">
        {constraints.length
          ? `Constraints: ${constraints.join(", ")}.`
          : "No constraints yet. Synthesis works without them. For timing and pins, put an .xdc file in the folder constraints."}
      </p>
      {problem && (
        <p role="alert" className="text-destructive">
          {problem}
        </p>
      )}
      {state === "exists" && (
        <p role="alert" className="text-destructive">
          {VIVADO_SCRIPT} already exists and isn't made here.
        </p>
      )}
      <DialogFooter>
        {state === "exists" ? (
          <Button
            type="button"
            variant="destructive"
            onClick={() => handleSave(true)}
          >
            Overwrite
          </Button>
        ) : (
          <Button type="submit" disabled={!!wrongPart || state === "saving"}>
            Make Script
          </Button>
        )}
      </DialogFooter>
    </form>
  )
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string
  children: React.ReactNode
}) {
  return (
    <div className="grid gap-1.5">
      <label className="grid gap-1.5">
        <span className="font-medium">{label}</span>
        {children}
      </label>
      {(error || hint) && (
        <p
          role={error && "alert"}
          className={
            error
              ? "text-xs text-destructive"
              : "line-clamp-3 text-xs wrap-anywhere text-muted-foreground"
          }
        >
          {error ?? hint}
        </p>
      )}
    </div>
  )
}

function Saved({ command }: { command: string }) {
  const [copied, setCopied] = React.useState(false)
  return (
    <div className="grid min-w-0 gap-3 text-sm">
      <p>
        {VIVADO_SCRIPT} is ready. Run this in a terminal. Vivado opens with the
        project, and you can choose Run Synthesis.
      </p>
      <pre className="rounded-lg border bg-muted/50 p-3 font-mono text-xs wrap-anywhere whitespace-pre-wrap select-all">
        {command}
      </pre>
      <p className="text-xs text-muted-foreground">
        After adding or deleting files, run the same command again. Settings
        that you changed in Vivado stay.
      </p>
      <DialogFooter>
        <Button
          onClick={() =>
            navigator.clipboard.writeText(command).then(
              () => setCopied(true),
              () => setCopied(false)
            )
          }
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? "Copied" : "Copy Command"}
        </Button>
      </DialogFooter>
    </div>
  )
}
