// What the code of a module does with its signals: where each one gets its value,
// under which conditions, and which constants it's compared with. For following a
// signal from the waves to the code.

import { codeOf } from "../project/block-pairs.ts"
import { isKeyword } from "../project/verilog.ts"

type Token = { text: string; at: number }

export type Condition = {
  line: number
  text: string // "if (i_start)", "case (state) IDLE"
  names: string[]
  // What it tests: "i_start", or "state" for a case.
  test: string
  isElse?: boolean // the test has to be false
  labels?: string[] // of a case, empty for its default
}

export type Driver = {
  targets: string[]
  line: number
  text: string // "o_addr <= o_addr + 1'b1"
  names: string[] // what it's made of
  conditions: Condition[]
  clocked?: string // "posedge clk"
}

export type Instance = {
  name: string
  module: string
  line: number
  // By port, or by position when the code has no names.
  ports: {
    port: string | number
    line: number
    text: string
    names: string[]
  }[]
}

export type ModuleTrace = {
  drivers: Driver[]
  instances: Instance[]
  constants: Map<string, Set<string>> // the names that a signal is compared with
  aliases: [string, string][] // signals that get the same value
}

const TOKEN =
  /[A-Za-z_][\w$]*|`\w+|\$\w+|\d*\s*'[sS]?[bodhBODH]\s*[\da-fA-FxXzZ_?]+|\d[\d_.]*|<<<|>>>|===|!==|[<>=!+\-*/%&|^]=|<<|>>|&&|\|\||[^\s]/g

const isName = (text = "") => /^[A-Za-z_]/.test(text) && !isKeyword(text)
const opens = "([{"
const closes = ")]}"

export function traceModule(
  source: string,
  module: string
): ModuleTrace | undefined {
  const code = codeOf(source)
  const start = new RegExp(
    `\\bmodule\\s+(?:(?:automatic|static)\\s+)?${module}\\b`
  ).exec(code)
  if (!start) return
  const length = code.slice(start.index).search(/\bendmodule\b/)
  const end = length === -1 ? code.length : start.index + length
  const tokens: Token[] = [...code.slice(start.index, end).matchAll(TOKEN)].map(
    ({ 0: text, index }) => ({ text, at: index + start.index })
  )

  // Line numbers, found by halving.
  const lineStarts = [0]
  for (
    let at = source.indexOf("\n");
    at !== -1;
    at = source.indexOf("\n", at + 1)
  )
    lineStarts.push(at + 1)
  function lineAt(at: number) {
    let low = 0
    let high = lineStarts.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (lineStarts[middle] <= at) low = middle + 1
      else high = middle
    }
    return low
  }

  const drivers: Driver[] = []
  const instances: Instance[] = []
  const constants = new Map<string, Set<string>>()
  const aliases: [string, string][] = []
  let index = 0
  const peek = (offset = 0) => tokens[index + offset]?.text
  const isDone = () => index >= tokens.length

  const textOf = (from: number, to: number) =>
    from < to
      ? source
          .slice(
            tokens[from].at,
            tokens[to - 1].at + tokens[to - 1].text.length
          )
          .replace(/\/\/.*|\/\*[\s\S]*?\*\//g, " ")
          .replace(/\s+/g, " ")
      : ""
  const namesIn = (from: number, to: number) => [
    ...new Set(
      tokens
        .slice(from, to)
        .filter(
          ({ text }, at) => isName(text) && tokens[from + at - 1]?.text !== "."
        )
        .map(({ text }) => text)
    ),
  ]

  function compare(signal: string, constant: string) {
    const found = constants.get(signal) ?? new Set()
    constants.set(signal, found.add(constant))
  }

  // The index after the bracket that closes the one at `from`.
  function afterBracket(from: number) {
    let depth = 0
    for (let at = from; at < tokens.length; at++) {
      const { text } = tokens[at]
      if (opens.includes(text)) depth++
      else if (closes.includes(text) && --depth === 0) return at + 1
    }
    return tokens.length
  }
  // The first of `wanted` outside brackets, or the end of the statement.
  function findFlat(from: number, wanted: string[]) {
    for (let at = from; at < tokens.length; at++) {
      const { text } = tokens[at]
      if (wanted.includes(text) || text === ";") return at
      if (opens.includes(text)) at = afterBracket(at) - 1
    }
    return tokens.length
  }
  function skipTo(text: string) {
    while (!isDone() && peek() !== text) index++
    index++
  }

  function addDriver(
    from: number,
    to: number,
    conditions: Condition[],
    clocked?: string,
    first = from
  ) {
    const equals = findFlat(from, ["=", "<="])
    if (equals >= to) return
    // Names in an index choose the bit, they aren't driven.
    const targets: string[] = []
    const indexes: string[] = []
    let depth = 0
    for (let at = from; at < equals; at++) {
      const { text } = tokens[at]
      if (text === "[") depth++
      else if (text === "]") depth--
      else if (isName(text)) (depth ? indexes : targets).push(text)
    }
    const names = namesIn(equals + 1, to)
    drivers.push({
      targets,
      line: lineAt(tokens[first].at),
      text: textOf(first, to),
      names: [...new Set([...names, ...indexes])],
      conditions,
      clocked,
    })
    // "state <= IDLE" and "state <= done ? IDLE : RUN", not "count <= count + STEP".
    if (targets.length !== 1 || equals !== from + 1) return
    const isValue = !tokens
      .slice(equals + 1, to)
      .some(({ text }) => /^[+\-*/%&|^[{]$|^<<|^>>/.test(text))
    if (!isValue) return
    for (const name of names) compare(targets[0], name)
    if (to === equals + 2 && names.length) aliases.push([targets[0], names[0]])
  }

  function condition(from: number, to: number): Condition {
    return {
      line: lineAt(tokens[from].at),
      text: textOf(from, to),
      names: namesIn(from, to),
      test: textOf(from + 2, to - 1),
    }
  }
  function partsOf(from: number, to: number) {
    const parts: string[] = []
    while (from < to) {
      const comma = Math.min(findFlat(from, [","]), to)
      parts.push(textOf(from, comma))
      from = comma + 1
    }
    return parts
  }

  function statement(conditions: Condition[], clocked?: string) {
    if (isDone()) return
    const word = peek()!
    if (word === ";") {
      index++
    } else if (word === "begin" || word === "fork") {
      const last =
        word === "begin" ? ["end"] : ["join", "join_any", "join_none"]
      index++
      if (peek() === ":") index += 2
      while (!isDone() && !last.includes(peek()!)) {
        const before = index
        statement(conditions, clocked)
        if (index === before) index++
      }
      index++
      if (peek() === ":") index += 2
    } else if (word === "if") {
      const from = index
      index = afterBracket(index + 1)
      const own = condition(from, index)
      statement([...conditions, own], clocked)
      if (peek() === "else") {
        index++
        const not = { ...own, text: `else of ${own.text}`, isElse: true }
        statement([...conditions, not], clocked)
      }
    } else if (/^case[xz]?$/.test(word)) {
      const from = index
      index = afterBracket(index + 1)
      const head = condition(from, index)
      const [subject] = head.names
      const isPlain = index - from === 4 && !!subject
      while (!isDone() && peek() !== "endcase") {
        const label = index
        const colon = findFlat(index, [":"])
        const isDefault = peek() === "default"
        if (isDefault) index += peek(1) === ":" ? 2 : 1
        else index = colon + 1
        const names = namesIn(label, colon)
        if (isPlain && peek(-1) === ":") {
          for (const name of names)
            if (name !== "default") compare(subject, name)
        }
        statement(
          [
            ...conditions,
            {
              line: lineAt(tokens[label].at),
              text: `${head.text} ${textOf(label, Math.min(colon, label + 12))}`,
              names: [...new Set([...head.names, ...names])],
              test: head.test,
              labels: isDefault ? [] : partsOf(label, colon),
            },
          ],
          clocked
        )
        if (index === label) index++
      }
      index++
    } else if (["for", "while", "repeat", "foreach"].includes(word)) {
      index = afterBracket(index + 1)
      statement(conditions, clocked)
    } else if (word === "forever" || word === "unique" || word === "priority") {
      index++
      statement(conditions, clocked)
    } else if (word === "@" || word === "#") {
      index = peek(1) === "(" ? afterBracket(index + 1) : index + 2
      statement(conditions, clocked)
    } else {
      const from = index
      index = findFlat(index, [])
      addDriver(from, index, conditions, clocked)
      index++
    }
  }

  function instance() {
    const module = peek()!
    const line = lineAt(tokens[index].at)
    index++
    if (peek() === "#") index = afterBracket(index + 1)
    while (isName(peek())) {
      const name = peek()!
      index++
      while (peek() === "[") index = afterBracket(index)
      if (peek() !== "(") break
      const last = afterBracket(index) - 1
      const ports: Instance["ports"] = []
      index++
      for (let position = 0; index < last; position++) {
        const comma = Math.min(findFlat(index, [","]), last)
        if (peek() === "." && isName(peek(1))) {
          const isShort = peek(2) !== "("
          const [from, to] = isShort
            ? [index + 1, index + 2]
            : [index + 3, comma - 1]
          ports.push({
            port: peek(1)!,
            line: lineAt(tokens[index].at),
            text: textOf(from, to),
            names: namesIn(from, to),
          })
        } else if (comma > index) {
          ports.push({
            port: position,
            line: lineAt(tokens[index].at),
            text: textOf(index, comma),
            names: namesIn(index, comma),
          })
        }
        index = comma + 1
      }
      instances.push({ name, module, line, ports })
      index = last + 1
      if (peek() === ",") index++
    }
    skipTo(";")
  }

  // Past "module name #( ) ( );".
  index = Math.min(findFlat(0, []) + 1, tokens.length)
  while (!isDone()) {
    const word = peek()!
    if (word === "assign") {
      index++
      if (peek() === "#") index = afterBracket(index + 1)
      while (!isDone()) {
        const comma = findFlat(index, [","])
        addDriver(index, comma, [])
        index = comma + 1
        if (tokens[comma]?.text !== ",") break
      }
    } else if (/^always|^initial$/.test(word)) {
      index++
      let clocked: string | undefined
      if (peek() === "@") {
        const to = peek(1) === "(" ? afterBracket(index + 1) : index + 2
        clocked = /\b(?:pos|neg)edge\s+\w+/.exec(textOf(index, to))?.[0]
        index = to
      }
      statement([], clocked)
    } else if (["wire", "logic", "tri", "wand", "wor"].includes(word)) {
      // "wire done = count == LAST;"
      const from = index
      const to = findFlat(index, [])
      let at = index + 1
      while (at < to) {
        const comma = Math.min(findFlat(at, [","]), to)
        const equals = findFlat(at, ["="])
        if (equals < comma) {
          addDriver(
            equals - 1,
            comma,
            [],
            undefined,
            at === from + 1 ? from : at
          )
        }
        at = comma + 1
      }
      index = to + 1
    } else if (word === "function" || word === "task") {
      skipTo(word === "function" ? "endfunction" : "endtask")
    } else if (word === "if" || word === "for" || /^case[xz]?$/.test(word)) {
      index = afterBracket(index + 1)
    } else if (
      ["generate", "endgenerate", "begin", "end", "else", "endcase"].includes(
        word
      )
    ) {
      index++
      if (peek() === ":") index += 2
    } else if (
      isName(word) &&
      (peek(1) === "#" || isName(peek(1))) &&
      !word.startsWith("`")
    ) {
      instance()
    } else if (isName(word) && peek(1) === ":") {
      index += 2 // a label of a generate case
    } else if (word === "default" || /^\d|^`/.test(word)) {
      index++
    } else {
      index = findFlat(index, []) + 1
    }
  }

  tokens.forEach(({ text }, at) => {
    if (!/^[=!]==?$/.test(text)) return
    const [left, right] = [tokens[at - 1]?.text, tokens[at + 1]?.text]
    if (!isName(left) || !isName(right)) return
    compare(left, right)
    compare(right, left)
  })
  return { drivers, instances, constants, aliases }
}
