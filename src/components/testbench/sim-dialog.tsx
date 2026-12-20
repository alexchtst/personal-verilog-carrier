import * as React from "react"
import { cn } from "cn"
import { PlusIcon, XIcon } from "lucide-react"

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
import { rangeOf, type ModuleInfo } from "@/lib/flow/flow-design"
import { addProjectFiles, useEntries } from "@/lib/project/entries"
import { fileName } from "@/lib/project/files"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import { refreshFile } from "@/lib/project/open-files"
import { moduleNameError } from "@/lib/project/verilog"
import { loadModules, useModules } from "@/lib/testbench/modules"
import {
  dataInputs,
  newOutput,
  newReader,
  newStreamer,
  readMemory,
  readSettings,
  readerErrors,
  readerFor,
  simModule,
  simVerilog,
  streamerClocks,
  streamerErrors,
  streamerFor,
  type MemoryFile,
  type MemoryReader,
  type Pause,
  type SimSettings,
  type Streamer,
} from "@/lib/testbench/sim-module"

// A new part of a testbench, or the file of one to change.
export type SimRequest = { kind: SimSettings["kind"] } | { path: string }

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
          ("path" in shown ? (
            <SavedSim key={shown.path} path={shown.path} {...props} />
          ) : (
            <SimForm
              key={shown.kind}
              start={shown.kind === "memory" ? newReader() : newStreamer()}
              isNew
              {...props}
            />
          ))}
      </DialogContent>
    </Dialog>
  )
}

function SavedSim({ path, ...props }: Props & { path: string }) {
  const { root } = props
  const [found, setFound] = React.useState<SimSettings | string>()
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

const texts = {
  memory: {
    title: "Memory Reader",
    about:
      "A module that reads a .mem file and puts one word after the other on a port. You choose when it stops and when it goes on.",
  },
  trigger: {
    title: "Data Streamer",
    about:
      "A module that drives inputs with a pulse, a constant or a counter, as in the Behavior Inspector.",
  },
}

function SimForm({
  root,
  projectId,
  start,
  isNew,
  onSaved,
}: Props & { start: SimSettings; isNew: boolean }) {
  const { modules: all, loading, error: modulesError } = useModules(root)
  const [settings, setSettings] = React.useState(start)
  const [memory, setMemory] = React.useState<MemoryFile>()
  const [saving, setSaving] = React.useState(false)
  const [problem, setProblem] = React.useState("")
  const [existing, setExisting] = React.useState<string>()
  React.useEffect(() => {
    loadModules(root)
  }, [root])

  const { kind, name } = settings
  const modules = all.filter(
    ({ builtIn, testbench, ports }) => !builtIn && !testbench && ports.length
  )
  const info = modules.find((item) => item.name === settings.module)
  const errors =
    settings.kind === "memory"
      ? readerErrors(settings, memory)
      : streamerErrors(settings)
  const isComplete = !Object.keys(errors).length

  function set(next: SimSettings) {
    setProblem("")
    setExisting(undefined)
    setSettings(next)
  }

  function chooseModule(module: string) {
    const ports = modules.find((item) => item.name === module)?.ports
    if (!ports) return set({ ...settings, module: "" })
    const next =
      settings.kind === "memory"
        ? readerFor(settings, module, ports)
        : streamerFor(settings, module, ports)
    // The name of the file stays the same.
    set(isNew ? next : { ...next, name })
  }

  async function handleSave(overwrite: boolean) {
    setSaving(true)
    setProblem("")
    const module = simModule(settings)
    try {
      const saved = await filesApi.testbenchSave(
        root,
        module,
        simVerilog(settings),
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
        <DialogTitle>{texts[kind].title}</DialogTitle>
        <DialogDescription>{texts[kind].about}</DialogDescription>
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
              {simModule({ kind, name: name || "name" })}.v
            </p>
          </Section>

          {settings.kind === "memory" ? (
            <ReaderFields
              root={root}
              projectId={projectId}
              reader={settings}
              info={info}
              errors={errors}
              onMemory={setMemory}
              onChange={set}
            />
          ) : (
            <StreamerFields
              streamer={settings}
              info={info}
              errors={errors}
              onChange={set}
            />
          )}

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
              path={`${simModule(settings)}.v`}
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

function ReaderFields({
  root,
  projectId,
  reader,
  info,
  errors,
  onMemory,
  onChange,
}: {
  root: string
  projectId: string
  reader: MemoryReader
  info?: ModuleInfo
  errors: Record<string, string>
  onMemory: (memory?: MemoryFile) => void
  onChange: (reader: MemoryReader) => void
}) {
  const [fileError, setFileError] = React.useState("")
  const project = useEntries("projects").find(({ id }) => id === projectId)
  const files = (project?.files ?? []).filter(({ path }) =>
    /\.mem$/i.test(path)
  )
  const set = (changes: Partial<MemoryReader>) =>
    onChange({ ...reader, ...changes })

  // Read again when it's opened, the file can have other words by now.
  const { file } = reader
  const isChosen = React.useRef(false)
  const latest = React.useRef({ reader, onChange, onMemory })
  React.useEffect(() => {
    latest.current = { reader, onChange, onMemory }
  })
  React.useEffect(() => {
    if (!file) return
    let isCurrent = true
    filesApi
      .read(root, file)
      .then(({ content }) => {
        if (!isCurrent) return
        const { reader, onChange, onMemory } = latest.current
        const found = readMemory(content)
        setFileError("")
        onMemory(found)
        const size = found.words.length
        if (!isChosen.current) return onChange({ ...reader, size })
        onChange({
          ...reader,
          size,
          count: "",
          radix: found.radix,
          // The width of the input counts, when it's for a module.
          ...(!reader.module && {
            width: found.digits * (found.radix === "hex" ? 4 : 1),
          }),
        })
      })
      .catch((reason) => {
        if (!isCurrent) return
        latest.current.onMemory(undefined)
        setFileError(errorMessage(reason))
      })
    return () => {
      isCurrent = false
    }
  }, [root, file])

  const inputs = info ? dataInputs(info.ports) : []
  const text = (
    key:
      "count" | "clock" | "data" | "valid" | "done" | "run" | "from" | "every",
    label: string,
    title: string,
    placeholder?: string
  ) => (
    <Row label={label} title={title} error={errors[key]}>
      <Text
        value={reader[key]}
        placeholder={placeholder}
        isValid={!errors[key]}
        onChange={(value) => set({ [key]: value })}
      />
    </Row>
  )

  return (
    <>
      <Section title="Memory">
        <Row label="File" error={fileError || (file ? errors.file : undefined)}>
          <select
            value={file}
            className={selectClass}
            onChange={(event) => {
              isChosen.current = true
              onMemory(undefined)
              set({ file: event.target.value })
            }}
          >
            <option value="" disabled>
              {files.length ? "Choose a .mem file…" : "No .mem files yet"}
            </option>
            {files.map(({ path }) => (
              <option key={path}>{path}</option>
            ))}
            {file && !files.some(({ path }) => path === file) && (
              <option>{file}</option>
            )}
          </select>
        </Row>
        {!files.length && (
          <p className="text-xs text-muted-foreground">
            Make one with the Memory Generator first.
          </p>
        )}
        <Row label="Written as" error={errors.radix}>
          <select
            value={reader.radix}
            className={selectClass}
            onChange={(event) =>
              set({ radix: event.target.value as MemoryReader["radix"] })
            }
          >
            <option value="hex">Hexadecimal</option>
            <option value="binary">Binary</option>
          </select>
        </Row>
        <Row label="Width (bits)" error={errors.width}>
          <Text
            value={String(reader.width || "")}
            isValid={!errors.width}
            onChange={(value) =>
              set({ width: /^\d{1,4}$/.test(value) ? Number(value) : 0 })
            }
          />
        </Row>
        {text(
          "count",
          "Words to read",
          "Empty: all of them",
          reader.size ? `all ${reader.size}` : "all"
        )}
      </Section>

      <Section title="Ports">
        {inputs.length > 0 && (
          <Row label={`Goes to`} title={`An input of ${info!.name}`}>
            <select
              value={
                inputs.some(({ name }) => name === reader.data)
                  ? reader.data
                  : ""
              }
              className={selectClass}
              onChange={(event) => {
                const port = inputs.find(
                  ({ name }) => name === event.target.value
                )
                if (port) set({ data: port.name, width: port.width })
              }}
            >
              <option value="" disabled>
                Choose an input…
              </option>
              {inputs.map(({ name, width }) => (
                <option key={name} value={name}>
                  {name} {rangeOf(width)}
                </option>
              ))}
            </select>
          </Row>
        )}
        {text("clock", "Clock", "An input")}
        {text(
          "data",
          "Data",
          "The word. With the name of the input it goes to, they connect by themselves"
        )}
        {text(
          "valid",
          "Valid",
          "1 in the first cycle of every word. Empty: no port",
          "no port"
        )}
        {!reader.loop &&
          text(
            "done",
            "Done",
            "1 after the last word. Empty: no port",
            "no port"
          )}
        {text(
          "run",
          "Run input",
          "Stops while this input is 0. Empty: no port",
          "no port"
        )}
      </Section>

      <Section title="When">
        {text(
          "from",
          "First word in cycle",
          "The reset of clk_rst_gen takes 10 cycles"
        )}
        {text("every", "A word every (cycles)", "1: a new word in every cycle")}
        <Row label="After the last word">
          <select
            value={reader.loop ? "loop" : "stop"}
            className={selectClass}
            onChange={(event) => set({ loop: event.target.value === "loop" })}
          >
            <option value="stop">Stop</option>
            <option value="loop">Start over</option>
          </select>
        </Row>
      </Section>

      <Pauses
        pauses={reader.pauses}
        errors={errors}
        onChange={(pauses) => set({ pauses })}
      />
    </>
  )
}

function Pauses({
  pauses,
  errors,
  onChange,
}: {
  pauses: Pause[]
  errors: Record<string, string>
  onChange: (pauses: Pause[]) => void
}) {
  function add() {
    // After the one before it, a bit later.
    const last = pauses.at(-1)
    const end = Number(last?.resume) || Number(last?.stop) || 10
    onChange([
      ...pauses,
      last?.by === "address"
        ? {
            by: "address",
            stop: String(Number(last.stop) + 1 || 1),
            resume: "10",
          }
        : { by: "cycle", stop: String(end + 10), resume: String(end + 20) },
    ])
  }
  return (
    <Section title="Stop and continue">
      {pauses.length > 0 && (
        <div className="divide-y rounded-lg border">
          {pauses.map((pause, index) => {
            const error = errors[`pause ${index}`]
            const set = (changes: Partial<Pause>) =>
              onChange(pauses.with(index, { ...pause, ...changes } as Pause))
            const isCycle = pause.by === "cycle"
            return (
              <div key={index} className="grid gap-1.5 px-3 py-2">
                <div className="flex items-center gap-1">
                  <select
                    value={pause.by}
                    aria-label="What it stops at"
                    className={cn(selectClass, "flex-1")}
                    onChange={(event) =>
                      onChange(
                        pauses.with(
                          index,
                          event.target.value === "cycle"
                            ? { by: "cycle", stop: "20", resume: "30" }
                            : { by: "address", stop: "3", resume: "10" }
                        )
                      )
                    }
                  >
                    <option value="cycle">Stop at a cycle</option>
                    <option value="address">Stop after an address</option>
                  </select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    title="Remove"
                    className="-mr-1 text-muted-foreground"
                    onClick={() => onChange(pauses.toSpliced(index, 1))}
                  >
                    <XIcon />
                    <span className="sr-only">Remove this stop</span>
                  </Button>
                </div>
                <Row label={isCycle ? "Stop in cycle" : "Stop after address"}>
                  <Text
                    value={pause.stop}
                    isValid={!error}
                    onChange={(stop) => set({ stop })}
                  />
                </Row>
                <Row
                  label={
                    isCycle ? "Continue in cycle" : "Continue after (cycles)"
                  }
                  title="Empty: never"
                  error={error}
                >
                  <Text
                    value={pause.resume}
                    placeholder="never"
                    isValid={!error}
                    onChange={(resume) => set({ resume })}
                  />
                </Row>
              </div>
            )
          })}
        </div>
      )}
      <Button
        type="button"
        variant="outline"
        size="xs"
        className="justify-self-start"
        onClick={add}
      >
        <PlusIcon />
        Add a Stop
      </Button>
    </Section>
  )
}

function StreamerFields({
  streamer,
  info,
  errors,
  onChange,
}: {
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
