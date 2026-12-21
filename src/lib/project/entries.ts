import { useSyncExternalStore } from "react"

import { isIn, type FileNode } from "@/lib/project/files"

// The projects added by the user, saved in this browser's localStorage.
export type Entry = {
  id: string
  name: string
  priority?: boolean
  done?: boolean
  doneAt?: string // the day, as 2026-12-16
  // Full path of the folder this app created the project in.
  // Not named "root", which older data used for folders with the user's own files.
  rootFolder?: string
  files?: FileNode[] // the files shown from the root folder
  headers?: string[] // the .vh files that every module includes
}

export const MAX_PRIORITIES = 4
export const MAX_ONGOING_PROJECTS = 5

const STORAGE_KEY = "entries"

function load(): Entry[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}").projects ?? []
  } catch {
    return []
  }
}

export const entryPath = (id: string) => `/project/${id}`

let entries = load()
const listeners = new Set<() => void>()

function notify() {
  listeners.forEach((listener) => listener())
}

// Keep other open tabs in sync.
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY || event.key === null) entries = load()
  if (event.key === RECENT_KEY || event.key === null) {
    recentFolders = loadRecent()
  }
  notify()
})

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function save(list: Entry[]) {
  entries = list
  let saved = {}
  try {
    // Can have more than the projects, from older versions of the app.
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")
  } catch {
    // Then it's only the projects.
  }
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ ...saved, projects: entries })
  )
  notify()
}

function update(id: string, changes: Partial<Entry>) {
  save(
    entries.map((entry) => (entry.id === id ? { ...entry, ...changes } : entry))
  )
}

function projectsFull() {
  const ongoing = entries.filter((project) => !project.done)
  return ongoing.length >= MAX_ONGOING_PROJECTS
}

function prioritiesFull() {
  return entries.filter((entry) => entry.priority).length >= MAX_PRIORITIES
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

// Returns undefined when the name is invalid or the ongoing limit is reached. The
// name is also its id.
export function addEntry(name: string): Entry | undefined {
  if (projectsFull() || projectNameError(name, entries)) return
  const entry = { id: name, name }
  save([...entries, entry])
  return entry
}

export function setPriority(id: string, priority: boolean) {
  if (priority && prioritiesFull()) return
  update(id, { priority })
}

// Files belong to a root, so a new root starts with a new list.
export function setProjectRoot(
  id: string,
  rootFolder: string,
  files: FileNode[]
) {
  update(id, { rootFolder, files, headers: [] })
  rememberFolder(rootFolder)
}

// Root folders used before, the last one first, to open them again quickly.
const RECENT_KEY = "recentFolders"
const MAX_RECENT = 8

function loadRecent(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]")
    return Array.isArray(list) ? list.map(String) : []
  } catch {
    return []
  }
}

let recentFolders = loadRecent()

function rememberFolder(folder: string) {
  recentFolders = [
    folder,
    ...recentFolders.filter((item) => item !== folder),
  ].slice(0, MAX_RECENT)
  localStorage.setItem(RECENT_KEY, JSON.stringify(recentFolders))
  notify()
}

export const useRecentFolders = () =>
  useSyncExternalStore(subscribe, () => recentFolders)

export function addProjectFiles(id: string, nodes: FileNode[]) {
  const files = entries.find((project) => project.id === id)?.files
  if (!files) return
  const added = nodes.filter(
    ({ path }) => !files.some((file) => file.path === path)
  )
  update(id, { files: [...files, ...added] })
}

// The same, where only the folder of the project is known.
export function addFilesIn(root: string, nodes: FileNode[]) {
  for (const { id, rootFolder } of entries) {
    if (rootFolder === root) addProjectFiles(id, nodes)
  }
}

const projectIn = (root: string) =>
  entries.find(({ rootFolder }) => rootFolder === root)

export const filesIn = (root: string) => projectIn(root)?.files ?? []
export const headersOf = (root: string) => projectIn(root)?.headers ?? []

export function setProjectHeaders(id: string, headers: string[]) {
  update(id, { headers })
}

// Takes a file, or a folder with everything in it, off the project's list. The
// disk isn't touched.
export function removeProjectPath(id: string, path: string) {
  const files = entries.find((project) => project.id === id)?.files
  if (!files) return
  update(id, {
    files: files.filter((file) => !isIn(file.path, path)),
  })
}

export function deleteEntry(id: string) {
  save(entries.filter((entry) => entry.id !== id))
}

function today() {
  const now = new Date()
  const part = (value: number) => String(value).padStart(2, "0")
  return `${now.getFullYear()}-${part(now.getMonth() + 1)}-${part(now.getDate())}`
}

// Finishing a project also frees its priority slot.
export function setProjectDone(id: string, done: boolean) {
  if (done) {
    update(id, { done, doneAt: today(), priority: false })
  } else if (!projectsFull()) {
    update(id, { done, doneAt: undefined })
  }
}

export function useEntries() {
  return useSyncExternalStore(subscribe, () => entries)
}

export function useProjectsFull() {
  return useSyncExternalStore(subscribe, projectsFull)
}

export function usePrioritiesFull() {
  return useSyncExternalStore(subscribe, prioritiesFull)
}
