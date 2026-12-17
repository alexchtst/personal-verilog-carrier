import { StateEffect, StateField } from "@codemirror/state"
import {
  Decoration,
  EditorView,
  WidgetType,
  type DecorationSet,
} from "@codemirror/view"

// Values of signals behind the lines of code that use them.

// The names on every line of a module, without those in comments, strings and
// numbers, and without port names such as .clk( ).
export function namesPerLine(code: string, module: string) {
  const blank = (found: string) => found.replace(/[^\n]/g, " ")
  const text = code.replace(
    /"(?:\\.|[^"\\\n])*"|\/\/.*|\/\*[\s\S]*?\*\//g,
    blank
  )
  const start = new RegExp(
    `\\bmodule\\s+(?:(?:automatic|static)\\s+)?${module}\\b`
  ).exec(text)
  if (!start) return
  const length = text.slice(start.index).search(/\bendmodule\b/)
  const end = length === -1 ? text.length : start.index + length
  const first = text.slice(0, start.index).split("\n").length
  const lines = text.slice(start.index, end).split("\n")
  return {
    first, // the line the module starts on, from 1
    names: lines.map((line) => [
      ...new Set(
        [...line.matchAll(/(?<![\w$.`'])[A-Za-z_]\w*/g)].map(([name]) => name)
      ),
    ]),
  }
}

export type CodeValue = {
  name: string
  text: string
  isChanged: boolean
  color?: string
}

class ValuesWidget extends WidgetType {
  readonly values: CodeValue[]
  constructor(values: CodeValue[]) {
    super()
    this.values = values
  }
  eq({ values }: ValuesWidget) {
    return (
      values.length === this.values.length &&
      values.every((value, index) => {
        const other = this.values[index]
        return (
          value.name === other.name &&
          value.text === other.text &&
          value.isChanged === other.isChanged
        )
      })
    )
  }
  toDOM() {
    const element = document.createElement("span")
    element.className = "cm-values"
    for (const { name, text, isChanged, color } of this.values) {
      const item = element.appendChild(document.createElement("span"))
      item.className = isChanged ? "cm-value cm-value-changed" : "cm-value"
      item.append(`${name} `)
      const value = item.appendChild(document.createElement("b"))
      if (color) value.className = color
      value.textContent = text
    }
    return element
  }
}

// By line number.
export const setCodeValues = StateEffect.define<Map<number, CodeValue[]>>()

export const codeValues = [
  StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(decorations, transaction) {
      for (const effect of transaction.effects) {
        if (!effect.is(setCodeValues)) continue
        const doc = transaction.newDoc
        decorations = Decoration.set(
          [...effect.value]
            .filter(([line]) => line <= doc.lines)
            .sort(([a], [b]) => a - b)
            .map(([line, values]) =>
              Decoration.widget({
                widget: new ValuesWidget(values),
                side: 1,
              }).range(doc.line(line).to)
            )
        )
      }
      return decorations
    },
    provide: (field) => EditorView.decorations.from(field),
  }),
  EditorView.theme({
    ".cm-values": {
      marginLeft: "2rem",
      fontSize: "0.6875rem",
      color: "var(--muted-foreground)",
      userSelect: "none",
    },
    ".cm-value": {
      marginRight: "0.375rem",
      padding: "0.0625rem 0.375rem",
      borderRadius: "0.25rem",
      backgroundColor: "var(--muted)",
    },
    ".cm-value b": { fontWeight: "500" },
    ".cm-value b:not([class])": { color: "var(--foreground)" },
    ".cm-value-changed": {
      backgroundColor:
        "color-mix(in oklab, var(--color-sky-500) 28%, transparent)",
    },
  }),
]
