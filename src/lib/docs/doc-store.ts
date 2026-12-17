import { useSyncExternalStore } from "react"

import { formatDoc, newDoc, parseDoc, type Doc } from "@/lib/docs/doc"
import { errorMessage, filesApi } from "@/lib/project/files-api"

// The documentation that is open: every module with its own Markdown file. Changes
// are saved by themselves.

export type DocFile = {
  name: string
  doc: Doc
  version: string // what the file contained when it was read or saved
  conflict?: boolean // it was changed by something else
  error?: string
}

type State = {
  root?: string
  files?: DocFile[]
  others: string[]
  error?: string
}

const SAVE_DELAY = 600

let state: State = { others: [] }
const changed = new Set<string>()
let timer: ReturnType<typeof setTimeout> | undefined
let saving = Promise.resolve()
const listeners = new Set<() => void>()

function update(changes: Partial<State>) {
  state = { ...state, ...changes }
  listeners.forEach((listener) => listener())
}

export function useDocs() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => state
  )
}

const findFile = (name: string) =>
  state.files?.find((file) => file.name === name)

const sorted = (files: DocFile[]) =>
  files.sort((a, b) => a.name.localeCompare(b.name))

function updateFile(name: string, changes: Partial<DocFile>) {
  update({
    files: state.files?.map((file) =>
      file.name === name ? { ...file, ...changes } : file
    ),
  })
}

async function saveFile(root: string, name: string) {
  const file = state.root === root ? findFile(name) : undefined
  if (!file || file.conflict) return
  try {
    const content = formatDoc(file.doc)
    const result = await filesApi.docSave(root, name, content, file.version)
    if (state.root !== root) return
    if (result.conflict) updateFile(name, { conflict: true })
    else updateFile(name, { version: result.version, error: undefined })
  } catch (reason) {
    if (state.root === root) updateFile(name, { error: errorMessage(reason) })
  }
}

// Saves now instead of after the delay.
export function flushDocs() {
  clearTimeout(timer)
  timer = undefined
  const { root } = state
  const names = [...changed]
  changed.clear()
  // One after the other: each one needs the version of the one before it.
  if (root) {
    for (const name of names) {
      saving = saving.then(() => saveFile(root, name))
    }
  }
  return saving
}

function toFile({
  name,
  content,
  version,
}: {
  name: string
  content: string
  version: string
}): DocFile {
  const doc = parseDoc(content) ?? newDoc(name)
  return { name, version, doc: { ...doc, title: doc.title || name } }
}

export async function openDocs(root: string) {
  await flushDocs()
  if (state.root !== root) {
    state = { others: [] }
    update({ root })
  }
  try {
    const { files, others } = await filesApi.docs(root)
    // Not over a change that was made in the meantime.
    if (state.root !== root || changed.size) return
    update({
      // What couldn't be saved is still here.
      files: sorted(
        files.map((file) => {
          const old = findFile(file.name)
          return old?.conflict || old?.error ? old : toFile(file)
        })
      ),
      others,
      error: undefined,
    })
  } catch (reason) {
    if (state.root === root) {
      update({ files: undefined, error: errorMessage(reason) })
    }
  }
}

export function changeDoc(name: string, changes: Partial<Doc>) {
  const file = findFile(name)
  if (!file) return
  updateFile(name, { doc: { ...file.doc, ...changes } })
  changed.add(name)
  clearTimeout(timer)
  timer = setTimeout(flushDocs, SAVE_DELAY)
}

// Throws when the file is already there.
export async function addDoc(root: string, name: string, doc: Doc) {
  const { version } = await filesApi
    .docSave(root, name, formatDoc(doc))
    .then((result) => {
      if (result.conflict) throw new Error(`${name}.md already exists.`)
      return result
    })
  if (state.root !== root) return
  update({ files: sorted([...(state.files ?? []), { name, doc, version }]) })
}

export async function deleteDoc(root: string, name: string) {
  changed.delete(name)
  // Otherwise a save that is still going on puts it back.
  await saving
  await filesApi.docDelete(root, name)
  if (state.root !== root) return
  update({ files: state.files?.filter((file) => file.name !== name) })
}

// Takes the file as it is on disk, without the changes made here.
export async function reloadDoc(root: string, name: string) {
  changed.delete(name)
  try {
    const { files } = await filesApi.docs(root)
    if (state.root !== root) return
    const file = files.find((item) => item.name === name)
    update({
      files: file
        ? state.files?.map((item) => (item.name === name ? toFile(file) : item))
        : state.files?.filter((item) => item.name !== name),
    })
  } catch (reason) {
    if (state.root === root) updateFile(name, { error: errorMessage(reason) })
  }
}
