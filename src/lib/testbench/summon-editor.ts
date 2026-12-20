import { EditorState, type Extension } from "@codemirror/state"
import type { EditorView } from "@codemirror/view"

import type { ModuleInfo } from "@/lib/flow/flow-design"
import { codeOf } from "@/lib/project/block-pairs"
import { addFilesIn } from "@/lib/project/entries"
import { fileName, isIn } from "@/lib/project/files"
import { filesApi } from "@/lib/project/files-api"
import { moduleName } from "@/lib/project/verilog"
import { knownModules, loadModules } from "@/lib/testbench/modules"
import { summon, unitName } from "@/lib/testbench/summon"

// Summons modules in the testbenches that are open in the editor.

// Verilog in tb, not a header.
export const isTestbench = (path: string) =>
  isIn(path, "tb") && moduleName(fileName(path)) !== undefined

const isHelper = ({ builtIn, testbench }: ModuleInfo) =>
  !!builtIn || !!testbench

// Without the testbench itself, which can't be in itself.
export function summonable(modules: ModuleInfo[], path: string) {
  return modules.filter(({ file, ports }) => file !== path && ports.length > 0)
}

// `typed` is what the name of the module was typed over.
export function summonInto(
  root: string,
  view: EditorView,
  info: ModuleInfo,
  typed?: { from: number; to: number }
) {
  if (typed) view.dispatch({ changes: typed })
  const { state } = view
  const { changes, cursor } = summon(
    state.doc.toString(),
    state.selection.main.head,
    info,
    isHelper(info)
  )
  view.dispatch({
    changes,
    selection: { anchor: cursor },
    scrollIntoView: true,
    userEvent: "input.complete",
  })
  view.focus()
  if (info.builtIn) bringAlong(root, info.name)
}

// make only finds modules that are in the project.
async function bringAlong(root: string, name: string) {
  try {
    const { path } = await filesApi.testbenchBuiltIn(root, name)
    if (!path) return
    addFilesIn(root, [{ path }])
    loadModules(root)
  } catch {
    // The simulations of the app have it anyway.
  }
}

// What @codemirror/autocomplete asks for.
type Context = {
  state: EditorState
  pos: number
  explicit: boolean
}

// Offers modules while their name is typed at the start of a line.
export function summonCompletion(root: string, path: string): Extension {
  if (!isTestbench(path)) return []
  async function source({ state, pos, explicit }: Context) {
    const line = state.doc.lineAt(pos)
    const typed = /^\s*([A-Za-z_]\w*)$/.exec(
      state.sliceDoc(line.from, pos)
    )?.[1]
    if (!typed || (typed.length < 3 && !explicit)) return null
    // Not in a comment.
    const from = pos - typed.length
    const text = state.doc.toString()
    if (codeOf(text.slice(0, pos)).slice(from) !== typed) return null
    const modules = knownModules(root) ?? (await loadModules(root))
    const start = typed.toLowerCase()
    const names = new Set(text.match(/[A-Za-z_]\w*/g))
    const options = summonable(modules, path)
      .filter(({ name }) => name.toLowerCase().startsWith(start))
      .map((info) => ({
        label: info.name,
        detail: isHelper(info)
          ? "summon"
          : unitName(info.name, (name) => names.has(name)),
        type: "class",
        apply: (view: EditorView, _: unknown, from: number, to: number) =>
          summonInto(root, view, info, { from, to }),
      }))
    // Its own filter also offers instr_filler for "if".
    return options.length ? { from, options, filter: false } : null
  }
  return EditorState.languageData.of(() => [{ autocomplete: source }])
}
