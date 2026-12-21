import type { Scope } from "@/lib/flow/flow-design"
import type { Condition, Instance, ModuleTrace } from "@/lib/waves/code-trace"
import type { Wave } from "@/lib/waves/vcd"

// Follows the signals of a simulation through the modules: what drives them, and
// the names of their values.

export type Traces = Map<string, ModuleTrace> // by the name of the module

const labelOf = (path: string, name: string) =>
  path ? `${path}.${name}` : name
const parentOf = (path: string) =>
  path.slice(0, Math.max(path.lastIndexOf("."), 0))

// The module that a part belongs to: itself, or the one around a generate block.
export function moduleAround(scopes: Scope[], path: string) {
  for (let rest = path; rest; rest = parentOf(rest)) {
    const scope = scopes.find((item) => item.path === rest)
    if (scope?.module) return scope
  }
  return scopes[0]
}

// A name in the code as a recorded signal. Those of the part itself go before those
// of the module around it. One in another part counts when it's the only one.
function finder(scopes: Scope[], has: (label: string) => boolean) {
  return function find(scope: Scope, path: string, name: string) {
    const direct = [path, scope.path]
      .map((place) => labelOf(place, name))
      .find(has)
    if (direct) return direct
    const inside = scopes
      .filter(
        (item) => !item.module && moduleAround(scopes, item.path) === scope
      )
      .map((item) => labelOf(item.path, name))
      .filter(has)
    return inside.length === 1 ? inside[0] : undefined
  }
}

// The parts that an instance in the code became, more than one in a generate loop.
const childrenOf = (
  scopes: Scope[],
  scope: Scope,
  { name, module }: Instance
) =>
  scopes.filter(
    (item) =>
      item.module === module &&
      item.name === name &&
      item !== scope &&
      moduleAround(scopes, parentOf(item.path)) === scope
  )

const portOf = (child: Scope, port: string | number) =>
  typeof port === "number"
    ? child.ports[port]
    : child.ports.find(({ name }) => name === port)

// --- Names of values ---

// "RELEASING" for 10 in a signal that the code compares with or sets to constants.
// Signals that are connected share their names.
export function withNames(waves: Wave[], scopes: Scope[], traces: Traces) {
  const byLabel = new Map(waves.map((wave) => [wave.label, wave]))
  const find = finder(scopes, (label) => byLabel.has(label))
  const own = new Map<string, Map<string, string>>()
  const links = new Map<string, Set<string>>()
  function link(a?: string, b?: string) {
    if (!a || !b || a === b) return
    if (byLabel.get(a)!.width !== byLabel.get(b)!.width) return
    links.set(a, (links.get(a) ?? new Set()).add(b))
    links.set(b, (links.get(b) ?? new Set()).add(a))
  }

  for (const scope of scopes) {
    const trace = scope.module && traces.get(scope.module)
    if (!trace) continue
    const values = new Map(
      scope.parameters
        .filter(({ value }) => /^-?\d+$/.test(value))
        .map(({ name, value }) => [name, BigInt(value)])
    )
    for (const [signal, names] of trace.constants) {
      const label = find(scope, scope.path, signal)
      const width = label ? byLabel.get(label)!.width : 0
      if (!label || width < 2) continue
      const found = new Map<string, string>()
      for (const name of names) {
        const value = values.get(name)
        if (value === undefined) continue
        const bits = BigInt.asUintN(width, value)
          .toString(2)
          .padStart(width, "0")
        if (!found.has(bits)) found.set(bits, name)
      }
      if (found.size) own.set(label, found)
    }
    for (const [a, b] of trace.aliases) {
      link(find(scope, scope.path, a), find(scope, scope.path, b))
    }
    for (const instance of trace.instances) {
      for (const child of childrenOf(scopes, scope, instance)) {
        for (const { port, text } of instance.ports) {
          const inner = portOf(child, port)
          if (!inner || !/^\w+$/.test(text)) continue
          const label = labelOf(child.path, inner.name)
          const outer = find(scope, parentOf(child.path), text)
          if (byLabel.has(label)) link(label, outer)
        }
      }
    }
  }

  return waves.map((wave): Wave => {
    if (!own.has(wave.label) && !links.has(wave.label)) return wave
    // Its own names first, then those of what is closest.
    const names = new Map<string, string>()
    const seen = new Set([wave.label])
    for (const label of seen) {
      for (const [bits, name] of own.get(label) ?? []) {
        if (!names.has(bits)) names.set(bits, name)
      }
      links.get(label)?.forEach((other) => seen.add(other))
    }
    // A single one is a limit or a default, not a state.
    return names.size > 1 ? { ...wave, names } : wave
  })
}

// --- What drives a signal ---

export type Source = {
  file?: string
  line: number
  text: string
  clocked?: string
  conditions: (Pick<Condition, "line" | "text"> & { signals: string[] })[]
  signals: string[] // labels, each one can be followed further
}

export function sourcesOf(
  label: string,
  scopes: Scope[],
  traces: Traces,
  has: (label: string) => boolean
): Source[] {
  const path = parentOf(label)
  const name = label.slice(path ? path.length + 1 : 0).replace(/\[.*$/, "")
  const find = finder(scopes, has)
  const scope = moduleAround(scopes, path)
  const trace = scope.module && traces.get(scope.module)
  if (!trace) return []
  const labels = (names: string[]) =>
    names.flatMap((other) => find(scope, path, other) ?? [])

  const found = trace.drivers
    .filter(({ targets }) => targets.includes(name))
    .map(({ line, text, names, conditions, clocked }): Source => ({
      file: scope.file,
      line,
      text,
      clocked,
      conditions: conditions.map(({ line, text, names }) => ({
        line,
        text,
        signals: labels(names),
      })),
      signals: labels(names),
    }))
  // It comes out of a module inside this one.
  for (const instance of trace.instances) {
    for (const { port, names, line, text } of instance.ports) {
      if (!names.includes(name)) continue
      for (const child of childrenOf(scopes, scope, instance)) {
        const inner = portOf(child, port)
        if (inner?.direction !== "output") continue
        found.push({
          file: scope.file,
          line,
          text: `${instance.name}.${inner.name} (${text})`,
          conditions: [],
          signals: [labelOf(child.path, inner.name)].filter(has),
        })
      }
    }
  }
  // It comes from the module around this one.
  const isInput = scope.ports.some(
    (port) => port.name === name && port.direction === "input"
  )
  if (isInput && scope.path) {
    const around = moduleAround(scopes, parentOf(scope.path))
    const instance = traces
      .get(around.module ?? "")
      ?.instances.find(
        (item) => item.name === scope.name && item.module === scope.module
      )
    const connection = instance?.ports.find(
      ({ port }) => portOf(scope, port)?.name === name
    )
    if (connection) {
      found.push({
        file: around.file,
        line: connection.line,
        text: `.${name}(${connection.text})`,
        conditions: [],
        signals: connection.names.flatMap(
          (other) => find(around, parentOf(scope.path), other) ?? []
        ),
      })
    }
  }
  return found
}
