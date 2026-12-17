import { promises as fs } from "node:fs"
import path from "node:path"

import { isEditable } from "../src/lib/project/files.ts"
import {
  kindOfColor,
  noteKinds,
  type LineNote,
} from "../src/lib/notes/note-places.ts"
import { UserError, nodesIn, regularFile, resolveInRoot } from "./shared.ts"

// Line notes are kept next to the code instead of in it: the notes of rtl/fifo.v
// are in notes/rtl/fifo.v.json.

export const NOTES = "notes"

// A note from before there were kinds.
function withKind(value: unknown) {
  const note = value as { kind?: unknown; color?: unknown } | null
  if (!note || typeof note !== "object" || note.kind) return value
  const { color, ...rest } = note
  return { ...rest, kind: kindOfColor[String(color)] }
}

function isNote(value: unknown): value is LineNote {
  const note = value as LineNote
  return (
    !!note &&
    typeof note === "object" &&
    [note.id, note.text, note.before, note.after].every(
      (item) => typeof item === "string"
    ) &&
    !!note.id &&
    [note.createdAt, note.updatedAt].every(
      (item) => typeof item === "string"
    ) &&
    noteKinds.includes(note.kind) &&
    Number.isInteger(note.from) &&
    Number.isInteger(note.to) &&
    note.from >= 1 &&
    note.to >= note.from &&
    Array.isArray(note.code) &&
    note.code.length > 0 &&
    note.code.every((line) => typeof line === "string")
  )
}

// Throws when the file was changed into something else, so that it's never
// overwritten.
async function readNotes(target: string, relative: string) {
  if (!(await regularFile(target, relative))) return []
  let notes: unknown
  try {
    notes = JSON.parse(await fs.readFile(target, "utf8")).notes
    if (Array.isArray(notes)) notes = notes.map(withKind)
  } catch {
    // Reported below.
  }
  if (!Array.isArray(notes) || !notes.every(isNote)) {
    throw new UserError(`${relative} doesn't contain line notes anymore.`)
  }
  return notes
}

export async function listNotes(root: string) {
  const files: Record<string, LineNote[]> = {}
  const unreadable: string[] = []
  for (const { path: relative, folder } of await nodesIn(root, NOTES)) {
    if (folder || !relative.endsWith(".json")) continue
    const source = relative.slice(NOTES.length + 1, -".json".length)
    try {
      files[source] = await readNotes(path.join(root, relative), relative)
    } catch (error) {
      if (!(error instanceof UserError)) throw error
      unreadable.push(relative)
    }
  }
  return { files, unreadable }
}

// One change after another, because each reads the file and writes it again.
let queue: Promise<unknown> = Promise.resolve()

// Only touches the given notes, so that two open tabs keep each other's notes.
export function changeNotes(
  root: string,
  source: string,
  changed: unknown,
  deleted: unknown
) {
  const result = queue.then(async () => {
    const { relative: file } = await resolveInRoot(root, source)
    if (!isEditable(path.posix.dirname(file))) {
      throw new UserError("Only files in rtl or tb can have notes.")
    }
    if (!Array.isArray(changed) || !changed.every(isNote)) {
      throw new UserError("Invalid notes.")
    }
    if (!Array.isArray(deleted)) throw new UserError("Invalid notes.")

    const { target, relative } = await resolveInRoot(
      root,
      `${NOTES}/${file}.json`
    )
    const notes = new Map(
      (await readNotes(target, relative)).map((note) => [note.id, note])
    )
    for (const note of changed) notes.set(note.id, note)
    for (const id of deleted) notes.delete(id)

    if (!notes.size) {
      await fs.rm(target, { force: true })
      return {}
    }
    const sorted = [...notes.values()].sort((a, b) => a.from - b.from)
    await fs.mkdir(path.dirname(target), { recursive: true })
    // Complete before it replaces the old one.
    const unfinished = `${target}.unfinished`
    await fs.writeFile(
      unfinished,
      JSON.stringify({ notes: sorted }, null, 2) + "\n"
    )
    await fs.rename(unfinished, target)
    return {}
  })
  queue = result.catch(() => {})
  return result
}
