// Shared by the app and server/behavior.ts. A trigger is a module that drives the
// module under test in the Behavior Inspector. It's made with the helper, where each
// output is a pulse, a constant or words one after the other, or written as Verilog.

import {
  clockFor,
  isClockName,
  newStimulus,
  dataOf,
  isStream,
  parseValue,
  stimulusError,
  type StartEvent,
  type Stimulus,
} from "./behavior.ts"
import {
  DEFAULT_CYCLES,
  connectionProblem,
  hasConnection,
  withRange,
  type FlowEdge,
  type FlowNode,
  type ModuleNode,
  type Port,
} from "../flow/flow-design.ts"
import { moduleNameError } from "../project/verilog.ts"
import { hasEnd, streamVerilog } from "./stream.ts"

export type Output = { name: string; width: number; drive: Stimulus }

export type Trigger = {
  id: string
  name: string // of the module and its instance
  position: { x: number; y: number }
  outputs: Output[]
  // Once it's written by hand: the code, and the ports that were found in it.
  code?: string
  ports?: Port[]
  error?: string
}

// What is on the canvas around one module. Saved in behavior/<module>/setup.json.
export type Bench = {
  params: Record<string, string> // only the changed ones
  cycles: number
  primary?: string // the name of the clock that counts the cycles
  position: { x: number; y: number } // of the module
  triggers: Trigger[]
  edges: Pick<
    FlowEdge,
    "id" | "source" | "sourceHandle" | "target" | "targetHandle" | "data"
  >[]
}

export const INSTANCE = "dut" // the module under test, also as an id

// The first version had more ways to drive an output, and a constant had no start.
type OldDrive =
  | Stimulus
  | { kind: "constant"; value: string; from?: string; idle?: string }
  | { kind: "reset"; activeLow: boolean; from: string; to: string }
  | { kind: "list"; values: string; repeat: boolean }
  | { kind: "steps" }
  | { kind: "random" }

function currentDrive(drive: OldDrive & { clock?: string }, name: string) {
  const { clock } = drive
  const own = clock ? { clock } : {}
  const constant = (value: string) => ({
    ...own,
    kind: "constant" as const,
    value,
    from: "0",
    idle: "0",
  })
  // These two have the same name as a newer kind.
  if (drive.kind === "list" && "every" in drive) return drive as Stimulus
  if (drive.kind === "random" && "seed" in drive) return drive
  switch (drive.kind) {
    case "reset": {
      const { from, to, activeLow } = drive
      const [idle, value] = activeLow ? ["1", "0"] : ["0", "1"]
      const cycles = String(Number(to) - Number(from))
      if (!(Number(cycles) > 0)) {
        return constant(idle)
      }
      const kind = "pulse" as const
      return { ...own, kind, idle, value, from, cycles, every: "" }
    }
    case "list": {
      // "0*10, 1" is 0 for ten cycles, then 1 until the end.
      const [first, second, rest] = drive.values
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((item) => item.split("*"))
      if (!second) {
        return constant(first?.[0] ?? "0")
      }
      return {
        ...own,
        kind: "pulse" as const,
        idle: first[0],
        value: second[0],
        from: first[1] ?? "1",
        cycles: rest ? (second[1] ?? "1") : "",
        every: "",
      }
    }
    case "steps":
      return { ...own, ...newStimulus("pulse", name) }
    case "random":
      return { ...own, ...newStimulus("counter", name) }
    case "counter":
      return { ...drive, from: drive.from ?? "0" }
    case "constant":
      return { ...drive, from: drive.from ?? "0", idle: drive.idle ?? "0" }
    default:
      return drive
  }
}

export function completeBench(saved?: Partial<Bench>): Bench {
  const { params, cycles, primary, position, triggers, edges } = saved ?? {}
  const isBench = Array.isArray(triggers) && Array.isArray(edges)
  return {
    params: params ?? {},
    cycles: cycles ?? DEFAULT_CYCLES,
    primary,
    position: position ?? { x: 420, y: 0 },
    triggers: isBench
      ? triggers.map(({ id, name, position, outputs, code, ports, error }) => ({
          id,
          name,
          position,
          outputs: outputs.map((output) => ({
            ...output,
            drive: currentDrive(output.drive, output.name),
          })),
          ...(code !== undefined && { code, ports, error }),
        }))
      : [],
    edges: isBench ? edges : [],
  }
}

const inputsOf = (ports: Port[]) =>
  ports.filter(({ direction }) => direction === "input")

// Every clock that a trigger makes.
export function clockNames(triggers: Trigger[]) {
  const names = triggers.flatMap(({ code, outputs, ports = [] }) =>
    code === undefined
      ? outputs
          .filter(({ drive }) => drive.kind === "clock")
          .map(({ name }) => name)
      : ports
          .filter(
            ({ name, width, direction }) =>
              direction === "output" && width === 1 && isClockName(name)
          )
          .map(({ name }) => name)
  )
  return [...new Set(names)]
}

// The clock that something runs on: the chosen one, or else the trigger's own.
export function clockIn(
  trigger: Trigger,
  clocks: string[],
  chosen?: string
): string | undefined {
  const own = trigger.outputs.find(({ drive }) => drive.kind === "clock")?.name
  return clocks.find((name) => name === chosen) ?? own ?? clocks.at(0)
}

// A constant only when it has to wait for its start.
export const needsClock = (drive: Stimulus) =>
  drive.kind === "pulse" ||
  isStream(drive) ||
  (drive.kind === "constant" && (!!drive.after || Number(drive.from) > 0))

// The signals that an output waits for.
export function signalsOf(drive: Stimulus) {
  const signals: Pick<StartEvent, "signal" | "width">[] = []
  if ("after" in drive && drive.after) signals.push(drive.after)
  if (isStream(drive) && drive.ready) {
    signals.push({ signal: drive.ready, width: 1 })
  }
  return signals
}

// The helper's triggers get the clocks of other triggers that they need, and the
// signals that they wait for.
export function portsOf(trigger: Trigger, clocks: string[]): Port[] {
  if (trigger.code !== undefined) return trigger.ports ?? []
  const { outputs } = trigger
  const ports = outputs.map(({ name, width }): Port => ({
    name,
    width,
    direction: "output",
  }))
  for (const { drive } of outputs) {
    const clock = needsClock(drive) && clockIn(trigger, clocks, drive.clock)
    if (!clock || ports.some(({ name }) => name === clock)) continue
    ports.push({ name: clock, width: 1, direction: "input" })
  }
  for (const { signal, width } of outputs.flatMap(({ drive }) =>
    signalsOf(drive)
  )) {
    if (!signal || ports.some(({ name }) => name === signal)) continue
    ports.push({ name: signal, width, direction: "input" })
  }
  return ports
}

// The blocks on the canvas, as the flow generator knows them.
export function benchNodes(
  module: string,
  ports: Port[],
  bench: Bench,
  error?: string
): ModuleNode[] {
  const clocks = clockNames(bench.triggers)
  return [
    {
      id: INSTANCE,
      type: "module",
      position: bench.position,
      data: { module, name: INSTANCE, params: bench.params, ports, error },
    },
    ...bench.triggers.map((trigger): ModuleNode => ({
      id: trigger.id,
      type: "module",
      position: trigger.position,
      data: {
        module: trigger.name,
        name: trigger.name,
        params: {},
        ports: portsOf(trigger, clocks),
        error: trigger.error,
      },
    })),
  ]
}

// An event on an output of the module has the width of that output.
function withWidths(drive: Stimulus, ports: Port[]): Stimulus {
  if (!("after" in drive) || !drive.after) return drive
  const { signal, width } = drive.after
  const found = ports.find(
    ({ name, direction }) => name === signal && direction === "output"
  )
  if (!found || found.width === width) return drive
  return { ...drive, after: { ...drive.after, width: found.width } }
}

// After a change: outputs get the width of what they drive, connections to pins
// that are gone are removed, and new pins are connected to the same name.
export function settle(
  module: string,
  ports: Port[],
  bench: Bench,
  before?: FlowNode[]
): Bench {
  const triggers = bench.triggers.map((trigger) => ({
    ...trigger,
    outputs: trigger.outputs.map((output) => {
      const edge = bench.edges.find(
        (item) =>
          item.source === trigger.id &&
          item.sourceHandle === output.name &&
          item.target === INSTANCE
      )
      const name = edge?.targetHandle ?? output.name
      const width = ports.find((port) => port.name === name)?.width
      const drive = withWidths(output.drive, ports)
      return { ...output, drive, width: width ?? output.width }
    }),
  }))
  const nodes = benchNodes(module, ports, { ...bench, triggers })
  const edges: Bench["edges"] = []
  const design = { nodes, edges, probes: [], cycles: bench.cycles }
  for (const edge of bench.edges) {
    if (!connectionProblem(design, edge)) edges.push(edge)
  }
  const known = new Set(
    before?.flatMap(({ id, type, data }) =>
      type === "module" ? data.ports.map(({ name }) => `${id} ${name}`) : []
    )
  )
  for (const { id, data } of nodes) {
    for (const { name, direction } of data.ports) {
      if (direction === "output" || hasConnection(edges, id, name)) continue
      const sources = nodes.filter(
        (node) =>
          node.id !== id &&
          node.data.ports.some(
            (port) => port.name === name && port.direction === "output"
          )
      )
      for (const source of sources) {
        // A line that was removed by hand stays away.
        if (known.has(`${id} ${name}`) && known.has(`${source.id} ${name}`)) {
          continue
        }
        const edge = {
          id: `${source.id} ${name} ${id}`,
          source: source.id,
          sourceHandle: name,
          target: id,
          targetHandle: name,
        }
        if (connectionProblem(design, edge)) continue
        edges.push(edge)
        break
      }
    }
  }
  return { ...bench, triggers, edges }
}

export function freeInputs(ports: Port[], bench: Bench) {
  return inputsOf(ports).filter(
    ({ name }) => !hasConnection(bench.edges, INSTANCE, name)
  )
}

// Drives the given inputs. Clocks and resets are known by their names, the others
// with one bit get a pulse after the reset. A valid gets data that goes with it.
export function newTrigger(
  inputs: Port[],
  bench: Bench,
  isTaken: (name: string) => boolean
): Trigger {
  let number = 1
  const names = bench.triggers.map(({ name }) => name)
  while (names.includes(`trigger_${number}`) || isTaken(`trigger_${number}`)) {
    number++
  }
  const others = clockNames(bench.triggers)
  const clockInputs = inputs.filter(
    ({ name, width }) => width === 1 && isClockName(name)
  )
  const clocks = [...others, ...clockInputs.map(({ name }) => name)]
  const data = new Map<string, string>() // and its valid
  for (const { name, width } of inputs) {
    const found = width === 1 ? dataOf(name, inputs) : undefined
    if (found && !data.has(found)) data.set(found, name)
  }
  const outputs = inputs.map(({ name, width }): Output => {
    const own = clockFor(name, clocks)
    const extra = own ? { clock: own } : {}
    if (data.has(name)) {
      const drive = { ...newStimulus("counter", name), from: "6", ...extra }
      return { name, width, drive: drive as Stimulus }
    }
    const of = [...data].find(([, valid]) => valid === name)?.[0]
    if (of) return { name, width, drive: { kind: "valid", of, ...extra } }
    const isClock = clockInputs.some((port) => port.name === name)
    const kind = isClock ? "clock" : width === 1 ? "pulse" : "constant"
    const clock = isClock ? undefined : clockFor(name, clocks)
    const drive = newStimulus(kind, name, isClock ? clocks.indexOf(name) : 0)
    return { name, width, drive: clock ? { ...drive, clock } : drive }
  })
  // Cycles are counted, so there has to be a clock.
  if (!clocks.length && inputs.length) {
    const taken = inputs.some(({ name }) => name === "clk")
    outputs.unshift({
      name: taken ? "trigger_clk" : "clk",
      width: 1,
      drive: newStimulus("clock", "clk"),
    })
  }
  const lowest = Math.min(
    bench.position.y,
    ...bench.triggers.map(({ position }) => position.y)
  )
  const below = bench.triggers.length
    ? Math.max(...bench.triggers.map(({ position }) => position.y)) + 260
    : lowest
  return {
    id: crypto.randomUUID(),
    name: `trigger_${number}`,
    position: { x: bench.position.x - 360, y: below },
    outputs,
  }
}

// By the name of an output, "name" for the trigger itself.
export function triggerErrors(
  trigger: Trigger,
  clocks: string[],
  taken: string[] // names of the project's modules and the other triggers
) {
  const errors: Record<string, string> = {}
  const nameError = moduleNameError(trigger.name)
  if (nameError) errors.name = nameError
  if ([INSTANCE, ...taken].includes(trigger.name)) {
    errors.name = `The name ${trigger.name} is already used.`
  }
  if (trigger.code !== undefined) {
    if (trigger.error) errors.code = trigger.error
    return errors
  }
  for (const { name, width, drive } of trigger.outputs) {
    const error =
      stimulusError(drive, width) ??
      (needsClock(drive) && !clockIn(trigger, clocks, drive.clock)
        ? "It needs a clock to count cycles: drive one too."
        : undefined)
    if (error) errors[name] = error
    else if (drive.kind === "valid" || drive.kind === "done") {
      const data = trigger.outputs.find((output) => output.name === drive.of)
      if (!data || !isStream(data.drive)) {
        errors[name] = `${drive.of} isn't a counter, list, random or memory.`
      } else if (drive.kind === "done" && !hasEnd(data.drive)) {
        errors[name] = `${drive.of} has no last word: choose how many it has.`
      }
    }
  }
  return errors
}

// Outputs change just after a posedge, so the module reads them at the next one.
// Only for a trigger without errors.
export function triggerVerilog(trigger: Trigger, clocks: string[]) {
  const { name: module, outputs } = trigger
  const ports = portsOf(trigger, clocks)
  const taken = new Set([...ports.map(({ name }) => name), module])
  function free(base: string) {
    let name = base
    while (taken.has(name)) name += "_"
    taken.add(name)
    return name
  }
  const sections: string[] = []

  // Cycles are counted per clock, only where something uses them.
  const counters = new Map<string, string>()
  function nextOf(clock: string) {
    let next = counters.get(clock)
    if (!next) {
      const cycle = free(clocks.length > 1 ? `${clock}_cycle` : "cycle")
      next = free(clocks.length > 1 ? `${clock}_next` : "next")
      counters.set(clock, next)
      sections.push(
        `    // The cycles of ${clock}: 0 before its first posedge
    reg [31:0] ${cycle} = 0;
    wire [31:0] ${next} = ${cycle} + 1;
    always @(posedge ${clock}) ${cycle} <= ${next};`
      )
    }
    return next
  }

  // Clocks first, the others use them.
  for (const { name, drive } of outputs) {
    if (drive.kind !== "clock") continue
    const half = (500 / Number(drive.mhz)).toFixed(3)
    sections.push(
      `    // ${name}: ${Number(drive.mhz)} MHz
    initial ${name} = 0;
    always #(${half}) ${name} = ~${name};`
    )
  }

  // How an output knows when it starts: `next` is compared with `from`.
  const events = new Map<string, string>()
  function startOf(clock: string, from: string, after?: StartEvent) {
    const first = Number(from)
    if (!after) {
      // Only counted when it's used.
      return {
        from: first,
        isEvent: false,
        about: `from cycle ${first}`,
        next: () => nextOf(clock),
      }
    }
    const { signal, width, again } = after
    const value = parseValue(after.value, width)
    const key = [clock, first, signal, value, again].join(" ")
    let since = events.get(key)
    if (!since) {
      const next = first ? nextOf(clock) : ""
      const [is, was, count] = ["is", "was", "since"].map((part) =>
        free(`${signal}_${part}`)
      )
      since = free(`${signal}_next`)
      events.set(key, since)
      const begins = [is, `!${was}`, ...(again ? [] : [`${count} == 0`])]
      sections.push(
        `    // Cycles since ${signal} became ${after.value.trim()}${first ? `, from cycle ${first} on` : ""}: 0 before that
    reg ${was} = 0;
    reg [31:0] ${count} = 0;
    wire ${is} = ${first ? `${next} >= ${first} && ` : ""}${signal} === ${value};
    wire [31:0] ${since} = (${begins.join(" && ")}) ? 1
        : (${count} == 0) ? 0 : ${count} + 1;
    always @(posedge ${clock}) begin
        ${was} <= ${is};
        ${count} <= ${since};
    end`
      )
    }
    const wait = Number(after.wait)
    const found = since
    return {
      from: wait + 1,
      isEvent: true,
      about: `${wait ? `${wait} cycle${wait > 1 ? "s" : ""} after` : "when"} ${signal} becomes ${after.value.trim()}${again ? ", every time" : ""}`,
      next: () => found,
    }
  }

  for (const { name, width, drive } of outputs) {
    const clock = clockIn(trigger, clocks, drive.clock) ?? ""
    if (isStream(drive)) {
      const linked = (kind: "valid" | "done") =>
        outputs
          .filter(
            ({ drive: other }) => other.kind === kind && other.of === name
          )
          .map((output) => output.name)
      sections.push(
        streamVerilog({
          name,
          width,
          drive,
          clock,
          valid: linked("valid"),
          done: linked("done"),
          start: startOf(clock, drive.from, drive.after),
          cycle: () => nextOf(clock),
          free,
        })
      )
    } else if (drive.kind === "constant") {
      const start = startOf(clock, drive.from, drive.after)
      const value = parseValue(drive.value, width)
      sections.push(
        start.from
          ? `    // ${name}: the same ${start.about} on
    initial ${name} = ${parseValue(drive.idle, width)};
    always @(posedge ${clock}) if (${start.next()} >= ${start.from}) ${name} <= ${value};`
          : `    // ${name}: always the same
    initial ${name} = ${value};`
      )
    } else if (drive.kind === "pulse") {
      const {
        from,
        isEvent,
        about: begin,
        next: count,
      } = startOf(clock, drive.from, drive.after)
      const next = count()
      const cycles = Number(drive.cycles) // 0 when it stays
      const every = Number(drive.every) // 0 when it's only once
      const since = from ? `(${next} - ${from})` : next
      const conditions = [
        ...(from || !cycles ? [`${next} >= ${from}`] : []),
        ...(every
          ? [`${since} % ${every} < ${cycles}`]
          : cycles
            ? [`${next} < ${from + cycles}`]
            : []),
      ]
      const about = [
        cycles
          ? `on for ${cycles} cycle${cycles > 1 ? "s" : ""} ${begin}`
          : `on ${begin} until the end`,
        ...(every ? [`again every ${every} cycles`] : []),
      ]
      const idle = parseValue(drive.idle, width)
      const value = parseValue(drive.value, width)
      sections.push(
        `    // ${name}: ${about.join(", ")}
    initial ${name} = ${from || isEvent ? idle : value};
    always @(posedge ${clock})
        ${name} <= (${conditions.join(" && ")}) ? ${value} : ${idle};`
      )
    }
  }

  const declare = ({ name, width, direction }: Port) =>
    `    ${direction === "output" ? "output reg" : "input wire"} ${withRange(width, name)}`
  return `\`timescale 1ns / 1ps

module ${module} (
${ports.map(declare).join(",\n")}
);

${sections.join("\n\n")}

endmodule
`
}
