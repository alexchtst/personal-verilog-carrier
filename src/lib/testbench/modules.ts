import { useSyncExternalStore } from "react"

import type { ModuleInfo } from "@/lib/flow/flow-design"
import { errorMessage, filesApi } from "@/lib/project/files-api"

// The modules of a project, for the tools that work outside the flow generator.

type Known = { modules: ModuleInfo[]; loading: boolean; error?: string }

const nothing: Known = { modules: [], loading: true }
let known: Record<string, Known> = {}
const running = new Map<string, Promise<ModuleInfo[]>>()
const listeners = new Set<() => void>()

function update(root: string, changes: Partial<Known>) {
  known = { ...known, [root]: { ...(known[root] ?? nothing), ...changes } }
  listeners.forEach((listener) => listener())
}

// Reads the files again. The ones from before stay until that's done.
export function loadModules(root: string) {
  let found = running.get(root)
  if (found) return found
  update(root, { loading: true, error: undefined })
  found = filesApi
    .flowModules(root)
    .then(
      ({ modules }) => {
        update(root, { modules, loading: false })
        return modules
      },
      (reason) => {
        update(root, { loading: false, error: errorMessage(reason) })
        return []
      }
    )
    .finally(() => running.delete(root))
  running.set(root, found)
  return found
}

export const knownModules = (root: string) => known[root]?.modules

export function useModules(root: string) {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => known[root] ?? nothing
  )
}
