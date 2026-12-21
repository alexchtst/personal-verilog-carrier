// Client for the local file server (server/files-api.ts).

import type { BehaviorInfo } from "@/lib/behavior/behavior"
import type { FileNode } from "@/lib/project/files"
import type { VivadoInfo, VivadoSettings } from "@/lib/project/vivado"
import type {
  Internals,
  ModuleInfo,
  Port,
  RunInfo,
  RunSummary,
} from "@/lib/flow/flow-design"
import type { LineNote } from "@/lib/notes/note-places"
import type { Bench } from "@/lib/behavior/trigger"

export type DiskEntry = { name: string; path: string; folder: boolean }
export type Listing = {
  path: string
  parent: string | null
  empty: boolean
  project: boolean // has a .chkpt folder
  rtl: boolean // has an rtl folder
  entries: DiskEntry[]
}

export type ImportFile = {
  from: string // full path
  shown: string // relative to the folder, or the full path when outside it
  to: string // in the new project
  kind: "design" | "testbench" | "header" | "memory" | "constraint"
  modules: string[]
}

export type Checkpoint = {
  folder: string | null // null when nothing changed
  first: boolean
  added: string[]
  changed: string[]
  deleted: string[]
}

export type Generated = {
  path: string
  exists: boolean // it wasn't saved, because of a file that wasn't generated
  check?: { ok: boolean; output: string } // from Icarus Verilog
}

export type SavedTestbench =
  | { path: string; exists: true } // it wasn't saved, so it has to be asked
  | {
      path: string
      exists: false
      added: string[] // other files that it needs
      check: { ok: boolean; output: string } // from Icarus Verilog
      oldMakefile: boolean // make sim doesn't find other modules in tb
    }

export type RunResult = {
  info: RunInfo
  changed: string[] // files that changed after the run
  log: string
  wave: string // a VCD file
}

export type BehaviorResult = {
  info: BehaviorInfo
  changed: string[] // files that changed after the run
  log: string
  wave: string // a VCD file
}

async function call<T>(action: string, body: object): Promise<T> {
  const response = await fetch(`/api/files/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null)
  const result = await response?.json().catch(() => null)
  if (!response || !result) {
    throw new Error(
      "Can't reach the file server. Is the app still running in the terminal?"
    )
  }
  if (!response.ok) throw new Error(result.error)
  return result
}

export const filesApi = {
  list: (path?: string) => call<Listing>("list", { path }),
  init: (root: string, name: string) =>
    call<{ root: string; files: FileNode[] }>("init", { root, name }),
  importScan: (source: string) =>
    call<{
      folder: string
      files: ImportFile[]
      tops: string[]
      isVivado: boolean
      isCut: boolean
    }>("importScan", { source }),
  importProject: (
    source: string,
    parent: string,
    folder: string,
    files: string[],
    name: string
  ) =>
    call<{ root: string; files: FileNode[] }>("importProject", {
      source,
      parent,
      folder,
      files,
      name,
    }),
  open: (root: string) =>
    call<{ root: string; files: FileNode[] }>("open", { root }),
  add: (root: string, sources: string[], folder: string) =>
    call<{ paths: string[] }>("add", { root, sources, folder }),
  create: (root: string, folder: string, name: string, isFolder: boolean) =>
    call<{ path: string }>("create", { root, folder, name, isFolder }),
  read: (root: string, path: string) =>
    call<{ content: string; version: string }>("read", { root, path }),
  // Without a version the file is overwritten whatever it contains.
  save: (root: string, path: string, content: string, version?: string) =>
    call<{ version: string; conflict?: false } | { conflict: true }>("save", {
      root,
      path,
      content,
      version,
    }),
  replace: (root: string, path: string, source: string) =>
    call("replace", { root, path, source }),
  // `exists` means it wasn't saved, because the file is already there.
  saveMemory: (
    root: string,
    folder: string,
    name: string,
    content: string,
    overwrite: boolean
  ) =>
    call<{ path: string; exists: boolean }>("saveMemory", {
      root,
      folder,
      name,
      content,
      overwrite,
    }),
  flowModules: (root: string) =>
    call<{ modules: ModuleInfo[]; skipped: string[] }>("flowModules", { root }),
  // Without their ports. The tops aren't inside another module, the largest first.
  codeModules: (root: string) =>
    call<{
      modules: { name: string; file: string; submodules: string[] }[]
      tops: string[]
    }>("codeModules", { root }),
  flowModule: (root: string, module: string, params: Record<string, string>) =>
    call<ModuleInfo>("flowModule", { root, module, params }),
  flowInternals: (
    root: string,
    module: string,
    params: Record<string, string>
  ) => call<Internals>("flowInternals", { root, module, params }),
  flowDesigns: (root: string) =>
    call<{ names: string[]; testbenches: string[] }>("flowDesigns", { root }),
  flowLoad: (root: string, name: string) =>
    call<{ content: string }>("flowLoad", { root, name }),
  flowSave: (root: string, name: string, content: string) =>
    call("flowSave", { root, name, content }),
  flowRun: (root: string, name: string, cycles: number) =>
    call<{ run: string }>("flowRun", { root, name, cycles }),
  flowStop: (root: string, name: string) => call("flowStop", { root, name }),
  flowRuns: (root: string) =>
    call<{ runs: RunSummary[] }>("flowRuns", { root }),
  flowRenameRun: (root: string, run: string, name: string) =>
    call("flowRenameRun", { root, run, name }),
  flowLoadRun: (root: string, run: string) =>
    call<RunResult>("flowLoadRun", { root, run }),
  flowDeleteRun: (root: string, run: string) =>
    call("flowDeleteRun", { root, run }),
  flowGenerate: (
    root: string,
    name: string,
    verilog: string,
    overwrite: boolean
  ) => call<Generated>("flowGenerate", { root, name, verilog, overwrite }),
  testbenchSave: (
    root: string,
    name: string,
    verilog: string,
    options: { isNew: boolean; overwrite: boolean }
  ) =>
    call<SavedTestbench>("testbenchSave", { root, name, verilog, ...options }),
  // Copies it to tb, when the project doesn't have it yet.
  testbenchBuiltIn: (root: string, name: string) =>
    call<{ path?: string }>("testbenchBuiltIn", { root, name }),
  behavior: (root: string, module: string) =>
    call<{ setup?: Partial<Bench>; result?: BehaviorResult }>("behavior", {
      root,
      module,
    }),
  // The modules that were simulated.
  behaviorResults: (root: string) =>
    call<{ modules: string[] }>("behaviorResults", { root }),
  behaviorSave: (root: string, module: string, setup: Bench) =>
    call("behaviorSave", { root, module, setup }),
  behaviorRun: (root: string, module: string, setup: Bench) =>
    call("behaviorRun", { root, module, setup }),
  // The name and the ports of the module in a trigger written by hand.
  behaviorCode: (root: string, code: string) =>
    call<{ name?: string; ports: Port[]; error?: string }>("behaviorCode", {
      root,
      code,
    }),
  behaviorStop: (root: string, module: string) =>
    call("behaviorStop", { root, module }),
  notes: (root: string) =>
    call<{ files: Record<string, LineNote[]>; unreadable: string[] }>("notes", {
      root,
    }),
  // There is no PDF without a browser that can make it.
  notesExport: (root: string) =>
    call<{ folder: string; hasPdf: boolean }>("notesExport", { root }),
  changeNotes: (
    root: string,
    path: string,
    changed: LineNote[],
    deleted: string[]
  ) => call("changeNotes", { root, path, changed, deleted }),
  vivado: (root: string) => call<VivadoInfo>("vivado", { root }),
  // `exists` means it wasn't saved, because of a script that isn't from this app.
  vivadoSave: (root: string, settings: VivadoSettings, overwrite: boolean) =>
    call<{ path: string; exists: boolean }>("vivadoSave", {
      root,
      ...settings,
      overwrite,
    }),
  checkpoint: (root: string) => call<Checkpoint>("checkpoint", { root }),
  delete: (root: string, path: string) => call("delete", { root, path }),
  folderFiles: (root: string, path: string) =>
    call<{ paths: string[] }>("folderFiles", { root, path }),
  deleteFolder: (root: string, path: string) =>
    call("deleteFolder", { root, path }),
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong."
}
