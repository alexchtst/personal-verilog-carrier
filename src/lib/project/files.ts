// Shared by the app and the local file server (server/files-api.ts).

import { moduleName, moduleNameError, withExtension } from "./verilog.ts"

// `path` is relative to the project's root folder, e.g. "rtl/core/alu.v".
export type FileNode = { path: string; folder?: boolean }

export function isIn(path: string, folder: string) {
  return path === folder || path.startsWith(`${folder}/`)
}

// Files in rtl and tb can be created, replaced, removed and deleted.
export function isEditable(path: string) {
  return isIn(path, "rtl") || isIn(path, "tb")
}

// Files in memory come from the generator, so they can only be deleted.
export function isMemory(path: string) {
  return isIn(path, "memory")
}

// Where the memory generator can save its files.
export const memoryFolders = ["memory/rtl", "memory/tb"]

// It makes a .mem file and a .md report with the same name.
const memoryExtension = /\.(mem|md)$/i

export function isMemoryFile(fileName: string) {
  return memoryExtension.test(fileName)
}

export function withoutMemoryExtension(fileName: string) {
  return fileName.replace(memoryExtension, "")
}

export function fileName(path: string) {
  return path.slice(path.lastIndexOf("/") + 1)
}

// Direct children of a folder ("" is the project root), folders first.
// A listed file also brings in the folders that lead to it.
export function childrenOf(files: FileNode[], folder: string): FileNode[] {
  const prefix = folder ? `${folder}/` : ""
  const children = new Map<string, boolean>()
  for (const node of files) {
    if (!node.path.startsWith(prefix)) continue
    const rest = node.path.slice(prefix.length)
    const path = prefix + rest.split("/")[0]
    const isFolder = rest.includes("/") || !!node.folder
    children.set(path, isFolder || !!children.get(path))
  }
  const nodes = [...children].map(([path, isFolder]) => ({
    path,
    folder: isFolder,
  }))
  return [
    ...nodes.filter((node) => node.folder),
    ...nodes.filter((node) => !node.folder),
  ]
}

export function nameError(name: string) {
  if (!/^[a-z0-9._-]+$/i.test(name) || /^\.+$/.test(name)) {
    return "Use only letters, numbers, dots, - and _ (no spaces)."
  }
}

export function newFileNameError(name: string) {
  const module = moduleName(withExtension(name))
  return module === undefined ? nameError(name) : moduleNameError(module)
}
