import { useCurrentEntry } from "@/hooks/use-current-entry"

export function NotesPage() {
  const current = useCurrentEntry()

  return (
    <div className="grid gap-1">
      <h1 className="text-2xl font-semibold">Notes and Schedule</h1>
      <p className="text-muted-foreground wrap-anywhere">{current?.name}</p>
    </div>
  )
}
