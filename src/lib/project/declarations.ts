// The names that Verilog declares, for suggestions and for modules that are put in
// a testbench. Works on code without comments and strings, see codeOf.

export type Declaration = {
  name: string
  kind: string // the first word: "input", "reg", "localparam"
  type: string // all of it: "output reg", "localparam signed"
  range: string // "[7:0]", without spaces
  value?: string
  from: number // where the declaration starts
  alone: boolean // the only name in it, without a value
}

const KINDS =
  "input|output|inout|wire|reg|logic|bit|integer|genvar|real|parameter|localparam"
const STARTS = new RegExp(`(?<![\\w$.])(${KINDS})(?![\\w$])`, "g")
const ANOTHER = new RegExp(`^\\s*(?:${KINDS})(?![\\w$])`)
const ITEM = new RegExp(
  `^\\s*((?:(?:${KINDS}|signed|unsigned|int|time|var)(?![\\w$])\\s*)*)((?:\\[[^\\]]*\\]\\s*)*)([A-Za-z_][\\w$]*)\\s*(?:\\[[^\\]]*\\]\\s*)*(?:=([\\s\\S]*))?$`
)

// The parts of a list from `start` on, until it ends.
function itemsFrom(code: string, start: number) {
  const items: string[] = []
  let depth = 0
  let from = start
  let at = start
  for (; at < code.length; at++) {
    const char = code[at]
    if ("([{".includes(char)) depth++
    else if (")]}".includes(char) && depth-- === 0) break
    else if (char === ";") break
    else if (char === "," && depth === 0) {
      items.push(code.slice(from, at))
      from = at + 1
      // The next port has its own type.
      if (ANOTHER.test(code.slice(from, from + 200))) return { items, end: at }
    }
  }
  items.push(code.slice(from, at))
  return { items, end: at }
}

export function declarationsIn(code: string) {
  const found = new Map<string, Declaration>()
  let end = 0
  for (const { 0: kind, index } of code.matchAll(STARTS)) {
    if (index < end) continue
    const list = itemsFrom(code, index + kind.length)
    end = list.end
    let type = kind
    let range = ""
    list.items.forEach((item, position) => {
      const match = ITEM.exec(item)
      if (!match) return
      if (position === 0) {
        type = [kind, ...match[1].split(/\s+/).filter(Boolean)].join(" ")
        range = match[2].replace(/\s/g, "")
      }
      const [, , , name] = match
      const value = match[4]?.trim().replace(/\s+/g, " ")
      // "output [7:0] data;" can be followed by "reg [7:0] data;".
      if (found.has(name)) return
      const alone = list.items.length === 1 && value === undefined
      found.set(name, { name, kind, type, range, value, from: index, alone })
    })
  }
  return found
}
