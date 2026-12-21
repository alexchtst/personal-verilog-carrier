import { isResetName } from "@/lib/behavior/behavior"
import type { Condition, ModuleTrace } from "@/lib/waves/code-trace"

// Finds the state machines in a module: a register that gets a constant depending
// on its own value, directly or through a signal such as next_state.

export type Test = { text: string; isFalse?: boolean } // has to be false
export type Transition = {
  from?: string // undefined for every state
  to: string
  ways: Test[][] // each of these lists is enough, an empty one is always true
}
export type Machine = {
  signal: string
  states: string[] // in the order of the code, the first one after a reset first
  start?: string // after a reset
  transitions: Transition[]
  unclear: number[] // lines that give it a value that isn't a state
}

const opens = "([{"
const closes = ")]}"

// The places of `wanted` outside brackets.
function flatPlaces(text: string, wanted: string) {
  const places: number[] = []
  let depth = 0
  for (let at = 0; at < text.length; at++) {
    if (opens.includes(text[at])) depth++
    else if (closes.includes(text[at])) depth--
    else if (!depth && text.startsWith(wanted, at)) {
      places.push(at)
      at += wanted.length - 1
    }
  }
  return places
}

function split(text: string, separator: string) {
  const parts: string[] = []
  let start = 0
  for (const at of flatPlaces(text, separator)) {
    parts.push(text.slice(start, at))
    start = at + separator.length
  }
  return [...parts, text.slice(start)].map((part) => part.trim())
}

// "((a && b))" -> "a && b"
export function bare(text: string): string {
  const inner = text.trim()
  if (inner[0] !== "(") return inner
  let depth = 0
  for (let at = 0; at < inner.length; at++) {
    if (inner[at] === "(") depth++
    else if (inner[at] === ")" && --depth === 0) {
      return at === inner.length - 1 ? bare(inner.slice(1, -1)) : inner
    }
  }
  return inner
}

// "done ? IDLE : RUN" as every value with what has to be true for it.
function valuesOf(text: string, tests: Test[] = []): [string, Test[]][] {
  const value = bare(text)
  const question = flatPlaces(value, "?").at(0)
  if (question === undefined) return [[value, tests]]
  const test = value.slice(0, question)
  let depth = 0
  const rest = value.slice(question + 1)
  const marks = [
    ...flatPlaces(rest, "?").map((at) => ({ at, step: 1 })),
    ...flatPlaces(rest, ":").map((at) => ({ at, step: -1 })),
  ].sort((a, b) => a.at - b.at)
  const colon = marks.find(({ step }) => (depth += step) < 0)?.at
  if (colon === undefined) return [[value, tests]]
  return [
    ...valuesOf(rest.slice(0, colon), [...tests, { text: test }]),
    ...valuesOf(rest.slice(colon + 1), [
      ...tests,
      { text: test, isFalse: true },
    ]),
  ]
}

const isConstantName = (text: string) => /^`?[A-Z][A-Z0-9_]*$/.test(text)
const isNumber = (text: string) =>
  /^(\d+|\d*\s*'[sS]?[bodhBODH]\s*[\da-fA-F_]+)$/.test(text)

export function machinesOf(trace: ModuleTrace): Machine[] {
  const assigned = new Map<
    string,
    {
      value: string
      line: number
      conditions: Condition[]
      clocked?: string
    }[]
  >()
  for (const driver of trace.drivers) {
    const [target] = driver.targets
    const found = /^(\w+)\s*<?=\s*([\s\S]*)$/.exec(driver.text)
    if (driver.targets.length !== 1 || found?.[1] !== target) continue
    assigned.set(target, [
      ...(assigned.get(target) ?? []),
      { ...driver, value: bare(found[2]) },
    ])
  }
  const machines: Machine[] = []
  for (const [signal, own] of assigned) {
    if (!own.some(({ clocked }) => clocked)) continue
    const machine = machineOf(signal)
    if (machine) machines.push(machine)
  }
  return machines

  function machineOf(signal: string): Machine | undefined {
    const own = assigned.get(signal)!
    // next_state, in code with a separate block for it.
    const next = own.find(
      ({ clocked, value }) => clocked && value !== signal && assigned.has(value)
    )?.value
    const moves = [
      ...own.filter(({ value }) => value !== next),
      ...(next ? assigned.get(next)! : []),
    ]

    const labels = new Set(
      trace.drivers
        .flatMap(({ conditions }) => conditions)
        .filter(({ test, labels }) => labels && bare(test) === signal)
        .sort((a, b) => a.line - b.line)
        .flatMap(({ labels }) => labels!)
    )
    const isState = (text: string) =>
      labels.has(text) ||
      (isConstantName(text) && !assigned.has(text)) ||
      (labels.size > 0 && isNumber(text))

    // "state == IDLE" -> ["IDLE"], also for more of them with || in between.
    function statesIn(text: string): string[] | undefined {
      const parts = split(bare(text), "||")
      if (parts.length > 1) {
        const all = parts.map(statesIn)
        return all.every((item) => item) ? all.flat().map(String) : undefined
      }
      const sides = split(bare(text), "==").map(bare)
      if (sides.length !== 2) return
      const other = sides.find((side) => side !== signal)
      if (!sides.includes(signal) || !other || !isState(other)) return
      return [other]
    }

    let start: string | undefined
    const unclear = new Set<number>()
    const found: {
      from?: string[] // any of these
      not: string[] // none of these
      isDefault?: boolean
      to: string
      tests: Test[]
    }[] = []
    for (const { value, line, conditions, clocked } of moves) {
      for (const [to, choices] of valuesOf(value)) {
        if (to === signal || to === next) continue
        let from: string[] | undefined
        const not: string[] = []
        let isDefault = false
        let isReset = false
        const tests: Test[] = []
        function add({ text, isFalse }: Test) {
          const states = statesIn(text)
          if (states && isFalse) not.push(...states)
          else if (states) from = states
          else if (isFalse) tests.push({ text: bare(text), isFalse })
          else {
            const parts = split(bare(text), "&&")
            if (parts.length > 1) parts.forEach((part) => add({ text: part }))
            else tests.push({ text: parts[0] })
          }
        }
        for (const { test, isElse, labels, names } of conditions) {
          if (labels && bare(test) === signal) {
            if (labels.length) from = labels
            else isDefault = true
          } else if (labels) {
            tests.push({
              text: labels.length
                ? labels.map((label) => `${test} == ${label}`).join(" || ")
                : `other ${test}`,
            })
          } else if (!from && !isDefault && names.some(isResetName)) {
            isReset ||= !isElse
          } else {
            add({ text: test, isFalse: isElse })
          }
        }
        choices.forEach(add)

        if (!isState(to)) {
          unclear.add(line)
        } else if (isReset || (!clocked && !next && !conditions.length)) {
          start ??= to
        } else if (clocked || from || isDefault || tests.length) {
          found.push({ from, not, isDefault, to, tests })
        }
      }
    }

    const states = [
      ...new Set([
        ...(start ? [start] : []),
        ...labels,
        ...found.flatMap(({ from = [], to }) => [...from, to]),
      ]),
    ]
    const transitions: Transition[] = []
    for (const { from, not, isDefault, to, tests } of found) {
      const sources = from
        ? from
        : isDefault
          ? states.filter((state) => !labels.has(state))
          : not.length
            ? states.filter((state) => !not.includes(state))
            : [undefined]
      for (const source of sources) {
        const same = transitions.find(
          (item) => item.from === source && item.to === to
        )
        if (same) same.ways.push(tests)
        else transitions.push({ from: source, to, ways: [tests] })
      }
    }
    const isMachine =
      states.length > 1 &&
      transitions.some(({ from, to }) => from && from !== to)
    if (!isMachine) return
    return { signal, states, start, transitions, unclear: [...unclear] }
  }
}

const opposites: Record<string, string> = {
  "==": "!=",
  "!=": "==",
  "<": ">=",
  ">=": "<",
  ">": "<=",
  "<=": ">",
}

// "a == b" -> "a != b"
function opposite(text: string) {
  if (split(text, "&&").length > 1 || split(text, "||").length > 1) {
    return `!(${text})`
  }
  const [left, sign, right, ...more] = text.split(
    /\s*([=!]==|[=!<>]=|<<|>>|<|>)\s*/
  )
  if (right && !more.length && opposites[sign] && !/[?&|^]/.test(text)) {
    return `${left} ${opposites[sign]} ${right}`
  }
  if (/^[!~][^&|^]/.test(text)) return bare(text.slice(1))
  return /^`?[\w.]+(\[[^\]]*\])?$/.test(text) ? `!${text}` : `!(${text})`
}

// One way as text. In short, without what had to be false before an else.
export function wayText(tests: Test[], isShort: boolean) {
  const needed = tests.filter(({ isFalse }) => !isFalse)
  const shown = isShort && needed.length ? needed : tests
  const texts = shown.map(({ text, isFalse }) =>
    isFalse ? opposite(text) : text
  )
  return [...new Set(texts)]
    .map((text) =>
      shown.length > 1 && split(text, "||").length > 1 ? `(${text})` : text
    )
    .join(" && ")
}
