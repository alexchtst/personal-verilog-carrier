import * as React from "react"
import { Link, useParams } from "@tanstack/react-router"
import {
  CircleCheckIcon,
  CircleDashedIcon,
  EyeIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react"

import { DeleteDocDialog } from "@/components/docs/doc-dialogs"
import { DocForm } from "@/components/docs/doc-form"
import { DocView } from "@/components/docs/doc-view"
import { Button } from "@/components/ui/button"
import { useCurrentEntry } from "@/hooks/use-current-entry"
import { missingParts } from "@/lib/docs/doc"
import {
  changeDoc,
  flushDocs,
  openDocs,
  reloadDoc,
  useDocs,
  type DocFile,
} from "@/lib/docs/doc-store"
import { loadProject, useFlow } from "@/lib/flow/flow-store"
import { useEntries, type Entry } from "@/lib/project/entries"
import { NotFoundPage } from "@/pages/not-found-page"

// Technical documentation: every module with the problem it solves, how it works and
// how it's tested. The sidebar lists the modules.
export function DocPage() {
  const current = useCurrentEntry()
  if (!current?.entry) return <NotFoundPage />
  const { entry } = current
  if (!entry.rootFolder) {
    return (
      <Message title={entry.name}>
        Choose where to keep it with Set Folder in the sidebar. Every module
        becomes a Markdown file there.
      </Message>
    )
  }
  return <Docs key={entry.rootFolder} entry={entry} root={entry.rootFolder} />
}

function Message({
  title,
  isError = false,
  children,
}: {
  title: string
  isError?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="mx-auto grid w-full max-w-4xl gap-1 pt-4">
      <h1 className="text-lg font-medium wrap-anywhere">{title}</h1>
      <p
        role={isError ? "alert" : undefined}
        className={`text-sm wrap-anywhere ${isError ? "text-destructive" : "text-muted-foreground"}`}
      >
        {children}
      </p>
    </div>
  )
}

function Docs({ entry, root }: { entry: Entry; root: string }) {
  const { module: open } = useParams({ strict: false })
  const state = useDocs()
  const projectRoot = useEntries("projects").find(
    ({ id }) => id === entry.project
  )?.rootFolder

  React.useEffect(() => {
    openDocs(root)
    return () => {
      flushDocs()
    }
  }, [root])
  // For the ports and the code of the modules.
  React.useEffect(() => {
    if (projectRoot) loadProject(projectRoot)
  }, [projectRoot])

  const files = state.root === root ? state.files : undefined
  if (!files) {
    const error = state.root === root ? state.error : undefined
    return (
      <Message title={entry.name} isError={!!error}>
        {error ?? "Loading…"}
      </Message>
    )
  }
  if (!open)
    return <Overview entry={entry} files={files} others={state.others} />
  const file = files.find(({ name }) => name === open)
  if (!file) {
    return (
      <Message title={open}>
        There is no {open}.md with documentation in {root}.
      </Message>
    )
  }
  return (
    <Module
      key={open}
      entry={entry}
      root={root}
      projectRoot={projectRoot}
      file={file}
    />
  )
}

const parts = ["Problem", "Works", "Test"]

function Overview({
  entry,
  files,
  others,
}: {
  entry: Entry
  files: DocFile[]
  others: string[]
}) {
  const complete = files.filter(({ doc }) => !missingParts(doc).length).length
  return (
    <div className="mx-auto grid w-full max-w-4xl gap-6 pt-4">
      <div className="grid gap-1">
        <h1 className="text-lg font-medium wrap-anywhere">{entry.name}</h1>
        <p className="text-sm text-muted-foreground">
          {files.length
            ? `${complete} of ${files.length} modules are complete: with a problem, an idea and a test result.`
            : "No modules yet. Add one with + next to Modules in the sidebar."}
        </p>
      </div>
      {files.length > 0 && (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {files.map(({ name, doc }) => {
            const missing = missingParts(doc)
            return (
              <li key={name}>
                <Link
                  to="/docs-{$docId}/module/$module"
                  params={{ docId: entry.id, module: name }}
                  className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3 text-sm ring-ring outline-hidden ring-inset hover:bg-muted/50 focus-visible:ring-2"
                >
                  <span className="grid min-w-40 flex-1 gap-0.5">
                    <span className="truncate font-mono">{name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {doc.problem.split("\n")[0].replace(/[*`#]/g, "") ||
                        "No problem written yet"}
                    </span>
                  </span>
                  <span className="flex shrink-0 gap-3 text-xs text-muted-foreground">
                    {parts.map((part) => (
                      <span key={part} className="flex items-center gap-1">
                        {missing.includes(part) ? (
                          <CircleDashedIcon className="size-3.5" />
                        ) : (
                          <CircleCheckIcon className="size-3.5 text-green-600" />
                        )}
                        {part}
                        <span className="sr-only">
                          {missing.includes(part) ? "missing" : "written"}
                        </span>
                      </span>
                    ))}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {others.length > 0 && (
        <p className="text-xs wrap-anywhere text-muted-foreground">
          Not shown, because they have no Problem, Works and Test headings:{" "}
          {others.join(", ")}
        </p>
      )}
    </div>
  )
}

function Module({
  entry,
  root,
  projectRoot,
  file,
}: {
  entry: Entry
  root: string
  projectRoot?: string
  file: DocFile
}) {
  const { name, doc, conflict, error } = file
  const missing = missingParts(doc)
  // A new one has nothing to read.
  const [isEditing, setEditing] = React.useState(
    missing.length === parts.length
  )
  const [deleting, setDeleting] = React.useState(false)
  const flow = useFlow()
  const module =
    projectRoot && flow.root === projectRoot
      ? flow.modules.find((item) => item.name === name && !item.builtIn)
      : undefined

  return (
    <article className="mx-auto grid w-full max-w-4xl gap-4 pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto grid min-w-0 gap-1">
          <h1 className="text-lg font-medium wrap-anywhere">{doc.title}</h1>
          <p className="text-sm text-muted-foreground">
            {missing.length
              ? `Not written yet: ${missing.join(", ")}`
              : "Complete"}
            {isEditing && !conflict && !error && (
              <span className="text-xs">
                , saved automatically in {name}.md
              </span>
            )}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setEditing(!isEditing)}
        >
          {isEditing ? <EyeIcon /> : <PencilIcon />}
          {isEditing ? "Read" : "Edit"}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title={`Delete ${name}`}
          className="text-muted-foreground"
          onClick={() => setDeleting(true)}
        >
          <Trash2Icon />
          <span className="sr-only">Delete {name}</span>
        </Button>
      </div>

      {(conflict || error) && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 text-sm text-destructive"
        >
          {conflict
            ? `Not saved: ${name}.md was changed by something else.`
            : `Not saved: ${error}`}
          {conflict && (
            <Button
              size="xs"
              variant="outline"
              onClick={() => reloadDoc(root, name)}
            >
              Load the File, Without My Changes
            </Button>
          )}
        </div>
      )}

      {isEditing ? (
        <DocForm
          name={name}
          doc={doc}
          projectRoot={projectRoot}
          module={module}
          onChange={(changes) => changeDoc(name, changes)}
        />
      ) : (
        <DocView doc={doc} />
      )}
      <DeleteDocDialog
        entry={entry}
        root={root}
        name={name}
        open={deleting}
        onOpenChange={setDeleting}
      />
    </article>
  )
}
