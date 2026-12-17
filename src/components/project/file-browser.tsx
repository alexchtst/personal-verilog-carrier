import * as React from "react"
import { CheckIcon, CornerLeftUpIcon, FileIcon, FolderIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { errorMessage, filesApi, type Listing } from "@/lib/project/files-api"
import { cn } from "@/lib/utils"

const rowClass =
  "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-4 [&>svg]:shrink-0"

// Browses folders on this computer. Files are only listed when `onToggleFile` is given.
export function FileBrowser({
  initialPath,
  selected = [],
  onToggleFile,
  onNavigate,
}: {
  initialPath?: string
  selected?: string[]
  onToggleFile?: (path: string) => void
  onNavigate?: (listing: Listing) => void
}) {
  const [listing, setListing] = React.useState<Listing>()
  const [value, setValue] = React.useState(initialPath ?? "")
  const [error, setError] = React.useState("")

  function show(next: Listing) {
    setListing(next)
    setValue(next.path)
    setError("")
    onNavigate?.(next)
  }

  function open(path: string) {
    filesApi.list(path).then(show, (reason) => setError(errorMessage(reason)))
  }

  const openInitial = React.useEffectEvent((isActive: () => boolean) => {
    filesApi
      .list(initialPath)
      // Falls back to the home folder when the root was moved or deleted.
      .catch((reason) => {
        if (!initialPath) throw reason
        return filesApi.list()
      })
      .then(
        (next) => isActive() && show(next),
        (reason) => isActive() && setError(errorMessage(reason))
      )
  })
  React.useEffect(() => {
    let active = true
    openInitial(() => active)
    return () => {
      active = false
    }
  }, [])

  const entries = listing?.entries.filter(
    (entry) => entry.folder || onToggleFile
  )

  return (
    <div className="grid min-w-0 gap-2">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          open(value.trim())
        }}
      >
        <Button
          type="button"
          variant="outline"
          size="icon"
          title="Parent folder"
          aria-label="Parent folder"
          disabled={!listing?.parent}
          onClick={() => listing?.parent && open(listing.parent)}
        >
          <CornerLeftUpIcon />
        </Button>
        <Input
          aria-label="Folder path"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </form>
      {error && (
        <p role="alert" className="text-xs wrap-anywhere text-destructive">
          {error}
        </p>
      )}
      <ul className="h-64 overflow-y-auto rounded-xl border p-1">
        {entries?.map((entry) => {
          const isSelected = selected.includes(entry.path)
          return (
            <li key={entry.path}>
              <button
                type="button"
                title={entry.name}
                aria-pressed={entry.folder ? undefined : isSelected}
                className={cn(rowClass, isSelected && "bg-muted font-medium")}
                onClick={() =>
                  entry.folder ? open(entry.path) : onToggleFile?.(entry.path)
                }
              >
                {entry.folder ? <FolderIcon /> : <FileIcon />}
                <span className="flex-1 truncate">{entry.name}</span>
                {isSelected && <CheckIcon />}
              </button>
            </li>
          )
        })}
        {entries?.length === 0 && (
          <li className="px-2 py-1.5 text-sm text-muted-foreground">
            {onToggleFile ? "Empty folder" : "No subfolders"}
          </li>
        )}
      </ul>
    </div>
  )
}
