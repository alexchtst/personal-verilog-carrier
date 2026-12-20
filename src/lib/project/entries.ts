import { useSyncExternalStore } from "react"

import { isIn, type FileNode } from "@/lib/project/files"
import { today } from "@/lib/scheduling/plan"

// Projects and technical docs added by the user, saved in this browser's localStorage.
export type EntryKind = "projects" | "docs"
export type Entry = {
  id: string
  name: string
  priority?: boolean
  done?: boolean // projects only
  doneAt?: string // the day, as 2026-12-16
  // Full path of the folder this app created the project in, or of the folder with
  // the Markdown files of a doc.
  // Not named "root", which older data used for folders with the user's own files.
  rootFolder?: string
  files?: FileNode[] // projects only, the files shown from the root folder
  headers?: string[] // projects only, the .vh files that every module includes
  project?: string // docs only, the id of the project with the modules
}
type Entries = Record<EntryKind, Entry[]>

export const MAX_PRIORITIES = 4
export const MAX_ONGOING_PROJECTS = 5

const STORAGE_KEY = "entries"

function load(): Entries {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")
    return { projects: saved.projects ?? [], docs: saved.docs ?? [] }
  } catch {
    return { projects: [], docs: [] }
  }
}

export function entryPath(kind: EntryKind, id: string) {
  return kind === "projects" ? `/project/${id}` : `/docs-${id}`
}

let entries = load()
const listeners = new Set<() => void>()

function notify() {
  listeners.forEach((listener) => listener())
}

// Keep other open tabs in sync.
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY || event.key === null) {
    entries = load()
    notify()
  }
})

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// Doc ids: "AXI4 Protocol" -> "axi4-protocol", with -2, -3, ... when the id is taken.
function createId(name: string, taken: Entry[]) {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "untitled"
  let id = base
  for (let n = 2; taken.some((entry) => entry.id === id); n++) {
    id = `${base}-${n}`
  }
  return id
}

function save(kind: EntryKind, list: Entry[]) {
  entries = { ...entries, [kind]: list }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
  notify()
}

function update(kind: EntryKind, id: string, changes: Partial<Entry>) {
  save(
    kind,
    entries[kind].map((entry) =>
      entry.id === id ? { ...entry, ...changes } : entry
    )
  )
}

function projectsFull() {
  const ongoing = entries.projects.filter((project) => !project.done)
  return ongoing.length >= MAX_ONGOING_PROJECTS
}

function prioritiesFull() {
  const flagged = [...entries.projects, ...entries.docs].filter(
    (entry) => entry.priority
  )
  return flagged.length >= MAX_PRIORITIES
}

// A project's name is also its URL (/project/<name>), so it must be URL-safe and unique.
export function projectNameError(name: string, projects: Entry[]) {
  if (!/^[a-z0-9_-]+$/i.test(name)) {
    return "Use only letters, numbers, - and _ (no spaces)."
  }
  if (projects.some(({ id }) => id.toLowerCase() === name.toLowerCase())) {
    return "A project with this name already exists."
  }
}

// Returns undefined when a project's name is invalid or the ongoing limit is reached.
export function addEntry(kind: EntryKind, name: string): Entry | undefined {
  if (
    kind === "projects" &&
    (projectsFull() || projectNameError(name, entries.projects))
  ) {
    return
  }
  const id = kind === "projects" ? name : createId(name, entries.docs)
  const entry = { id, name }
  save(kind, [...entries[kind], entry])
  return entry
}

export function setPriority(kind: EntryKind, id: string, priority: boolean) {
  if (priority && prioritiesFull()) return
  update(kind, id, { priority })
}

// Files belong to a root, so a new root starts with a new list.
export function setProjectRoot(
  id: string,
  rootFolder: string,
  files: FileNode[]
) {
  update("projects", id, { rootFolder, files, headers: [] })
}

export function setDocFolder(id: string, rootFolder: string) {
  update("docs", id, { rootFolder })
}

export function setDocProject(id: string, project?: string) {
  update("docs", id, { project })
}

export function addProjectFiles(id: string, nodes: FileNode[]) {
  const files = entries.projects.find((project) => project.id === id)?.files
  if (!files) return
  const added = nodes.filter(
    ({ path }) => !files.some((file) => file.path === path)
  )
  update("projects", id, { files: [...files, ...added] })
}

// The same, where only the folder of the project is known.
export function addFilesIn(root: string, nodes: FileNode[]) {
  for (const { id, rootFolder } of entries.projects) {
    if (rootFolder === root) addProjectFiles(id, nodes)
  }
}

const projectIn = (root: string) =>
  entries.projects.find(({ rootFolder }) => rootFolder === root)

export const filesIn = (root: string) => projectIn(root)?.files ?? []
export const headersOf = (root: string) => projectIn(root)?.headers ?? []

export function setProjectHeaders(id: string, headers: string[]) {
  update("projects", id, { headers })
}

// Takes a file, or a folder with everything in it, off the project's list. The
// disk isn't touched.
export function removeProjectPath(id: string, path: string) {
  const files = entries.projects.find((project) => project.id === id)?.files
  if (!files) return
  update("projects", id, {
    files: files.filter((file) => !isIn(file.path, path)),
  })
}

export function deleteEntry(kind: EntryKind, id: string) {
  save(
    kind,
    entries[kind].filter((entry) => entry.id !== id)
  )
}

// Finishing a project also frees its priority slot.
export function setProjectDone(id: string, done: boolean) {
  if (done) {
    update("projects", id, { done, doneAt: today(), priority: false })
  } else if (!projectsFull()) {
    update("projects", id, { done, doneAt: undefined })
  }
}

export function setProjectDoneAt(id: string, doneAt: string) {
  update("projects", id, { doneAt })
}

export function useEntries(kind: EntryKind) {
  return useSyncExternalStore(subscribe, () => entries[kind])
}

export function useProjectsFull() {
  return useSyncExternalStore(subscribe, projectsFull)
}

export function usePrioritiesFull() {
  return useSyncExternalStore(subscribe, prioritiesFull)
}
