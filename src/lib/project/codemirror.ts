import { indentWithTab } from "@codemirror/commands"
import {
  HighlightStyle,
  StreamLanguage,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language"
import { tcl } from "@codemirror/legacy-modes/mode/tcl"
import { verilog } from "@codemirror/legacy-modes/mode/verilog"
import { EditorState, type Extension } from "@codemirror/state"
import { EditorView, keymap, scrollPastEnd } from "@codemirror/view"
import { highlightCode, tags } from "@lezer/highlight"
import { basicSetup } from "codemirror"

import { isEditable } from "@/lib/project/files"
import { noteMarks } from "@/lib/notes/note-marks"

function mix(color: string, percent: number) {
  return `color-mix(in oklab, ${color} ${percent}%, transparent)`
}

// Uses the app's colors, so it follows light, dark and neon by itself.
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
  ".cm-searchMatch": { backgroundColor: mix("var(--color-yellow-500)", 35) },
  ".cm-searchMatch-selected": {
    backgroundColor: mix("var(--color-orange-500)", 55),
  },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: mix("var(--color-teal-500)", 35),
  },
  "&.cm-focused .cm-nonmatchingBracket": {
    backgroundColor: mix("var(--color-red-500)", 35),
  },
})

const highlighting = HighlightStyle.define([
  {
    tag: tags.keyword,
    class: "text-blue-700 dark:text-blue-400 neon:text-fuchsia-400",
  },
  {
    tag: tags.comment,
    class: "text-green-700 dark:text-green-500 neon:text-violet-400",
  },
  {
    tag: tags.string,
    class: "text-red-700 dark:text-red-400 neon:text-yellow-300",
  },
  {
    tag: tags.number,
    class: "text-teal-700 dark:text-teal-400 neon:text-lime-300",
  },
  // Operators and system tasks ($display).
  {
    tag: tags.meta,
    class: "text-purple-700 dark:text-purple-400 neon:text-cyan-300",
  },
])

const verilogLanguage = StreamLanguage.define(verilog)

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
  if (/\.(v|vh|sv|svh)$/i.test(path)) return verilogLanguage
  if (/\.(tcl|xdc|sdc)$/i.test(path)) return StreamLanguage.define(tcl)
  return []
}

// Code that is only shown, with the same looks as in the editor.
export function codeViewExtensions(path: string): Extension {
  return [
    basicSetup,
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
    keymap.of([indentWithTab]),
    indentUnit.of("    "),
    languageOf(path),
    syntaxHighlighting(highlighting),
    theme,
    EditorView.contentAttributes.of({ "aria-label": path }),
  ]
}

export function createEditorState(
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
      keymap.of([indentWithTab]),
      indentUnit.of(/^\t/m.test(content) ? "\t" : "    "),
      languageOf(path),
      syntaxHighlighting(highlighting),
      theme,
      EditorView.contentAttributes.of({ "aria-label": path }),
      EditorState.readOnly.of(!isEditable(path)),
      EditorView.updateListener.of((update) => onChange(update.state)),
    ],
  })
}
