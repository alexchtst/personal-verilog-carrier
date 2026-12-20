// Header files (.vh) with constants: what is in them, and putting their `include in
// the modules that use them.

import { codeOf } from "./block-pairs.ts"
import { declarationsIn } from "./declarations.ts"
import { fileName } from "./files.ts"

export type Constant = {
  name: string
  kind: string // "localparam", "function" or "define"
  value?: string
}
export type Header = {
  path: string
  name: string // of the file, as it's included
  constants: Constant[] // localparams, parameters and functions
  macros: Constant[]
  includes: string[]
  // An `ifndef around all of it. Constants are then only in the first module that
  // includes it.
  guarded: boolean
}
export type Headers = Map<string, Header> // by name

export const isHeader = (path: string) => /\.s?vh$/i.test(path)

// Without comments. Strings stay, the names of files are in them.
function uncommented(text: string) {
  return text.replace(
    /"(?:\\.|[^"\\\n])*"|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g,
    (part) => (part[0] === '"' ? part : part.replace(/[^\n]/g, " "))
  )
}

// What a file includes itself, and where.
export function includesIn(text: string) {
  return [...uncommented(text).matchAll(/`include\s+"([^"\n]+)"/g)].map(
    ({ 1: path, index, 0: all }) => ({
      name: fileName(path),
      from: index,
      to: index + all.length,
    })
  )
}

export function macrosIn(text: string): Constant[] {
  const code = uncommented(text)
  const guards = new Set(
    [...code.matchAll(/`ifndef\s+(\w+)\s+`define\s+\1\b/g)].map(
      ([, name]) => name
    )
  )
  return [
    ...code.matchAll(
      /`define[ \t]+([A-Za-z_]\w*)(\([^)\n]*\))?((?:[^\n\\]|\\\r?\n|\\)*)/g
    ),
  ]
    .map(([, name, , value]) => ({
      name,
      kind: "define",
      value: value
        .replace(/\\\r?\n/g, " ")
        .trim()
        .replace(/\s+/g, " "),
    }))
    .filter(({ name, value }) => value || !guards.has(name))
}

export function readHeader(path: string, text: string): Header {
  const code = codeOf(text)
  const functions = code.matchAll(
    /\b(?:function|task)\b[^;(]*?([A-Za-z_]\w*)\s*[;(]/g
  )
  // Not what is declared inside a function.
  const outside = code.replace(
    /\b(function|task)\b[\s\S]*?\bend\1\b/g,
    (part) => part.replace(/[^\n]/g, " ")
  )
  return {
    path,
    name: fileName(path),
    constants: [
      ...[...declarationsIn(outside).values()].map(({ name, kind, value }) => ({
        name,
        kind,
        value,
      })),
      ...[...functions].map(([, name]) => ({ name, kind: "function" })),
    ],
    macros: macrosIn(text),
    includes: includesIn(text).map(({ name }) => name),
    guarded: /^\s*`ifndef\s+(\w+)\s+`define\s+\1\b/.test(code),
  }
}

// The headers with these names, and the ones that those include.
export function withNested(names: string[], headers: Headers) {
  const found = new Map<string, Header>()
  const open = [...names]
  for (let name = open.pop(); name !== undefined; name = open.pop()) {
    const header = headers.get(name)
    if (!header || found.has(name)) continue
    found.set(name, header)
    open.push(...header.includes)
  }
  return [...found.values()]
}

// Constants have to be declared inside a module. Macros can be above it, so that
// its ports can use them too. In a header that is still empty, constants are the
// most likely to come.
function isInside(name: string, headers: Headers) {
  const all = withNested([name], headers)
  return (
    all.some(({ constants }) => constants.length > 0) ||
    !all.some(({ macros }) => macros.length > 0)
  )
}

export type ModulePlace = {
  from: number
  body: number // after the ; of its ports
  to: number
}

export function modulesIn(text: string): ModulePlace[] {
  const code = codeOf(text)
  return [...code.matchAll(/\bmodule\b[^;]*;/g)].map(({ index, 0: header }) => {
    const body = index + header.length
    const end = code.indexOf("endmodule", body)
    return { from: index, body, to: end === -1 ? code.length : end }
  })
}

type Insertion = { at: number; insert: string }

// The line for a module, below the `include lines that it starts with.
function insideModule(text: string, { body, to }: ModulePlace, line: string) {
  let at = body
  for (const { from, to: end } of includesIn(text)) {
    if (from >= at && from < to && !codeOf(text.slice(at, from)).trim()) {
      at = end
    }
  }
  const found = text.indexOf("\n", at)
  const lineEnd = found === -1 ? text.length : found
  // A comment can be behind it, code goes to the next line.
  const isLast = !codeOf(text.slice(at, lineEnd)).trim()
  const gap = at === body ? "\n\n" : "\n"
  if (!isLast) return { at, insert: `${gap}    ${line}\n\n` }
  const isRoomy = /^\n[ \t\r]*(\n|$)/.test(text.slice(lineEnd))
  const end = text[lineEnd - 1] === "\r" ? lineEnd - 1 : lineEnd
  return { at: end, insert: `${gap}    ${line}${isRoomy ? "" : "\n"}` }
}

// Below the directives that a file starts with.
function aboveModules(text: string, first: number, line: string): Insertion {
  const start = text.slice(0, first)
  const lines = [
    ...uncommented(start).matchAll(
      /^[ \t]*`(timescale|default_nettype|include|\w+)[^\n]*/gm
    ),
  ]
  const other = lines.findIndex(
    ([, word]) => !["timescale", "default_nettype", "include"].includes(word)
  )
  const last = (other === -1 ? lines : lines.slice(0, other)).at(-1)
  if (!last) return { at: 0, insert: `${line}\n\n` }
  const end = last.index + last[0].trimEnd().length
  return {
    at: end,
    insert: last[1] === "include" ? `\n${line}` : `\n\n${line}`,
  }
}

export const insertInto = (text: string, { at, insert }: Insertion) =>
  text.slice(0, at) + insert + text.slice(at)

// Where the `include of a header goes for one module, why it can't be there, or
// nothing when the module already has it.
export function placeInclude(
  text: string,
  module: ModulePlace,
  name: string,
  headers: Headers
): Insertion | { problem: string } | undefined {
  const modules = modulesIn(text)
  const included = includesIn(text)
    // Constants in another module aren't known in this one.
    .filter(
      ({ from }) =>
        (from >= module.from && from < module.to) ||
        (from < module.from &&
          !modules.some((other) => from >= other.from && from < other.to))
    )
    .map((item) => item.name)
  const known = withNested(included, headers)
  if (known.some((header) => header.name === name) || included.includes(name)) {
    return
  }

  const own = declarationsIn(codeOf(text.slice(module.from, module.to)))
  const macros = new Set(macrosIn(text).map((macro) => macro.name))
  const places = new Map<string, string>()
  for (const { name: file, constants, macros: others } of known) {
    for (const constant of constants) places.set(constant.name, file)
    for (const macro of others) macros.add(macro.name)
  }
  for (const header of withNested([name], headers)) {
    for (const constant of header.constants) {
      if (own.has(constant.name)) {
        return { problem: `It already has its own ${constant.name}.` }
      }
      const place = places.get(constant.name)
      if (place) {
        return { problem: `${constant.name} is also in ${place}.` }
      }
    }
    const macro = header.macros.find((item) => macros.has(item.name))
    if (macro) return { problem: `\`${macro.name} is already defined there.` }
  }
  const line = `\`include "${name}"`
  return isInside(name, headers)
    ? insideModule(text, module, line)
    : aboveModules(text, modules[0].from, line)
}

// Without the `include lines for constants that are outside the modules: every file
// would declare them again in the same place. Nothing when there are none.
function withoutOutside(text: string, name: string, headers: Headers) {
  const constants = withNested([name], headers).flatMap((header) =>
    header.constants.map((constant) => constant.name)
  )
  if (!constants.length) return
  const modules = modulesIn(text)
  const outside = includesIn(text).filter(
    (item) =>
      item.name === name &&
      !modules.some(({ from, to }) => item.from >= from && item.from < to)
  )
  if (!outside.length) return
  const code = codeOf(text)
  for (const { from, body } of modules) {
    const used = new Set(code.slice(from, body).match(/[A-Za-z_][\w$]*/g))
    const constant = constants.find((item) => used.has(item))
    if (constant) {
      return {
        problem: `Its ports use ${constant}, so ${name} can't move into the module.`,
      }
    }
  }
  let result = text
  for (const { from, to } of outside.reverse()) {
    const start = result.lastIndexOf("\n", from - 1) + 1
    const found = result.indexOf("\n", to)
    const end = found === -1 ? result.length : found + 1
    const isAlone =
      !result.slice(start, from).trim() && !result.slice(to, end).trim()
    const before = result.slice(0, isAlone ? start : from)
    let after = result.slice(isAlone ? end : to)
    // Not two empty lines where it was.
    if (isAlone && /(^|\n[ \t]*\n)$/.test(before)) {
      after = after.replace(/^[ \t]*\n/, "")
    }
    result = before + after
  }
  return { text: result }
}

// The text of a file with the headers in every module of it.
export function includeHeaders(
  original: string,
  names: string[],
  headers: Headers
) {
  let text = original.replaceAll("\r\n", "\n")
  const added = new Set<string>()
  const moved = new Set<string>()
  const problems = new Set<string>()
  const count = modulesIn(text).length
  if (!count) problems.add("There is no module in it.")
  // One that includes another one brings that along.
  const order = [...names].sort(
    (a, b) => withNested([b], headers).length - withNested([a], headers).length
  )
  for (const name of count ? order : []) {
    const before = text
    const inside = withoutOutside(text, name, headers)
    if (inside?.problem) {
      problems.add(inside.problem)
      continue
    }
    text = inside?.text ?? text
    let isRefused = false
    for (let index = 0; index < count; index++) {
      const place = placeInclude(text, modulesIn(text)[index], name, headers)
      if (!place) continue
      if ("problem" in place) {
        problems.add(place.problem)
        isRefused = true
        continue
      }
      text = insertInto(text, place)
      if (!inside) added.add(name)
    }
    if (!inside) continue
    // All of it or nothing, a module must not lose its constants.
    if (isRefused) text = before
    else moved.add(name)
  }
  return {
    text: original.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text,
    added: [...added],
    moved: [...moved],
    problems: [...problems],
  }
}
