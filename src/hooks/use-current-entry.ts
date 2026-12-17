import { useParams } from "@tanstack/react-router"

import { entryPath, useEntries, type EntryKind } from "@/lib/project/entries"

// The project or doc that the current URL points at. `entry` is undefined for unknown ids.
export function useCurrentEntry() {
  const { id: projectId, docId } = useParams({ strict: false })
  const projects = useEntries("projects")
  const docs = useEntries("docs")

  const id = projectId ?? docId
  if (!id) return null

  const kind: EntryKind = projectId ? "projects" : "docs"
  const entry = (projectId ? projects : docs).find((item) => item.id === id)
  const fallback = projectId ? `Project ${id}` : `Doc ${id}`
  return { kind, entry, name: entry?.name ?? fallback, path: entryPath(kind, id) }
}
