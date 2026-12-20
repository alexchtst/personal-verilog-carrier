// Puts an instance of a module in a testbench: "spi_burst" becomes uut_sb, with
// its signals. Signals that the testbench already has are used, so that modules
// with the same names are connected.

import { rangeOf, withRange, type ModuleInfo } from "../flow/flow-design.ts"
import { codeOf } from "../project/block-pairs.ts"
import { declarationsIn } from "../project/declarations.ts"

// The first letters of its words: spi_burst and SpiBurst are both "sb".
export function shortName(module: string) {
  return module
    .replace(/([a-z\d])([A-Z])/g, "$1_$2")
    .split("_")
    .filter(Boolean)
    .map((word) => word[0])
    .join("")
    .toLowerCase()
}

// "uut_sb", then "uut_sb_1".
export function unitName(module: string, isTaken: (name: string) => boolean) {
  const base = `uut_${shortName(module)}`
  let name = base
  for (let number = 1; isTaken(name); number++) name = `${base}_${number}`
  return name
}

type Change = { from: number; to: number; insert: string }

// Where to declare a signal that is used at `place`: above the block that uses it,
// below the signals that are already there.
function above(code: string, place: number) {
  const before = Math.max(
    code.lastIndexOf(";", place),
    ...[...code.slice(0, place).matchAll(/\bend\w*\b/g)].map(
      ({ index, 0: word }) => index + word.length - 1
    )
  )
  const start = before + 1 + code.slice(before + 1).search(/\S/)
  const line = code.lastIndexOf("\n", start) + 1
  const last = /\n[ \t]*(?:wire|reg|logic)\b[^\n]*;[ \t]*\n[ \t]*\n$/.exec(
    code.slice(0, line)
  )
  if (!last) return { at: line, isFirst: true }
  return {
    at: last.index + 1 + last[0].slice(1).indexOf("\n") + 1,
    isFirst: false,
  }
}

// The changes to the text of a testbench. `cursor` is where it was last edited.
export function summon(
  text: string,
  cursor: number,
  { name: module, ports, parameters }: ModuleInfo,
  isHelper: boolean // a part of the testbench instead of what it tests
): { name: string; changes: Change[]; cursor: number } {
  const code = codeOf(text)
  // Without the pins of other blocks: the o_valid of .o_valid(valid) is free.
  const names = new Set(code.match(/(?<![\w$.])[A-Za-z_]\w*/g))
  const declared = declarationsIn(code)
  const isTaken = (name: string) => names.has(name)
  let name = `u_${module}`
  if (!isHelper) name = unitName(module, isTaken)
  else for (let n = 2; isTaken(name); n++) name = `u_${module}_${n}`

  const changes: Change[] = []
  const own: string[] = [] // the signals that start here
  const earlier = new Map<number, { lines: string[]; isFirst: boolean }>()
  const pins = ports.map((port) => {
    const isInput = port.direction === "input"
    const range = rangeOf(port.width)
    // Its own signal, with the module in front when the name is already used.
    const add = (isFree = false) => {
      let signal = port.name
      if (isFree) names.delete(signal)
      if (isTaken(signal)) signal = `${name.replace(/^u(ut)?_/, "")}_${signal}`
      while (isTaken(signal)) signal += "_"
      const kind = isInput ? "reg" : "wire"
      own.push(`    ${kind} ${withRange(port.width, signal)};`)
      names.add(signal)
      return signal
    }
    const signal = declared.get(port.name)
    if (!signal) {
      // A block above this one is connected to it, so it has to be known there.
      const used = new RegExp(`\\.\\w+\\s*\\(\\s*${port.name}\\s*\\)`).exec(
        code
      )
      // A block below it gets connected by the same name.
      if (!used || used.index > cursor) return [port.name, add(!!used)]
      const { at, isFirst } = above(code, used.index)
      const group = earlier.get(at) ?? { lines: [], isFirst }
      group.lines.push(`    wire ${withRange(port.width, port.name)};\n`)
      earlier.set(at, group)
      return [port.name, port.name]
    }
    if (isInput) return [port.name, port.name]
    // Something else has to drive it: a reg that waited for this module becomes a
    // wire. One that gets values in the testbench itself stays.
    const isDriven = new RegExp(
      `(?<![\\w$.])${port.name}\\s*(?:\\[[^\\]]*\\]\\s*)?(?:<=|=(?!=))`
    ).test(code)
    if (
      signal.kind === "reg" &&
      signal.alone &&
      signal.range === range &&
      !isDriven &&
      port.direction === "output"
    ) {
      const { from } = signal
      const [reg] = /^reg\s*/.exec(code.slice(from)) ?? ["reg"]
      changes.push({ from, to: from + reg.length, insert: "wire " })
      return [port.name, port.name]
    }
    return [port.name, add()]
  })
  for (const [at, { lines, isFirst }] of earlier) {
    const insert = lines.join("") + (isFirst ? "\n" : "")
    changes.push({ from: at, to: at, insert })
  }

  const lines = [
    ...own,
    ...(own.length ? [""] : []),
    parameters.length ? `    ${module} #(` : `    ${module} ${name} (`,
    ...(parameters.length
      ? [
          parameters
            .map(({ name, value }) => `        .${name}(${value})`)
            .join(",\n"),
          `    ) ${name} (`,
        ]
      : []),
    ...(pins.length
      ? [pins.map(([pin, signal]) => `        .${pin}(${signal})`).join(",\n")]
      : []),
    "    );",
  ]

  // At the cursor when that's inside the module, else at its end.
  const header = /\bmodule\b[^;]*;/.exec(code)
  const start = header ? header.index + header[0].length : 0
  const closer = code.lastIndexOf("endmodule")
  const end = closer < start ? text.length : closer
  const isInside = cursor >= start && cursor <= end
  const lineStart = text.lastIndexOf("\n", (isInside ? cursor : end) - 1) + 1
  const found = text.indexOf("\n", isInside ? cursor : end)
  const lineEnd = found === -1 ? text.length : found
  const line = text.slice(lineStart, lineEnd)
  const block = lines.join("\n")
  let change: Change
  // An empty line before and after it.
  const gap = /\S[^\n]*\n$/.test(text.slice(0, lineStart)) ? "\n" : ""
  const below = /^\n[^\n]*\S/.test(text.slice(lineEnd)) ? "\n" : ""
  if (isInside && !line.trim()) {
    change = {
      from: lineStart,
      to: lineEnd,
      insert: gap + block + below,
    }
  } else if (isInside && lineEnd < end) {
    change = { from: lineEnd, to: lineEnd, insert: `\n\n${block}${below}` }
  } else {
    // "module top (); endmodule" on one line too.
    const at = Math.max(start, Math.min(lineStart, end))
    const before = at === lineStart ? "" : "\n"
    change = { from: at, to: at, insert: `${before}\n${block}\n\n` }
  }
  const moved = changes.reduce(
    (sum, { from, to, insert }) =>
      from < change.from ? sum + insert.length - (to - from) : sum,
    0
  )
  return {
    name,
    changes: [...changes, change].sort((a, b) => a.from - b.from),
    cursor: change.from + moved + change.insert.trimEnd().length,
  }
}
