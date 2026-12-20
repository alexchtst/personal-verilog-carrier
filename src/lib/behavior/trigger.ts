// Shared by the app and server/behavior.ts. A trigger is a module that drives the
// module under test in the Behavior Inspector. It's made with the helper, where each
// output is a pulse, a constant or a counter, or written as Verilog.

import {
  clockFor,
  isClockName,
  newStimulus,
  parseValue,
  stimulusError,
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
  | { kind: "steps" | "random" }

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
  drive.kind === "counter" ||
  (drive.kind === "constant" && Number(drive.from) > 0)

// The helper's triggers get the clocks of other triggers that they need.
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
      return { ...output, width: width ?? output.width }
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
// with one bit get a pulse after the reset.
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
  const own = inputs.filter(
    ({ name, width }) => width === 1 && isClockName(name)
  )
  const clocks = [...others, ...own.map(({ name }) => name)]
  const outputs = inputs.map(({ name, width }): Output => {
    const isClock = own.some((port) => port.name === name)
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
  for (const { name, width, drive } of outputs) {
    const clock = clockIn(trigger, clocks, drive.clock) ?? ""
    if (drive.kind === "constant") {
      const from = Number(drive.from)
      const value = parseValue(drive.value, width)
      sections.push(
        from
          ? `    // ${name}: the same from cycle ${from} on
    initial ${name} = ${parseValue(drive.idle, width)};
    always @(posedge ${clock}) if (${nextOf(clock)} >= ${from}) ${name} <= ${value};`
          : `    // ${name}: always the same
    initial ${name} = ${value};`
      )
    } else if (drive.kind === "counter") {
      const from = Number(drive.from)
      const when = from ? `if (${nextOf(clock)} > ${from}) ` : ""
      sections.push(
        `    // ${name}: counts${from ? ` from cycle ${from} on` : ""}
    initial ${name} = ${parseValue(drive.start, width)};
    always @(posedge ${clock}) ${when}${name} <= ${name} + ${parseValue(drive.step, width)};`
      )
    } else if (drive.kind === "pulse") {
      const next = nextOf(clock)
      const from = Number(drive.from)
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
          ? `on for ${cycles} cycle${cycles > 1 ? "s" : ""} from cycle ${from}`
          : `on from cycle ${from} until the end`,
        ...(every ? [`again every ${every} cycles`] : []),
      ]
      const idle = parseValue(drive.idle, width)
      const value = parseValue(drive.value, width)
      sections.push(
        `    // ${name}: ${about.join(", ")}
    initial ${name} = ${from ? idle : value};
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
