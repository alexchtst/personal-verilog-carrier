import { foldService } from "@codemirror/language"
import type { EditorState, Text } from "@codemirror/state"

import { codeOf } from "@/lib/project/block-pairs"

// Which blocks of code can be folded away, for the arrows next to the line
// numbers. The line that opens a block stays, and so does the one that closes
// it, as in VS Code.

type Range = { from: number; to: number }

// The words that close a block, with the words that open it.
const VERILOG_BLOCKS: Record<string, string[]> = {
  end: ["begin"],
  endcase: ["case", "casex", "casez", "randcase"],
  endmodule: ["module", "macromodule"],
  endfunction: ["function"],
  endtask: ["task"],
  endgenerate: ["generate"],
  join: ["fork"],
  join_any: ["fork"],
  join_none: ["fork"],
  endspecify: ["specify"],
  endprimitive: ["primitive"],
  endtable: ["table"],
  endconfig: ["config"],
  endclass: ["class"],
  endinterface: ["interface"],
  endpackage: ["package"],
  endprogram: ["program"],
  endproperty: ["property"],
  endsequence: ["sequence"],
  endgroup: ["covergroup"],
  endclocking: ["clocking"],
  "`endif": ["`ifdef", "`ifndef"],
}
const BRACKETS: Record<string, string[]> = {
  ")": ["("],
  "]": ["["],
  "}": ["{"],
}

// What closes each word or bracket, and the pattern that finds them all.
function blocksOf(closers: Record<string, string[]>) {
  const closerOf = new Map<string, string>()
  for (const [closer, openers] of Object.entries(closers)) {
    for (const opener of openers) closerOf.set(opener, closer)
  }
  const words = [...closerOf.keys(), ...Object.keys(closers)]
    .filter((word) => /\w/.test(word))
    .map((word) => word.replace("`", "\\`"))
  const parts = words.length
    ? [`(?<![\\w$\`])(?:${words.join("|")})(?![\\w$])`, "[()\\[\\]{}]"]
    : ["[()\\[\\]{}]"]
  return { closers, closerOf, pattern: new RegExp(parts.join("|"), "g") }
}

const verilog = blocksOf({ ...VERILOG_BLOCKS, ...BRACKETS })
const brackets = blocksOf(BRACKETS)

// Tcl comments start a command, with "#".
function tclCodeOf(text: string) {
  return text.replace(
    /(^|[;\n])([ \t]*#[^\n]*)|"(?:\\.|[^"\\])*"?/g,
    (part, start?: string, comment?: string) =>
      comment === undefined
        ? part.replace(/[^\n]/g, " ")
        : start + comment.replace(/[^\n]/g, " ")
  )
}

// The block opened on each line, by line number: the longest, when there are
// more.
function foldsOf(doc: Text, verilogCode: boolean) {
  const text = doc.toString()
  const code = verilogCode ? codeOf(text) : tclCodeOf(text)
  const { closers, closerOf, pattern } = verilogCode ? verilog : brackets
  const folds = new Map<number, Range>()

  function add(openedAt: number, closedAt: number) {
    const first = doc.lineAt(openedAt)
    const last = doc.lineAt(closedAt)
    // Keeps the line that closes, so there must be a line between.
    if (last.number - first.number < 2) return
    const range = { from: first.to, to: doc.line(last.number - 1).to }
    const other = folds.get(first.number)
    if (!other || other.to < range.to) folds.set(first.number, range)
  }

  const open: { word: string; at: number; end: number }[] = []
  for (const { 0: word, index: at } of code.matchAll(pattern)) {
    if (closerOf.has(word)) {
      // "wait fork" and "disable fork" don't open anything.
      if (
        word === "fork" &&
        /\b(wait|disable)\s+$/.test(code.slice(at - 9, at))
      )
        continue
      open.push({ word, at, end: at + word.length })
    } else {
      const openers = closers[word]
      // The nearest that this closes. The ones opened after it never closed,
      // such as "extern function".
      for (let index = open.length - 1; index >= 0; index--) {
        if (openers.includes(open[index].word)) {
          add(open[index].end, at)
          open.length = index
          break
        }
      }
    }
  }

  // Comments of more lines.
  if (verilogCode) {
    for (const { 0: comment, index: at } of text.matchAll(
      /\/\*[\s\S]*?\*\//g
    )) {
      add(at + 2, at + comment.length)
    }
  }
  return folds
}

const cache = new WeakMap<Text, Map<number, Range>>()

function foldingOf(verilogCode: boolean) {
  return foldService.of((state: EditorState, lineStart: number) => {
    let folds = cache.get(state.doc)
    if (!folds) {
      folds = foldsOf(state.doc, verilogCode)
      cache.set(state.doc, folds)
    }
    return folds.get(state.doc.lineAt(lineStart).number) ?? null
  })
}

export const verilogFolding = foldingOf(true)
export const tclFolding = foldingOf(false)
