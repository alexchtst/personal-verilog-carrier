import * as React from "react"
import { useNavigate, useParams } from "@tanstack/react-router"
import { FileTextIcon, SaveIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useCurrentEntry } from "@/hooks/use-current-entry"
import { addProjectFiles, entryPath } from "@/lib/project/entries"
import { memoryFolders, nameError, withoutMemoryExtension } from "@/lib/project/files"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import {
  createMemory,
  defaultPattern,
  defaultValues,
  findPattern,
  type Memory,
  type Pattern,
  type Radix,
} from "@/lib/memory/memory-patterns"
import { createReport } from "@/lib/memory/memory-report"
import { openFile, refreshFile } from "@/lib/project/open-files"
import { NotFoundPage } from "@/pages/not-found-page"

const PREVIEW_WORDS = 256

export function MemoryGeneratorPage() {
  const current = useCurrentEntry()
  const { pattern: patternId = defaultPattern.id } = useParams({
    strict: false,
  })
  const pattern = findPattern(patternId)?.pattern
  if (!current?.entry || !pattern) return <NotFoundPage />

  const { id, rootFolder } = current.entry
  if (!rootFolder) {
    return (
      <p className="text-sm text-muted-foreground">
        Set a root project first, under Options on the project's page.
      </p>
    )
  }
  return (
    <MemoryGenerator
      key={id}
      projectId={id}
      root={rootFolder}
      pattern={pattern}
    />
  )
}

type Extension = "mem" | "md"
type Result =
  | { status: "saved"; path: string; warning?: string }
  | { status: "exists"; path: string; extension: Extension }
  | { status: "failed"; error: string }

// Stays mounted when another pattern is chosen, so the size and target are kept.
function MemoryGenerator({
  projectId,
  root,
  pattern,
}: {
  projectId: string
  root: string
  pattern: Pattern
}) {
  const navigate = useNavigate()
  const [width, setWidth] = React.useState("8")
  const [depth, setDepth] = React.useState("256")
  const [radix, setRadix] = React.useState<Radix>("hex")
  const [folder, setFolder] = React.useState(memoryFolders[0])
  // Undefined until it's typed: the file is then named after the pattern.
  const [typedName, setTypedName] = React.useState<string>()
  const [allValues, setAllValues] = React.useState<
    Record<string, Record<string, string>>
  >({})
  // Belongs to the settings it was saved with, so any change clears it.
  const [result, setResult] = React.useState<Result>()
  const [saving, setSaving] = React.useState(false)
  const [shownPattern, setShownPattern] = React.useState(pattern)
  if (shownPattern !== pattern) {
    setShownPattern(pattern)
    setResult(undefined)
  }

  const values = { ...defaultValues(pattern), ...allValues[pattern.id] }
  const name = withoutMemoryExtension((typedName ?? pattern.id).trim())
  const memPath = `${folder}/${name || "name"}.mem`

  let memory: Memory | undefined
  let preview: string[] = []
  let error = ""
  try {
    const created = createMemory(pattern, values, width, depth, radix)
    preview = created.words(PREVIEW_WORDS).map(created.format)
    memory = created
  } catch (reason) {
    error = errorMessage(reason)
  }
  const fileError = name ? nameError(name) : "Enter a file name."

  function change(setValue: (value: string) => void) {
    return (value: string) => {
      setResult(undefined)
      setValue(value)
    }
  }

  async function handleSave(extension: Extension, overwrite: boolean) {
    if (!memory) return
    setSaving(true)
    try {
      const memContent = memory.words().map(memory.format).join("\n") + "\n"
      const saved = await filesApi.saveMemory(
        root,
        folder,
        `${name}.${extension}`,
        extension === "mem"
          ? memContent
          : createReport(memPath, pattern, values, memory),
        overwrite
      )
      if (saved.exists) {
        setResult({ status: "exists", path: saved.path, extension })
      } else {
        addProjectFiles(projectId, [{ path: saved.path }])
        refreshFile(root, saved.path)
        // A report about other contents than the .mem file would mislead.
        const matches =
          extension === "mem" ||
          (await filesApi.read(root, memPath).then(
            ({ content }) => content === memContent,
            () => false
          ))
        setResult({
          status: "saved",
          path: saved.path,
          warning: matches
            ? undefined
            : `${memPath} doesn't exist yet or was made with other settings. Generate it too, so that it matches this report.`,
        })
      }
    } catch (reason) {
      setResult({ status: "failed", error: errorMessage(reason) })
    }
    setSaving(false)
  }

  async function handleOpen(saved: string) {
    await navigate({ to: entryPath("projects", projectId) })
    openFile(root, saved)
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <form
        className="grid min-w-0 gap-6 rounded-xl border p-6"
        onSubmit={(event) => {
          event.preventDefault()
          handleSave("mem", false)
        }}
      >
        <div className="grid gap-1">
          <h1 className="text-lg font-medium">{pattern.name}</h1>
          <p className="text-sm text-muted-foreground">{pattern.description}</p>
        </div>

        {pattern.fields.length > 0 && (
          <Group title="Pattern">
            {pattern.fields.map(({ key, label, hint, options, multiline }) => (
              <Field
                key={`${pattern.id}.${key}`}
                label={label}
                hint={hint}
                options={options}
                multiline={multiline}
                value={values[key]}
                onChange={change((value) =>
                  setAllValues({
                    ...allValues,
                    [pattern.id]: { ...values, [key]: value },
                  })
                )}
              />
            ))}
          </Group>
        )}

        <Group title="Memory">
          <div className="grid grid-cols-2 gap-4">
            <Field
              label="Width (bits)"
              value={width}
              onChange={change(setWidth)}
            />
            <Field
              label="Depth (words)"
              value={depth}
              onChange={change(setDepth)}
            />
          </div>
          <Field
            label="Written as"
            options={[
              { value: "hex", label: "Hexadecimal ($readmemh)" },
              { value: "binary", label: "Binary ($readmemb)" },
            ]}
            value={radix}
            onChange={change((value) => setRadix(value as Radix))}
          />
        </Group>

        <Group title="Save to">
          <Field
            label="Folder"
            options={memoryFolders.map((value) => ({ value, label: value }))}
            value={folder}
            onChange={change(setFolder)}
          />
          <Field
            label="File name"
            value={typedName ?? pattern.id}
            onChange={change(setTypedName)}
            hint={`${memPath} and .md`}
            error={fileError}
          />
        </Group>

        <div className="grid gap-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <Button type="submit" disabled={!memory || !!fileError || saving}>
              <SaveIcon />
              Generate .mem
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!memory || !!fileError || saving}
              onClick={() => handleSave("md", false)}
            >
              <FileTextIcon />
              Generate .md
            </Button>
          </div>
          {result?.status === "saved" && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-2 text-sm"
            >
              <span className="mr-auto wrap-anywhere">
                Saved {result.path}.
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleOpen(result.path)}
              >
                Open File
              </Button>
              {result.warning && (
                <p className="w-full text-xs wrap-anywhere text-muted-foreground">
                  {result.warning}
                </p>
              )}
            </div>
          )}
          {result?.status === "exists" && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 text-sm text-destructive"
            >
              <span className="mr-auto wrap-anywhere">
                {result.path} already exists.
              </span>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={saving}
                onClick={() => handleSave(result.extension, true)}
              >
                Overwrite
              </Button>
            </div>
          )}
          {result?.status === "failed" && (
            <p role="alert" className="text-sm wrap-anywhere text-destructive">
              {result.error}
            </p>
          )}
        </div>
      </form>

      <section className="grid min-w-0 gap-4 rounded-xl border p-6">
        <h2 className="text-lg font-medium">Preview</h2>
        {memory ? (
          <>
            <div className="max-h-96 overflow-auto rounded-lg border">
              <table className="w-full font-mono text-xs">
                <thead className="sticky top-0 bg-muted text-left">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Address</th>
                    <th className="w-full px-3 py-1.5 font-medium">Word</th>
                    {memory.note && (
                      <th className="px-3 py-1.5 font-medium">Meaning</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {preview.map((word, address) => (
                    <tr key={address} className="border-t">
                      <td className="px-3 py-1 text-muted-foreground">
                        {address}
                      </td>
                      <td className="px-3 py-1">{word}</td>
                      {memory.note && (
                        <td className="px-3 py-1 whitespace-nowrap text-muted-foreground">
                          {memory.note(address)}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {memory.depth > PREVIEW_WORDS && (
              <p className="text-xs text-muted-foreground">
                The first {PREVIEW_WORDS} of {memory.depth} words.
              </p>
            )}
            <div className="grid min-w-0 gap-2">
              <h3 className="text-sm font-medium">Use it in Verilog</h3>
              <pre className="overflow-x-auto rounded-lg border bg-muted/50 p-3 font-mono text-xs">
                {memory.usage(memPath)}
              </pre>
              <p className="text-xs text-muted-foreground">
                The path works with make sim, which runs in the root folder.
              </p>
            </div>
          </>
        ) : (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </section>
    </div>
  )
}

function Group({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <fieldset className="grid min-w-0 gap-4">
      <legend className="mb-3 text-sm font-medium text-muted-foreground">
        {title}
      </legend>
      {children}
    </fieldset>
  )
}

function Field({
  label,
  value,
  onChange,
  options,
  multiline,
  hint,
  error,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options?: { value: string; label: string }[]
  multiline?: boolean
  hint?: string
  error?: string
}) {
  const id = React.useId()
  const note = error || hint
  const props = {
    id,
    value,
    "aria-invalid": !!error,
    "aria-describedby": note ? `${id}-note` : undefined,
  }

  return (
    <div className="grid min-w-0 content-start gap-2 text-sm">
      <label htmlFor={id}>{label}</label>
      {options ? (
        <select
          {...props}
          onChange={(event) => onChange(event.target.value)}
          className="h-8 w-full min-w-0 rounded-lg border bg-background px-2 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : multiline ? (
        <textarea
          {...props}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => onChange(event.target.value)}
          className="field-sizing-content max-h-60 min-h-16 w-full min-w-0 resize-none rounded-2xl border border-transparent bg-input/50 px-2.5 py-1.5 font-mono text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
        />
      ) : (
        <Input
          {...props}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {note && (
        <p
          id={`${id}-note`}
          className={
            error
              ? "text-xs text-destructive"
              : "text-xs wrap-anywhere text-muted-foreground"
          }
        >
          {note}
        </p>
      )}
    </div>
  )
}
