import { indentWithTab } from "@codemirror/commands"
import {
  HighlightStyle,
  StreamLanguage,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language"
import { tcl } from "@codemirror/legacy-modes/mode/tcl"
import { EditorState, type Extension } from "@codemirror/state"
import { EditorView, keymap, scrollPastEnd } from "@codemirror/view"
import { highlightCode, tags } from "@lezer/highlight"
import { basicSetup } from "codemirror"

import { tclFolding, verilogFolding } from "@/lib/project/code-folds"
import { verilogCompletion } from "@/lib/project/completion"
import { isEditable } from "@/lib/project/files"
import { findPanel } from "@/lib/project/find-panel"
import { noteMarks } from "@/lib/notes/note-marks"
import { typingEffects } from "@/lib/project/typing-effects"
import { verilogSyntax } from "@/lib/project/verilog-syntax"
import { summonCompletion } from "@/lib/testbench/summon-editor"

function mix(color: string, percent: number) {
  return `color-mix(in oklab, ${color} ${percent}%, transparent)`
}

// lucide's chevron-down.
const CHEVRON = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>'
)}")`

// Uses the app's colors, so it follows light, dark and glow by itself.
const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "0.8125rem" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "1.6" },
  ".cm-gutters": {
    backgroundColor: "var(--background)",
    color: "var(--muted-foreground)",
    border: "none",
  },
  ".cm-content": { caretColor: "var(--foreground)" },
  ".cm-cursor": { borderLeftColor: "var(--foreground)" },
  ".cm-activeLine, .cm-activeLineGutter": {
    backgroundColor: mix("var(--muted)", 60),
  },
  ".cm-panels": {
    backgroundColor: "var(--muted)",
    color: "var(--foreground)",
  },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  ".cm-textfield": {
    backgroundColor: "var(--background)",
    border: "1px solid var(--border)",
  },
  ".cm-button": {
    backgroundImage: "none",
    backgroundColor: "var(--background)",
    border: "1px solid var(--border)",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    border: "1px solid var(--border)",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--primary)",
    color: "var(--primary-foreground)",
  },
  // Arrows as in VS Code, instead of the ⌄ and › characters. Faint until the
  // mouse is on the gutter, except where a block is folded.
  ".cm-foldGutter .cm-gutterElement": {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "1.1rem",
  },
  ".cm-foldGutter span": {
    display: "block",
    width: "0.9rem",
    height: "0.9rem",
    fontSize: "0",
    cursor: "pointer",
    backgroundColor: "currentColor",
    mask: `${CHEVRON} center / contain no-repeat`,
    opacity: "0.35",
    transition: "opacity 120ms, transform 120ms, color 120ms",
  },
  ".cm-gutters:hover .cm-foldGutter span": { opacity: "0.8" },
  ".cm-foldGutter span:hover": {
    opacity: "1 !important",
    color: "var(--foreground)",
  },
  '.cm-foldGutter span[title="Unfold line"]': {
    transform: "rotate(-90deg)",
    opacity: "1",
    color: "var(--primary)",
  },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--muted)",
    color: "var(--muted-foreground)",
    border: "1px solid var(--border)",
  },
  ".cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground":
    { backgroundColor: mix("var(--color-blue-500)", 30) },
  ".cm-selectionMatch": {
    backgroundColor: mix("var(--color-green-500)", 25),
  },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: mix("var(--color-teal-500)", 35),
  },
  "&.cm-focused .cm-nonmatchingBracket": {
    backgroundColor: mix("var(--color-red-500)", 35),
  },
})

// Light and dark keep a few colors, Brainrot Mode has a color for every kind.
const keyword = "glow-text text-blue-700 dark:text-blue-400"
const meta = "glow-text text-purple-700 dark:text-purple-400"
const highlighting = HighlightStyle.define([
  // module, endmodule, function, generate
  { tag: tags.keyword, class: `${keyword} glow:text-rose-500` },
  // if, always, assign, begin
  { tag: tags.controlKeyword, class: `${keyword} glow:text-fuchsia-400` },
  // input, wire, reg, parameter
  { tag: tags.typeName, class: `${keyword} glow:text-cyan-300` },
  // posedge, negedge
  { tag: tags.modifier, class: `${keyword} glow:text-amber-400` },
  {
    tag: tags.comment,
    class:
      "text-green-700 dark:text-green-500 glow:text-indigo-300/60 glow:italic",
  },
  {
    tag: tags.string,
    class: "glow-text text-red-700 dark:text-red-400 glow:text-orange-300",
  },
  {
    tag: tags.number,
    class: "glow-text text-teal-700 dark:text-teal-400 glow:text-yellow-300",
  },
  // = <= + ==
  { tag: [tags.meta, tags.operator], class: `${meta} glow:text-sky-400` },
  // $display, $finish
  {
    tag: tags.standard(tags.function(tags.variableName)),
    class: `${meta} glow:text-lime-300`,
  },
  // `timescale, `define
  { tag: tags.processingInstruction, class: `${meta} glow:text-violet-400` },
  // The name after module, function and task.
  {
    tag: tags.definition(tags.className),
    class: "glow-text glow:text-emerald-300",
  },
  // .clk(clk)
  { tag: tags.propertyName, class: "glow-text glow:text-teal-300" },
  // IDLE_STATE, ADDR_WIDTH
  {
    tag: tags.constant(tags.variableName),
    class: "glow-text glow:text-pink-300",
  },
  { tag: tags.bracket, class: "glow:text-blue-300" },
  // Tcl commands
  {
    tag: tags.standard(tags.variableName),
    class: `${meta} glow:text-lime-300`,
  },
])

const verilogLanguage = StreamLanguage.define(verilogSyntax)

// A piece of Verilog for outside an editor, with the same colors.
export function highlightVerilog(code: string) {
  const parts: { text: string; style?: string }[] = []
  highlightCode(
    code,
    verilogLanguage.parser.parse(code),
    highlighting,
    (text, style) => parts.push({ text, style: style || undefined }),
    () => parts.push({ text: "\n" })
  )
  return parts
}

function languageOf(path: string): Extension {
  if (/\.(v|vh|sv|svh)$/i.test(path)) return [verilogLanguage, verilogFolding]
  if (/\.(tcl|xdc|sdc)$/i.test(path))
    return [StreamLanguage.define(tcl), tclFolding]
  return []
}

// Code that is only shown, with the same looks as in the editor.
export function codeViewExtensions(path: string): Extension {
  return [
    basicSetup,
    findPanel,
    languageOf(path),
    syntaxHighlighting(highlighting),
    theme,
    EditorState.readOnly.of(true),
    EditorView.contentAttributes.of({ "aria-label": path }),
  ]
}

// Code that isn't a file of the project, so without line notes.
export function codeEditExtensions(path: string): Extension {
  return [
    basicSetup,
    findPanel,
    keymap.of([indentWithTab]),
    indentUnit.of("    "),
    languageOf(path),
    syntaxHighlighting(highlighting),
    theme,
    typingEffects,
    EditorView.contentAttributes.of({ "aria-label": path }),
  ]
}

export function createEditorState(
  root: string,
  path: string,
  content: string,
  onChange: (state: EditorState) => void,
  isNew = false
) {
  return EditorState.create({
    doc: content,
    // In a new file: between the parentheses of "module name ();".
    selection: isNew ? { anchor: content.indexOf("(") + 1 } : undefined,
    extensions: [
      // Before the line numbers. The space below the code is for its last notes.
      isEditable(path) ? [noteMarks, scrollPastEnd()] : [],
      basicSetup,
      findPanel,
      keymap.of([indentWithTab]),
      indentUnit.of(/^\t/m.test(content) ? "\t" : "    "),
      languageOf(path),
      summonCompletion(root, path),
      verilogCompletion(root, path),
      syntaxHighlighting(highlighting),
      theme,
      typingEffects,
      EditorView.contentAttributes.of({ "aria-label": path }),
      EditorState.readOnly.of(!isEditable(path)),
      EditorView.updateListener.of((update) => onChange(update.state)),
    ],
  })
}
