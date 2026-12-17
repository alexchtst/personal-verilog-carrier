import * as React from "react"

import type { LineNote } from "@/lib/notes/note-places"
import { useEntries, type Entry } from "@/lib/project/entries"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import { pathOf, nameOf, type Plan, type Step } from "@/lib/scheduling/plan"
import { flushPlan } from "@/lib/scheduling/plan-store"

// The notes and the plans of all projects, for the pages that aren't about one
// project: Home, Important Notes, Done Evaluation and PDSE.

export type ProjectNote = {
  project: string
  root: string
  path: string
  note: LineNote
}

export type ProjectOverview = {
  project: Entry
  notes: ProjectNote[]
  plan?: Plan
  errors: string[]
}

async function readProject(project: Entry): Promise<ProjectOverview> {
  const { id, rootFolder: root } = project
  if (!root) return { project, notes: [], errors: [] }
  const [notes, plan] = await Promise.allSettled([
    filesApi.notes(root),
    filesApi.plan(root),
  ])
  const errors = [notes, plan].flatMap((result) =>
    result.status === "rejected" ? [errorMessage(result.reason)] : []
  )
  if (notes.status === "fulfilled" && notes.value.unreadable.length) {
    errors.push(`Couldn't read ${notes.value.unreadable.join(", ")}.`)
  }
  const files = notes.status === "fulfilled" ? notes.value.files : {}
  return {
    project,
    notes: Object.entries(files).flatMap(([path, list]) =>
      list.map((note) => ({ project: id, root, path, note }))
    ),
    plan: plan.status === "fulfilled" ? plan.value.plan : undefined,
    // Without its folder, both fail for the same reason.
    errors: [...new Set(errors)].map((error) => `${id}: ${error}`),
  }
}

// Undefined while it's loading.
export function useOverview() {
  const projects = useEntries("projects")
  const [found, setFound] = React.useState<ProjectOverview[]>()

  React.useEffect(() => {
    let isCurrent = true
    // First what was changed in a plan just before coming here.
    flushPlan()
      .then(() => Promise.all(projects.map(readProject)))
      .then((result) => isCurrent && setFound(result))
    return () => {
      isCurrent = false
    }
  }, [projects])

  return found
}

// The workflow that a step is in, with the ones around it.
export function placeOfStep(plan: Plan, step: Step) {
  const workflow = plan.workflows.find(({ id }) => id === step.workflow)
  if (!workflow) return ""
  return pathOf(plan, workflow)
    .map((item) => nameOf(plan, item))
    .join(" / ")
}
