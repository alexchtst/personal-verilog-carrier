import { createHash } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"

import type { FileNode } from "../src/lib/project/files.ts"

// An error whose message is meant for the user.
export class UserError extends Error {}

// Identifies the contents of a file, to notice changes.
export function versionOf(data: Buffer | string) {
  return createHash("sha256").update(data).digest("hex")
}

// A file, or a folder with everything in it. Paths are relative to the root.
// Symlinks are skipped, and something that doesn't exist gives an empty list.
export async function nodesIn(
  root: string,
  relative: string
): Promise<FileNode[]> {
  const stat = await fs.lstat(path.join(root, relative)).catch(() => null)
  if (stat?.isFile()) return [{ path: relative }]
  if (!stat?.isDirectory()) return []
  const names = (await fs.readdir(path.join(root, relative))).sort()
  const found = await Promise.all(
    names.map((name) => nodesIn(root, `${relative}/${name}`))
  )
  return [{ path: relative, folder: true }, ...found.flat()]
}

function isInside(root: string, target: string) {
  const relative = path.relative(root, target)
  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  )
}

// Path relative to the root, always with "/".
export function toRelative(root: string, target: string) {
  return path.relative(root, target).split(path.sep).join("/")
}

export async function realFolder(folder: string) {
  if (!path.isAbsolute(folder)) throw new UserError("Use a full folder path.")
  const real = await fs.realpath(folder).catch(() => {
    throw new UserError(`Folder not found: ${folder}`)
  })
  if (!(await fs.stat(real)).isDirectory()) {
    throw new UserError(`Not a folder: ${folder}`)
  }
  return real
}

// Resolves a path in the root, refusing anything that leads outside it.
export async function resolveInRoot(rootPath: string, relativePath: string) {
  const root = await realFolder(rootPath)
  const target = path.resolve(root, relativePath)
  if (!isInside(root, target)) throw new UserError("Path is outside the root.")

  // Symlinked folders must not lead outside either.
  let parent = path.dirname(target)
  while (!(await fs.lstat(parent).catch(() => null))) {
    parent = path.dirname(parent)
  }
  const realParent = await fs.realpath(parent)
  if (realParent !== root && !isInside(root, realParent)) {
    throw new UserError("Path is outside the root.")
  }
  return { target, relative: toRelative(root, target) }
}

// Refuses folders and symlinks. Returns null when nothing is there.
export async function regularFile(target: string, relative: string) {
  const stat = await fs.lstat(target).catch(() => null)
  if (stat && !stat.isFile()) {
    throw new UserError(`Not a regular file: ${relative}`)
  }
  return stat
}

// Local time, e.g. 2026-12-16_20-00-00.
export function timeName(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0")
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()]
  return `${day.map(pad).join("-")}_${time.map(pad).join("-")}`
}

// The folder of a simulation run in flow: <design>_<date>_<time>.
export const RUN_NAME = /^(\w+)_\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d$/
