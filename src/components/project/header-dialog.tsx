import * as React from "react"
import { FileBracesIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { GENERATED_MARK } from "@/lib/flow/flow-design"
import { isModuleFile, replaceText } from "@/lib/project/assign-headers"
import { filesIn, headersOf, setProjectHeaders } from "@/lib/project/entries"
import { isIn } from "@/lib/project/files"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import { readHeaders } from "@/lib/project/header-files"
import { includeHeaders, type Headers } from "@/lib/project/headers"
import { isUnsaved, useOpenFiles } from "@/lib/project/open-files"

type ModuleFile = {
  path: string
  content: string
  version: string
  error?: string
}
type Loaded = { headers: Headers; files: ModuleFile[] }

async function load(root: string): Promise<Loaded> {
  const headers = await readHeaders(root, true)
  const paths = filesIn(root)
    .filter(({ path, folder }) => !folder && isIn(path, "rtl"))
    .map(({ path }) => path)
    .filter(isModuleFile)
  const files = await Promise.all(
    paths.sort().map(async (path) => {
      try {
        return { path, ...(await filesApi.read(root, path)) }
      } catch (reason) {
        const error = errorMessage(reason)
        return { path, content: "", version: "", error }
      }
    })
  )
  return { headers, files }
}

// Marks the headers in rtl and puts them in every module there.
export function HeaderButton({
  root,
  projectId,
  className,
}: {
  root: string
  projectId: string
  className: string
}) {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <button
        type="button"
        title="Header Files (.vh)"
        aria-label="Choose the header files of rtl"
        className={className}
        onClick={() => setOpen(true)}
      >
        <FileBracesIcon />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Header Files</DialogTitle>
            <DialogDescription>
              Marked headers are included in every module in rtl, also in the
              ones you make later, and the editor suggests their constants.
            </DialogDescription>
          </DialogHeader>
          <HeaderForm
            root={root}
            projectId={projectId}
            onClose={() => setOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}

function HeaderForm({
  root,
  projectId,
  onClose,
}: {
  root: string
  projectId: string
  onClose: () => void
}) {
  const open = useOpenFiles(root).files
  const [loaded, setLoaded] = React.useState<Loaded>()
  const [marked, setMarked] = React.useState(() => headersOf(root))
  const [skipped, setSkipped] = React.useState<string[]>([])
  const [error, setError] = React.useState("")
  const [pending, setPending] = React.useState(false)

  React.useEffect(() => {
    let isCurrent = true
    load(root).then(
      (result) => isCurrent && setLoaded(result),
      (reason) => isCurrent && setError(errorMessage(reason))
    )
    return () => {
      isCurrent = false
    }
  }, [root])

  const headers = [...(loaded?.headers.values() ?? [])].filter(({ path }) =>
    isIn(path, "rtl")
  )
  const names = headers
    .filter(({ path }) => marked.includes(path))
    .map(({ name }) => name)

  const plans = (loaded?.files ?? []).map((file) => {
    const plan = includeHeaders(file.content, names, loaded!.headers)
    const unsaved = open.some(
      (item) => item.path === file.path && isUnsaved(item)
    )
    let problem = file.error
    if (file.content.startsWith(GENERATED_MARK)) {
      problem ??= "Made by the Flow Generator, so it stays as it is."
    } else if (unsaved && (plan.added.length || plan.moved.length)) {
      problem ??= "It has unsaved changes. Save it first."
    }
    return {
      ...file,
      ...plan,
      problems: problem ? [problem] : plan.problems,
      canChange: !problem && plan.added.length + plan.moved.length > 0,
    }
  })
  const chosen = plans.filter(
    ({ path, canChange }) => canChange && !skipped.includes(path)
  )

  const toggle = (list: string[], item: string) =>
    list.includes(item)
      ? list.filter((other) => other !== item)
      : [...list, item]

  async function handleSave() {
    setPending(true)
    setError("")
    const failed: string[] = []
    setProjectHeaders(
      projectId,
      headers.map(({ path }) => path).filter((path) => marked.includes(path))
    )
    for (const { path, text, version } of chosen) {
      try {
        if (!(await replaceText(root, path, text, version))) {
          failed.push(`${path} was changed in the meantime.`)
        }
      } catch (reason) {
        failed.push(`${path}: ${errorMessage(reason)}`)
      }
    }
    if (!failed.length) return onClose()
    setError(`${failed.join(" ")} The rest is saved.`)
    setLoaded(await load(root))
    setPending(false)
  }

  if (!loaded) {
    return (
      <p
        role={error ? "alert" : "status"}
        className="text-sm text-muted-foreground"
      >
        {error || "Reading the files…"}
      </p>
    )
  }
  if (!headers.length) {
    return (
      <p className="text-sm text-muted-foreground">
        There are no .vh files in rtl yet. Make one with New File, for example
        constants.vh, or add one that you already have.
      </p>
    )
  }
  return (
    <>
      <div className="grid min-w-0 gap-4 text-sm">
        <div className="grid gap-2">
          {headers.map(({ path, constants, macros, guarded }) => (
            <label
              key={path}
              className="flex items-start gap-3 rounded-lg border p-3 has-checked:border-foreground/40 has-checked:bg-muted/50"
            >
              <input
                type="checkbox"
                checked={marked.includes(path)}
                className="mt-0.5 size-4 shrink-0 accent-foreground"
                onChange={() => setMarked(toggle(marked, path))}
              />
              <span className="grid min-w-0 gap-0.5">
                <span className="font-medium wrap-anywhere">{path}</span>
                <span className="text-xs text-muted-foreground">
                  {[
                    constants.length && `${constants.length} constants`,
                    macros.length && `${macros.length} macros`,
                  ]
                    .filter(Boolean)
                    .join(", ") || "Nothing is declared in it yet"}
                </span>
                {guarded && constants.length > 0 && (
                  <span className="text-xs text-destructive">
                    Only the first module gets its constants, because of the
                    `ifndef around them. Remove the `ifndef, `define and `endif.
                  </span>
                )}
              </span>
            </label>
          ))}
        </div>
        {names.length > 0 && (
          <div className="grid min-w-0 gap-2">
            <p>Modules in rtl</p>
            <ul className="max-h-56 overflow-y-auto rounded-lg border px-3 py-2 text-xs">
              {plans.map(({ path, added, moved, problems, canChange }) => (
                <li key={path} className="py-1">
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={
                        canChange ? !skipped.includes(path) : !problems.length
                      }
                      disabled={!canChange}
                      className="size-4 shrink-0 accent-foreground"
                      onChange={() => setSkipped(toggle(skipped, path))}
                    />
                    <span className="min-w-0 wrap-anywhere">
                      {path}{" "}
                      <span className="text-muted-foreground">
                        {[
                          canChange &&
                            added.length > 0 &&
                            `+ ${added.join(", ")}`,
                          canChange &&
                            moved.length > 0 &&
                            `${moved.join(", ")} moves into the module`,
                          ...problems,
                          !canChange && !problems.length && "has it already",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
              {plans.length === 0 && (
                <li className="text-muted-foreground">
                  There are no modules yet.
                </li>
              )}
            </ul>
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs wrap-anywhere text-destructive">
            {error}
          </p>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={pending} onClick={handleSave}>
          {chosen.length
            ? `Save and Change ${chosen.length} ${chosen.length === 1 ? "File" : "Files"}`
            : "Save"}
        </Button>
      </DialogFooter>
    </>
  )
}
