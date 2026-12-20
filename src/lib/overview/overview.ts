import * as React from "react"

import type { LineNote } from "@/lib/notes/note-places"
import { useEntries, type Entry } from "@/lib/project/entries"
import { errorMessage, filesApi } from "@/lib/project/files-api"

// The notes of all projects, for the pages that aren't about one project: Home and
// Important Notes.

export type ProjectNote = {
  project: string
  root: string
  path: string
  note: LineNote
}

export type ProjectOverview = {
  project: Entry
  notes: ProjectNote[]
  errors: string[]
}

async function readProject(project: Entry): Promise<ProjectOverview> {
  const { id, rootFolder: root } = project
  if (!root) return { project, notes: [], errors: [] }
  try {
    const { files, unreadable } = await filesApi.notes(root)
    return {
      project,
      notes: Object.entries(files).flatMap(([path, list]) =>
        list.map((note) => ({ project: id, root, path, note }))
      ),
      errors: unreadable.length
        ? [`${id}: Couldn't read ${unreadable.join(", ")}.`]
        : [],
    }
  } catch (reason) {
    return { project, notes: [], errors: [`${id}: ${errorMessage(reason)}`] }
  }
}

// Undefined while it's loading.
export function useOverview() {
  const projects = useEntries()
  const [found, setFound] = React.useState<ProjectOverview[]>()

  React.useEffect(() => {
    let isCurrent = true
    Promise.all(projects.map(readProject)).then(
      (result) => isCurrent && setFound(result)
    )
    return () => {
      isCurrent = false
    }
  }, [projects])

  return found
}
