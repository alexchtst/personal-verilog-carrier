import { EditorState, type Extension } from "@codemirror/state"
import type { EditorView } from "@codemirror/view"

import { codeOf } from "@/lib/project/block-pairs"
import { declarationsIn } from "@/lib/project/declarations"
import { markedHeaders, readHeaders } from "@/lib/project/header-files"
import {
  includesIn,
  macrosIn,
  modulesIn,
  placeInclude,
  withNested,
  type Constant,
  type Headers,
} from "@/lib/project/headers"
import { isKeyword } from "@/lib/project/verilog"

// Suggestions while typing and with Ctrl+Space: the signals and constants of the
// module, and the constants of its headers.

// What @codemirror/autocomplete asks for.
type Context = { state: EditorState; pos: number; explicit: boolean }
type Option = {
  label: string
  detail: string
  type: string
  apply?: (view: EditorView, option: unknown, from: number, to: number) => void
}

const DIRECTIVES = `include define undef ifdef ifndef elsif else endif timescale
  default_nettype`.split(/\s+/)

const short = (text: string) =>
  text.length > 28 ? `${text.slice(0, 27)}…` : text

function describe({ kind, value }: Constant, file?: string) {
  const what = value ? `= ${short(value)}` : kind
  return file ? `${what} · ${file}` : what
}

// While a new name is typed, as in "wire [7:0] da". Not between the [].
function isNaming(before: string) {
  const line = before.slice(before.lastIndexOf("\n") + 1)
  const open = line.replace(/\[[^\]]*\]/g, " ")
  return /^\s*(?:input|output|inout|wire|reg|logic|bit|integer|genvar|parameter|localparam|module|function|task)\b[^=[(]*$/.test(
    open
  )
}

async function optionsAt(
  root: string,
  text: string,
  pos: number
): Promise<Option[]> {
  const code = codeOf(text)
  const module = modulesIn(text).find(({ from, to }) => pos > from && pos <= to)
  const found = new Map<string, Option>()
  const add = (option: Option) => {
    if (!found.has(option.label)) found.set(option.label, option)
  }

  const own = code.slice(module?.from ?? 0, module?.to)
  for (const item of declarationsIn(own).values()) {
    const isConstant = /param/.test(item.kind)
    add({
      label: item.name,
      detail:
        isConstant && item.value
          ? describe(item)
          : `${item.type} ${item.range}`.trim(),
      type: isConstant ? "constant" : "variable",
    })
  }
  for (const macro of macrosIn(text)) {
    add({
      label: `\`${macro.name}`,
      detail: describe(macro),
      type: "constant",
    })
  }

  const headers = await readHeaders(root)
  function addHeader(name: string, apply?: Option["apply"]) {
    for (const { name: file, constants, macros } of withNested(
      [name],
      headers
    )) {
      for (const constant of constants) {
        add({
          label: constant.name,
          detail: describe(constant, file),
          type: constant.kind === "function" ? "function" : "constant",
          apply,
        })
      }
      for (const macro of macros) {
        add({
          label: `\`${macro.name}`,
          detail: describe(macro, file),
          type: "constant",
          apply,
        })
      }
    }
  }
  const modules = modulesIn(text)
  for (const { name, from } of includesIn(text)) {
    const isElsewhere = modules.some(
      (other) =>
        other.from !== module?.from && from > other.from && from < other.to
    )
    if (from < pos && !isElsewhere) addHeader(name)
  }
  // A marked one that isn't in this module yet comes along with its constant.
  if (module) {
    for (const name of markedHeaders(root, headers)) {
      const place = placeInclude(text, module, name, headers)
      // Constants that are declared below the ports can't be used in them.
      if (!place || "problem" in place || place.at > pos) continue
      addHeader(name, withInclude(name, headers))
    }
  }
  return [...found.values()]
}

const withInclude =
  (name: string, headers: Headers) =>
  (view: EditorView, option: unknown, from: number, to: number) => {
    const { label } = option as Option
    const text = view.state.doc.toString()
    const module = modulesIn(text).find(
      (item) => from > item.from && from <= item.to
    )
    const place = module && placeInclude(text, module, name, headers)
    const changes = [{ from, to, insert: label }]
    let cursor = from + label.length
    if (place && "at" in place && place.at <= from) {
      changes.unshift({ from: place.at, to: place.at, insert: place.insert })
      cursor += place.insert.length
    }
    view.dispatch({
      changes,
      selection: { anchor: cursor },
      userEvent: "input.complete",
    })
  }

// The names that fit, the ones that start with it first.
function matching(options: Option[], typed: string) {
  const start = typed.toLowerCase()
  const name = ({ label }: Option) => label.toLowerCase()
  const bare = (option: Option) => name(option).replace(/^`/, "")
  const isFirst = (option: Option) =>
    name(option).startsWith(start) || bare(option).startsWith(start)
  return [
    ...options.filter(isFirst),
    ...options.filter(
      (option) =>
        !isFirst(option) && typed.length > 2 && name(option).includes(start)
    ),
  ]
}

export function verilogCompletion(root: string, path: string): Extension {
  if (!/\.s?vh?$/i.test(path)) return []

  async function source({ state, pos, explicit }: Context) {
    const line = state.doc.lineAt(pos)
    const before = state.sliceDoc(line.from, pos)

    // The name of a header.
    const file = /`include\s+"([^"]*)$/.exec(before)
    if (file) {
      const headers = [...(await readHeaders(root)).values()]
      const options = matching(
        headers
          .filter((header) => header.path !== path)
          .map((header) => ({
            label: header.name,
            detail: header.path,
            type: "text",
            apply: (view, _, from, to) => {
              const isClosed = view.state.sliceDoc(to, to + 1) === '"'
              const insert = header.name + (isClosed ? "" : '"')
              view.dispatch({
                changes: { from, to, insert },
                selection: { anchor: from + header.name.length + 1 },
                userEvent: "input.complete",
              })
            },
          })),
        file[1]
      )
      const from = pos - file[1].length
      return options.length ? { from, options, filter: false } : null
    }

    const [typed] = /(?:`|(?<![\w$`]))[A-Za-z_]\w*$|`?$/.exec(before) ?? [""]
    const from = pos - typed.length
    const last = before.charAt(before.length - typed.length - 1)
    // A pin (.clk), a number (8'hff) or the rest of another word.
    if (/[.'\w$]/.test(last)) return null
    if (!explicit) {
      if (typed !== "`" && typed.length < 2) return null
      if (isKeyword(typed) || isNaming(before)) return null
    }
    // Not in a comment or a string.
    const text = state.doc.toString()
    const start = codeOf(`${text.slice(0, from)}x`)
    if (!start.endsWith("x")) return null

    const options = await optionsAt(root, text, pos)
    if (typed.startsWith("`") || explicit) {
      options.push(
        ...DIRECTIVES.map((name) => ({
          label: `\`${name}`,
          detail: "directive",
          type: "keyword",
        }))
      )
    }
    // Enter ends the line again once a name is complete.
    if (!explicit && options.some(({ label }) => label === typed)) return null
    const fitting = matching(options, typed)
    return fitting.length ? { from, options: fitting, filter: false } : null
  }
  return EditorState.languageData.of(() => [{ autocomplete: source }])
}
