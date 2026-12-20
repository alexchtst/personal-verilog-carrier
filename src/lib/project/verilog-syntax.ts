import type { StreamParser } from "@codemirror/language"
import { verilog } from "@codemirror/legacy-modes/mode/verilog"
import { tags } from "@lezer/highlight"

// The Verilog mode of CodeMirror calls every keyword a keyword and every operator
// and system task meta. This tells more kinds apart, so each can have its own
// color.

const words = (text: string) => new Set(text.split(" "))
const TYPES = words(
  "input output inout wire reg logic integer real time realtime parameter localparam genvar signed unsigned tri supply0 supply1 wand wor bit byte int shortint longint event"
)
const CONTROL = words(
  "always always_comb always_ff always_latch initial assign if else case casex casez endcase default for while repeat forever begin end fork join disable wait return break continue"
)
const EDGES = words("posedge negedge edge or")
const NAMED = words(
  "module macromodule function task interface package program"
)

type State = { inner: unknown; last: string }
const inner = verilog as StreamParser<unknown>

// The mode has no copyState of its own: this is what CodeMirror does then.
function copyInner(state: unknown) {
  if (inner.copyState) return inner.copyState(state)
  if (typeof state !== "object" || !state) return state
  return Object.fromEntries(
    Object.entries(state).map(([key, value]) => [
      key,
      Array.isArray(value) ? value.slice() : value,
    ])
  )
}

export const verilogSyntax: StreamParser<State> = {
  name: "verilog",
  startState: (indentUnit) => ({
    inner: inner.startState!(indentUnit),
    last: "",
  }),
  copyState: ({ inner: state, last }) => ({ inner: copyInner(state), last }),
  indent: (state, textAfter, context) =>
    inner.indent ? inner.indent(state.inner, textAfter, context) : null,
  languageData: inner.languageData,
  token(stream, state) {
    const style = inner.token(stream, state.inner)
    const text = stream.current()
    if (!text.trim()) return style
    const last = state.last
    if (style !== "comment") state.last = text
    switch (style) {
      case "keyword":
        if (TYPES.has(text)) return "vType"
        if (EDGES.has(text)) return "vEdge"
        if (CONTROL.has(text)) return "vControl"
        return "keyword"
      case "meta":
        return text.startsWith("$") ? "vSystem" : "vOperator"
      case "def":
        return text.startsWith("#") ? "number" : "vDirective"
      case "variable":
        if (NAMED.has(last)) return "vDefinition"
        if (last === ".") return "vPort"
        if (/^[A-Z][A-Z0-9_]*$/.test(text)) return "vConstant"
        return style
      default:
        return style
    }
  },
  tokenTable: {
    vType: tags.typeName,
    vControl: tags.controlKeyword,
    vEdge: tags.modifier,
    vSystem: tags.standard(tags.function(tags.variableName)),
    vOperator: tags.operator,
    vDirective: tags.processingInstruction,
    vDefinition: tags.definition(tags.className),
    vPort: tags.propertyName,
    vConstant: tags.constant(tags.variableName),
  },
}
