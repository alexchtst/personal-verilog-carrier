import { useParams } from "@tanstack/react-router"

import { entryPath, useEntries } from "@/lib/project/entries"

// The project that the current URL points at. `entry` is undefined for unknown ids.
export function useCurrentEntry() {
  const { id } = useParams({ strict: false })
  const projects = useEntries()
  if (!id) return null

  const entry = projects.find((item) => item.id === id)
  return { entry, name: entry?.name ?? `Project ${id}`, path: entryPath(id) }
}
