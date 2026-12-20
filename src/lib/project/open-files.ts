import { useSyncExternalStore } from "react"
import type { EditorState, StateEffect, Text } from "@codemirror/state"

import { createEditorState } from "@/lib/project/codemirror"
import { isIn } from "@/lib/project/files"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import { savePlaces } from "@/lib/notes/line-notes"

// The files open in the editor, per root folder. Kept outside the page so that
// unsaved changes survive visiting another page.
export type OpenFile = {
  path: string
  state: EditorState // text, cursor and undo history
  loadId: number // changes when the text is loaded from disk again
  savedDoc: Text
  version: string // what the file on disk contained when opened or saved
  lineBreak: string
  scroll?: StateEffect<unknown>
  line?: number // to show once it's open
  saving?: boolean
  conflict?: boolean // the file on disk was changed by something else
  error?: string
}
type Workspace = { files: OpenFile[]; active?: string; error?: string }

const empty: Workspace = { files: [] }
let workspaces: Record<string, Workspace> = {}
let nextLoadId = 1
// The file clicked last, so that a slower one doesn't take over when it loads.
let requested = ""
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function update(root: string, changes: Partial<Workspace>) {
  workspaces = {
    ...workspaces,
    [root]: { ...(workspaces[root] ?? empty), ...changes },
  }
  listeners.forEach((listener) => listener())
}

function find(root: string, path: string) {
  return workspaces[root]?.files.find((file) => file.path === path)
}

function updateFile(root: string, path: string, changes: Partial<OpenFile>) {
  const files = workspaces[root]?.files
  if (!files) return
  update(root, {
    files: files.map((file) =>
      file.path === path ? { ...file, ...changes } : file
    ),
  })
}

export function isUnsaved(file: OpenFile) {
  return !file.state.doc.eq(file.savedDoc)
}

async function load(
  root: string,
  path: string,
  isNew = false
): Promise<OpenFile> {
  const { content, version } = await filesApi.read(root, path)
  const state = createEditorState(
    root,
    path,
    content,
    (state) => updateFile(root, path, { state }),
    isNew
  )
  return {
    path,
    state,
    loadId: nextLoadId++,
    savedDoc: state.doc,
    version,
    // The editor uses \n, saving puts the file's own line breaks back.
    lineBreak: content.includes("\r\n") ? "\r\n" : "\n",
  }
}

// A new file starts with the cursor in its empty port list.
export async function openFile(root: string, path: string, isNew = false) {
  requested = path
  if (!find(root, path)) {
    try {
      const file = await load(root, path, isNew)
      // Clicking twice loads twice, but must add it only once.
      if (!find(root, path)) {
        update(root, { files: [...(workspaces[root]?.files ?? []), file] })
      }
    } catch (reason) {
      if (requested === path) update(root, { error: errorMessage(reason) })
      return
    }
  }
  if (requested === path) update(root, { active: path, error: undefined })
}

export async function openFileAt(root: string, path: string, line: number) {
  await openFile(root, path)
  setLine(root, path, line)
}
export const setLine = (root: string, path: string, line?: number) =>
  updateFile(root, path, { line })

// Drops the changes made in the editor.
export async function reloadFile(root: string, path: string) {
  try {
    const file = await load(root, path)
    updateFile(root, path, {
      conflict: false,
      error: undefined,
      scroll: undefined,
      ...file,
    })
  } catch (reason) {
    updateFile(root, path, { error: errorMessage(reason) })
  }
}

// After the file on disk was replaced. Unsaved changes stay, and saving them
// will report the conflict.
export async function refreshFile(root: string, path: string) {
  const file = find(root, path)
  if (file && !isUnsaved(file)) await reloadFile(root, path)
}

// Returns whether the file was saved.
const savedListeners = new Set<(root: string, path: string) => void>()

// For the editor's effect when a file is saved. Returns how to stop.
export function onFileSaved(listener: (root: string, path: string) => void) {
  savedListeners.add(listener)
  return () => {
    savedListeners.delete(listener)
  }
}

export async function saveFile(root: string, path: string, overwrite = false) {
  const file = find(root, path)
  if (!file || file.saving) return false
  const { doc } = file.state
  updateFile(root, path, { saving: true, error: undefined })
  try {
    const result = await filesApi.save(
      root,
      path,
      doc.sliceString(0, doc.length, file.lineBreak),
      overwrite ? undefined : file.version
    )
    if (result.conflict) {
      updateFile(root, path, { saving: false, conflict: true })
      return false
    }
    updateFile(root, path, {
      saving: false,
      conflict: false,
      savedDoc: doc,
      version: result.version,
    })
    savePlaces(root, path, file.state)
    savedListeners.forEach((listener) => listener(root, path))
    return true
  } catch (reason) {
    updateFile(root, path, { saving: false, error: errorMessage(reason) })
    return false
  }
}

// Returns the files that couldn't be saved.
export async function saveAllFiles(root: string) {
  const failed: string[] = []
  for (const file of workspaces[root]?.files ?? []) {
    if (isUnsaved(file) && !(await saveFile(root, file.path))) {
      failed.push(file.path)
    }
  }
  return failed
}

export function closeFile(root: string, path: string) {
  const { files, active } = workspaces[root] ?? empty
  const index = files.findIndex((file) => file.path === path)
  if (index === -1) return
  const rest = files.filter((file) => file.path !== path)
  update(root, {
    files: rest,
    active: active === path ? (rest[index] ?? rest[index - 1])?.path : active,
  })
}

// For a file that is taken off the project but stays on disk.
export function closeSavedFile(root: string, path: string) {
  const file = find(root, path)
  if (file && !isUnsaved(file)) closeFile(root, path)
}

// After a folder was deleted.
export function closeFolderFiles(root: string, folder: string) {
  const files = workspaces[root]?.files ?? []
  for (const { path } of files) {
    if (isIn(path, folder)) closeFile(root, path)
  }
}

export function closeAllFiles(root: string) {
  update(root, { files: [], active: undefined, error: undefined })
}

export function setScroll(
  root: string,
  path: string,
  scroll: StateEffect<unknown>
) {
  updateFile(root, path, { scroll })
}

export function useOpenFiles(root?: string) {
  return useSyncExternalStore(
    subscribe,
    () => (root && workspaces[root]) || empty
  )
}

export function useHasUnsaved(root?: string) {
  return useOpenFiles(root).files.some(isUnsaved)
}

window.addEventListener("beforeunload", (event) => {
  const unsaved = Object.values(workspaces).some(({ files }) =>
    files.some(isUnsaved)
  )
  if (unsaved) event.preventDefault()
})
