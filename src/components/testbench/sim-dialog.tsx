import * as React from "react"
import { cn } from "cn"
import { PlusIcon } from "lucide-react"

import {
  BehaviorInputs,
  fieldClass,
  selectClass,
} from "@/components/behavior/behavior-inputs"
import { GeneratedCode } from "@/components/common/code-view"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { isClockName } from "@/lib/behavior/behavior"
import { readMemories } from "@/lib/behavior/memory-file"
import type { ModuleInfo } from "@/lib/flow/flow-design"
import { addProjectFiles } from "@/lib/project/entries"
import { fileName } from "@/lib/project/files"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import { refreshFile } from "@/lib/project/open-files"
import { moduleNameError } from "@/lib/project/verilog"
import { loadModules, useModules } from "@/lib/testbench/modules"
import {
  START,
  newOutput,
  newStreamer,
  readSettings,
  simModule,
  simVerilog,
  streamerClocks,
  streamerErrors,
  streamerFor,
  type Streamer,
} from "@/lib/testbench/sim-module"

// A new stimulus, or the file of one to change.
export type SimRequest = "new" | { path: string }

type Props = {
  root: string
  projectId: string
  onSaved: (module: string, path: string) => void // closes it
}

export function SimDialog({
  request,
  onClose,
  ...props
}: Props & { request?: SimRequest; onClose: () => void }) {
  // Keeps the content in place while the dialog animates out.
  const [shown, setShown] = React.useState(request)
  if (request && request !== shown) setShown(request)
  return (
    <Dialog open={!!request} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="nokey max-h-[calc(100svh-2rem)] grid-rows-[auto_minmax(0,1fr)] sm:max-w-5xl">
        {shown &&
          (shown === "new" ? (
            <SimForm start={newStreamer()} isNew {...props} />
          ) : (
            <SavedSim key={shown.path} path={shown.path} {...props} />
          ))}
      </DialogContent>
    </Dialog>
  )
}

function SavedSim({ path, ...props }: Props & { path: string }) {
  const { root } = props
  const [found, setFound] = React.useState<Streamer | string>()
  React.useEffect(() => {
    let isCurrent = true
    filesApi.read(root, path).then(
      ({ content }) => {
        if (!isCurrent) return
        setFound(
          readSettings(content) ?? `The settings in ${path} can't be read.`
        )
      },
      (reason) => isCurrent && setFound(errorMessage(reason))
    )
    return () => {
      isCurrent = false
    }
  }, [root, path])
  if (typeof found === "object") {
    return <SimForm start={found} isNew={false} {...props} />
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>{fileName(path)}</DialogTitle>
      </DialogHeader>
      <p role={found && "alert"} className="text-muted-foreground">
        {found ?? "Loading…"}
      </p>
    </>
  )
}

function SimForm({
  root,
  projectId,
  start,
  isNew,
  onSaved,
}: Props & { start: Streamer; isNew: boolean }) {
  const { modules: all, loading, error: modulesError } = useModules(root)
  const [settings, setSettings] = React.useState(start)
  const [saving, setSaving] = React.useState(false)
  const [problem, setProblem] = React.useState("")
  const [existing, setExisting] = React.useState<string>()
  React.useEffect(() => {
    loadModules(root)
  }, [root])

  const { name } = settings
  const modules = all.filter(
    ({ builtIn, testbench, ports }) => !builtIn && !testbench && ports.length
  )
  const info = modules.find((item) => item.name === settings.module)
  const errors = streamerErrors(settings)
  const isComplete = !Object.keys(errors).length

  function set(next: Streamer) {
    setProblem("")
    setExisting(undefined)
    setSettings(next)
  }

  function chooseModule(module: string) {
    const ports = modules.find((item) => item.name === module)?.ports
    if (!ports) return set({ ...settings, module: "" })
    const next = streamerFor(settings, module, ports)
    // The name of the file stays the same.
    set(isNew ? next : { ...next, name })
  }

  async function handleSave(overwrite: boolean) {
    setSaving(true)
    setProblem("")
    const module = simModule(name)
    try {
      const outputs = await readMemories(settings.outputs, async (file) => {
        const { content } = await filesApi.read(root, file)
        return content
      })
      const current = { ...settings, outputs }
      setSettings(current)
      if (Object.keys(streamerErrors(current)).length) return setSaving(false)
      const saved = await filesApi.testbenchSave(
        root,
        module,
        simVerilog(current),
        { isNew, overwrite }
      )
      if (saved.exists) setExisting(saved.path)
      else {
        addProjectFiles(projectId, [{ path: saved.path }])
        await refreshFile(root, saved.path)
        loadModules(root)
        setExisting(undefined)
        if (saved.check.ok) onSaved(module, saved.path)
        else setProblem(`${saved.path} was saved, but:\n${saved.check.output}`)
      }
    } catch (reason) {
      setProblem(errorMessage(reason))
    }
    setSaving(false)
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Stimulus</DialogTitle>
        <DialogDescription>
          A module that drives inputs with counters, lists, memory files and
          pulses. It starts at a cycle, or when a signal changes.
        </DialogDescription>
      </DialogHeader>
      <div className="-mx-6 grid min-h-0 gap-6 overflow-y-auto px-6 md:grid-cols-2 md:overflow-hidden">
        <form
          className="grid min-h-0 content-start gap-6 pr-1 pb-1 pl-1 md:overflow-y-auto"
          onSubmit={(event) => {
            event.preventDefault()
            if (isComplete && !saving) handleSave(false)
          }}
        >
          <Section title="Module">
            <Row
              label="For module"
              title="Gives it the names and widths of this module's inputs"
              error={modulesError}
            >
              <select
                value={info ? settings.module : ""}
                className={selectClass}
                onChange={(event) => chooseModule(event.target.value)}
              >
                <option value="">
                  {loading && !all.length ? "Reading the files…" : "None"}
                </option>
                {modules.map((item) => (
                  <option key={item.name}>{item.name}</option>
                ))}
              </select>
            </Row>
            <Row label="Name" error={name ? errors.name : undefined}>
              <Text
                value={name}
                disabled={!isNew}
                placeholder="e.g. spi_burst"
                isValid={!name || !errors.name}
                onChange={(next) => set({ ...settings, name: next.trim() })}
              />
            </Row>
            <p className="text-xs wrap-anywhere text-muted-foreground">
              {isNew ? "Becomes" : "Saved in"} tb/
              {simModule(name || "name")}.v
            </p>
          </Section>

          <StreamerFields
            root={root}
            streamer={settings}
            info={info}
            errors={errors}
            onChange={set}
          />

          <div className="sticky bottom-0 grid gap-3 bg-popover py-2">
            <Button type="submit" disabled={!isComplete || saving}>
              {isNew ? "Generate" : "Generate Again"}
            </Button>
            {existing && (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-2 text-sm text-destructive"
              >
                <span className="mr-auto wrap-anywhere">
                  {existing}{" "}
                  {isNew ? "already exists." : "was changed by hand."}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={saving}
                  onClick={() => handleSave(true)}
                >
                  Overwrite
                </Button>
              </div>
            )}
            {problem && (
              <p
                role="alert"
                className="text-xs wrap-anywhere whitespace-pre-wrap text-destructive"
              >
                {problem}
              </p>
            )}
          </div>
        </form>

        <div className="flex min-h-64 min-w-0 flex-col overflow-hidden rounded-xl border md:h-[65svh]">
          {isComplete ? (
            <GeneratedCode
              path={`${simModule(name)}.v`}
              text={simVerilog(settings)}
            />
          ) : (
            <p className="m-auto p-4 text-center text-muted-foreground">
              The Verilog is shown here once everything is filled in.
            </p>
          )}
        </div>
      </div>
    </>
  )
}

function StreamerFields({
  root,
  streamer,
  info,
  errors,
  onChange,
}: {
  root: string
  streamer: Streamer
  info?: ModuleInfo
  errors: Record<string, string>
  onChange: (streamer: Streamer) => void
}) {
  const { outputs, clocks } = streamer
  const [name, setName] = React.useState("")
  const [width, setWidth] = React.useState("1")
  const isTaken = (port: string) =>
    [...outputs.map((item) => item.name), ...clocks].includes(port)
  const error = !name
    ? undefined
    : moduleNameError(name)
      ? "This isn't a name for a port."
      : isTaken(name)
        ? `There already is a port named ${name}.`
        : /^[1-9]\d{0,3}$/.test(width)
          ? undefined
          : "Use 1 bit or more."
  const free = (info?.ports ?? []).filter(
    ({ name, direction }) =>
      direction === "input" && !outputs.some((item) => item.name === name)
  )
  const set = (next: Streamer["outputs"]) =>
    onChange({ ...streamer, outputs: next })
  const inUse = streamerClocks(streamer)

  function add() {
    if (!name || error) return
    set([...outputs, newOutput(name, Number(width))])
    setName("")
    setWidth("1")
  }

  return (
    <>
      <BehaviorInputs
        trigger={{ id: "", name: "", position: { x: 0, y: 0 }, outputs }}
        free={free}
        clocks={inUse}
        signals={(info?.ports ?? []).filter(
          ({ direction }) => direction === "output"
        )}
        root={root}
        first={START}
        errors={errors}
        onChange={set}
      />
      <Section title="Another output">
        <div className="grid grid-cols-[1fr_5rem_auto] items-center gap-2">
          <Text
            value={name}
            placeholder="name"
            label="Name of the output"
            isValid={!error}
            onChange={(next) => setName(next.trim())}
            onEnter={add}
          />
          <Text
            value={width}
            label="Bits of the output"
            isValid={!error}
            onChange={(next) => setWidth(next.trim())}
            onEnter={add}
          />
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={!name || !!error}
            onClick={add}
          >
            <PlusIcon />
            Add
          </Button>
        </div>
        <p
          role={error && "alert"}
          className={cn(
            "text-xs",
            error ? "text-destructive" : "text-muted-foreground"
          )}
        >
          {error ?? "The name and how many bits it has."}
        </p>
      </Section>
      {!outputs.some(({ drive }) => drive.kind === "clock") && (
        <p className="text-xs text-muted-foreground">
          Cycles are counted with {inUse.join(" and ")}
          {inUse.every(isClockName) ? ", which comes from clk_rst_gen." : "."}
        </p>
      )}
    </>
  )
}

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section className="grid min-w-0 gap-2">
      <h3 className="font-medium">{title}</h3>
      {children}
    </section>
  )
}

function Row({
  label,
  title,
  error,
  children,
}: {
  label: string
  title?: string
  error?: string
  children: React.ReactNode
}) {
  return (
    <div className="grid gap-1 text-xs text-muted-foreground">
      <label title={title} className="grid grid-cols-2 items-center gap-2">
        <span className="truncate">{label}</span>
        {children}
      </label>
      {error && (
        <p role="alert" className="wrap-anywhere text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

function Text({
  value,
  label,
  isValid,
  onChange,
  onEnter,
  ...props
}: {
  value: string
  label?: string
  placeholder?: string
  disabled?: boolean
  isValid: boolean
  onChange: (value: string) => void
  onEnter?: () => void
}) {
  return (
    <Input
      {...props}
      value={value}
      aria-label={label}
      aria-invalid={!isValid}
      autoComplete="off"
      spellCheck={false}
      className={fieldClass}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !onEnter) return
        event.preventDefault()
        onEnter()
      }}
    />
  )
}
