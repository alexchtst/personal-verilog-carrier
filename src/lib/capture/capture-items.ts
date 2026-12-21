import * as React from "react"

import { useLoaded } from "@/hooks/use-loaded"
import type { Scope } from "@/lib/flow/flow-design"
import { runLabel } from "@/lib/flow/flow-runs"
import { filesApi } from "@/lib/project/files-api"
import { traceModule } from "@/lib/waves/code-trace"
import { machinesOf, type Machine } from "@/lib/waves/state-machine"
import { vcdOf, type Vcd } from "@/lib/waves/vcd"

export const kindIds = [
  "diagram",
  "flow",
  "wave",
  "machine",
  "hierarchy",
] as const
export type Kind = (typeof kindIds)[number]

export const isKind = (text?: string): text is Kind =>
  kindIds.includes(text as Kind)

// What can be captured, as listed in the sidebar of Snapshot.
type Base = {
  id: string // in the URL
  name: string
  detail: string
  module: string // kept when another kind is chosen
}
export type Source = {
  name: string // of the file
  viewKey: string // what was chosen on its Wave page
  load: () => Promise<{ vcd?: Vcd; scopes: Scope[] }>
}
export type FoundMachine = Machine & { module: string; file: string }
export type CaptureItem =
  | (Base & { kind: "diagram" })
  | (Base & { kind: "wave"; source: Source })
  | (Base & { kind: "machine"; machine: FoundMachine })
  | (Base & { kind: "hierarchy" })
  | (Base & { kind: "flow" })

async function designsOf(root: string): Promise<CaptureItem[]> {
  const { names } = await filesApi.flowDesigns(root)
  return names.map((name) => ({
    kind: "diagram",
    id: name,
    name,
    detail: "Design of the Flow Generator",
    module: name,
  }))
}

async function simulationsOf(root: string): Promise<CaptureItem[]> {
  const [{ modules }, { runs }] = await Promise.all([
    filesApi.behaviorResults(root),
    filesApi.flowRuns(root),
  ])
  return [
    ...modules.map((module): CaptureItem => ({
      kind: "wave",
      id: `behavior.${module}`,
      name: module,
      detail: "Behavior Inspector",
      module,
      source: {
        name: module,
        viewKey: `${root} behavior ${module}`,
        async load() {
          const { result } = await filesApi.behavior(root, module)
          if (!result) return { scopes: [] }
          const { wave, info } = result
          return { vcd: vcdOf(wave, info), scopes: info.scopes }
        },
      },
    })),
    ...runs.map((item): CaptureItem => ({
      kind: "wave",
      id: `flow.${item.run}`,
      name: item.design,
      detail: `${runLabel(item)}, Flow Generator`,
      module: item.design,
      source: {
        name: [item.design, item.name].filter(Boolean).join("_"),
        viewKey: `${root} flow ${item.design}`,
        async load() {
          const { wave, info } = await filesApi.flowLoadRun(root, item.run)
          return { vcd: vcdOf(wave, info), scopes: [] }
        },
      },
    })),
  ]
}

// Every state machine in rtl, from the code.
async function machinesIn(root: string): Promise<CaptureItem[]> {
  const { modules } = await filesApi.codeModules(root)
  const contents = new Map<string, Promise<string>>()
  const found = await Promise.all(
    modules
      .filter(({ file }) => file.startsWith("rtl/"))
      .map(async ({ name, file }) => {
        const content =
          contents.get(file) ??
          filesApi.read(root, file).then(
            ({ content }) => content,
            () => "" // not a text file, or too large
          )
        contents.set(file, content)
        const trace = traceModule(await content, name)
        return (trace ? machinesOf(trace) : []).map((machine): CaptureItem => ({
          kind: "machine",
          id: `${name}.${machine.signal}`,
          name,
          detail: `${machine.signal}, ${machine.states.length} states`,
          module: name,
          machine: { ...machine, module: name, file },
        }))
      })
  )
  return found.flat()
}

async function modulesOf(root: string): Promise<CaptureItem[]> {
  const { modules, tops } = await filesApi.codeModules(root)
  const isTop = (name: string) => tops.includes(name)
  return [
    ...modules.filter(({ name }) => isTop(name)),
    ...modules.filter(({ name }) => !isTop(name)),
  ].map(({ name, file }) => ({
    kind: "hierarchy",
    id: name,
    name,
    detail: isTop(name) ? `Top module, ${file}` : file,
    module: name,
  }))
}

// Only the modules that have other modules inside them, the tops first.
async function blocksOf(root: string): Promise<CaptureItem[]> {
  const { modules, tops } = await filesApi.codeModules(root)
  const isTop = (name: string) => tops.includes(name)
  return modules
    .filter(
      ({ file, submodules }) => submodules.length && !file.startsWith("tb/")
    )
    .sort((a, b) => Number(isTop(b.name)) - Number(isTop(a.name)))
    .map(({ name, file, submodules }) => ({
      kind: "flow",
      id: name,
      name,
      detail: `${submodules.length} ${submodules.length === 1 ? "kind" : "kinds"} of submodule: ${submodules.slice(0, 4).join(", ")}${submodules.length > 4 ? ", …" : ""}. ${file}`,
      module: name,
    }))
}

const finders = {
  diagram: designsOf,
  flow: blocksOf,
  wave: simulationsOf,
  machine: machinesIn,
  hierarchy: modulesOf,
}

// The sidebar and the page share one reading, until Refresh.
const cache = new Map<string, Promise<CaptureItem[]>>()
let version = 0
const listeners = new Set<() => void>()

function itemsOf(root: string, kind: Kind, at: number) {
  const key = `${at} ${kind} ${root}`
  let items = cache.get(key)
  if (!items) {
    items = finders[kind](root)
    // Read again next time when it failed.
    items.catch(() => cache.delete(key))
    cache.set(key, items)
  }
  return items
}

export function refreshItems() {
  cache.clear()
  version += 1
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useCaptureItems(root: string | undefined, kind: Kind) {
  const at = React.useSyncExternalStore(subscribe, () => version)
  return useLoaded(
    React.useCallback(
      () => (root ? itemsOf(root, kind, at) : Promise.resolve([])),
      [root, kind, at]
    )
  )
}

// The one in the URL, else one of the module that was open last.
let lastModule = ""

export function chosenItem(items: CaptureItem[], id?: string) {
  return (
    items.find((item) => item.id === id) ??
    items.find((item) => item.module === lastModule) ??
    items.at(0)
  )
}

export function rememberModule(module: string) {
  lastModule = module
}
