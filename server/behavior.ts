import { promises as fs } from "node:fs"
import path from "node:path"

import { cyclesError, type BehaviorInfo } from "../src/lib/behavior/behavior.ts"
import {
  findProblems,
  generateVerilog,
  type RunSignal,
  type Scope,
} from "../src/lib/flow/flow-design.ts"
import {
  INSTANCE,
  benchNodes,
  clockNames,
  completeBench,
  settle,
  triggerErrors,
  triggerVerilog,
  type Bench,
} from "../src/lib/behavior/trigger.ts"
import { readMemories } from "../src/lib/behavior/memory-file.ts"
import { moduleNameError } from "../src/lib/project/verilog.ts"
import { describeCode, describeInternals, findSources } from "./flow.ts"
import { UserError, regularFile, resolveInRoot } from "./shared.ts"
import {
  WAVE,
  readResults,
  runSimulation,
  stopSimulation,
  whileRunning,
} from "./simulation.ts"

// The Behavior Inspector: simulates one module of the project with the triggers
// that drive it, and records all that is inside it. Everything about a module is in
// behavior/<module>, each run takes the place of the one before.

export const BEHAVIOR = "behavior"
export const SETUP = "setup.json"
const INFO = "run.json"
const MAX_SIGNALS = 3000
const MAX_WORDS = 64 // of a memory

const keyOf = (root: string, module: string) => `${root}\nbehavior ${module}`

async function folderOf(root: string, module: string) {
  const error = moduleNameError(module)
  if (error) throw new UserError(error)
  const { target, relative } = await resolveInRoot(
    root,
    `${BEHAVIOR}/${module}`
  )
  const stat = await fs.lstat(target).catch(() => null)
  if (stat && !stat.isDirectory()) {
    throw new UserError(`Not a regular folder: ${relative}`)
  }
  return { folder: target, relative }
}

async function readJson<T>(folder: string, relative: string, file: string) {
  const target = path.join(folder, file)
  if (!(await regularFile(target, `${relative}/${file}`))) return
  try {
    return JSON.parse(await fs.readFile(target, "utf8")) as T
  } catch {
    // Changed by hand, or a run was interrupted.
  }
}

async function writeJson(folder: string, file: string, content: unknown) {
  await fs.mkdir(folder, { recursive: true })
  const target = path.join(folder, file)
  const unfinished = `${target}.unfinished`
  await fs.writeFile(unfinished, JSON.stringify(content, null, 2) + "\n")
  await fs.rename(unfinished, target)
}

export async function loadBehavior(root: string, module: string) {
  const { folder, relative } = await folderOf(root, module)
  const setup = await readJson<Partial<Bench>>(folder, relative, SETUP)
  const info = await readJson<BehaviorInfo>(folder, relative, INFO)
  if (!info) return { setup }
  const results = await readResults(root, folder, relative, info.files)
  return { setup, result: { info, ...results } }
}

// The modules with a result.
export async function listBehaviorResults(root: string) {
  const { target } = await resolveInRoot(root, BEHAVIOR)
  const names = await fs.readdir(target).catch(() => [])
  const found = await Promise.all(
    names.map((name) => fs.stat(path.join(target, name, INFO)).catch(() => {}))
  )
  return { modules: names.filter((_, index) => found[index]?.isFile()).sort() }
}

export async function saveBehavior(
  root: string,
  module: string,
  setup: unknown
) {
  if (!setup || typeof setup !== "object") throw new UserError("Missing setup.")
  const { folder } = await folderOf(root, module)
  await writeJson(folder, SETUP, setup)
  return {}
}

// Every port and signal, the words of memories last: those can be many.
function signalsIn(top: string, scopes: Scope[], clocks: RunSignal[]) {
  const signals: RunSignal[] = []
  const words: RunSignal[] = []
  const skipped: string[] = []
  for (const scope of scopes) {
    const named = (name: string): RunSignal => {
      const label = [scope.path, name].filter(Boolean).join(".")
      return { label, path: `${top}.${INSTANCE}.${label}` }
    }
    for (const { name } of scope.ports) {
      const signal = named(name)
      // A clock is recorded at the trigger that makes it.
      if (!clocks.some(({ label }) => label === signal.label)) {
        signals.push(signal)
      }
    }
    for (const { name, words: count, first = 0 } of scope.signals) {
      if (count === undefined) {
        signals.push(named(name))
        continue
      }
      const recorded = Math.min(count, MAX_WORDS)
      for (let index = first; index < first + recorded; index++) {
        words.push(named(`${name}[${index}]`))
      }
      if (recorded < count) {
        skipped.push(`${named(name).label}[${first + recorded}] and higher`)
      }
    }
  }
  const all = [...signals, ...words]
  const rest = all.splice(MAX_SIGNALS)
  if (rest.length) {
    skipped.push(
      rest.length > 5
        ? `${rest.length} signals over the limit of ${MAX_SIGNALS}`
        : rest.map(({ label }) => label).join(", ")
    )
  }
  return { signals: all, skipped }
}

// The clocks that the triggers make, the one that counts the cycles first. They
// have the name of the module's input that they drive.
function clocksOf(design: string, { triggers, edges, primary }: Bench) {
  return clockNames(triggers)
    .flatMap((name) => {
      const trigger = triggers.find(({ code, outputs, ports = [] }) =>
        (code === undefined ? outputs : ports).some(
          (port) =>
            port.name === name &&
            (!("drive" in port) || port.drive.kind === "clock")
        )
      )
      if (!trigger) return []
      const edge = edges.find(
        ({ source, sourceHandle, target }) =>
          source === trigger.id && sourceHandle === name && target === INSTANCE
      )
      return [
        {
          name,
          label: edge?.targetHandle ?? `${trigger.name}.${name}`,
          path: `${design}.${trigger.name}.${name}`,
        },
      ]
    })
    .sort((a, b) => Number(b.name === primary) - Number(a.name === primary))
}

// Counts the cycles, records the signals and stops after the last cycle.
function testbench(
  top: string,
  design: string,
  clocks: { label: string; path: string }[],
  cycles: number,
  wave: string
) {
  const clock = clocks.flatMap(({ label, path }, index): RunSignal[] => [
    { label, path },
    { label: `${label}.cycle`, path: `cycle_${index}` },
  ])
  const record = ({ path }: RunSignal) => `        $dumpvars(0, ${path});`
  const head = [
    "// Generated by the Behavior Inspector: runs the canvas for a simulation.",
    "`timescale 1ns / 1ps",
    "",
    `module ${top};`,
    "",
    `    ${design} ${design} ();`,
    "",
    ...clocks.flatMap(({ label, path }, index) => [
      `    // The cycles of ${label}: 0 before its first posedge`,
      `    reg [31:0] cycle_${index} = 0;`,
      `    always @(posedge ${path}) cycle_${index} <= cycle_${index} + 1;`,
      "",
    ]),
    `    // At the next posedge, so that cycle ${cycles} is complete.`,
    `    always @(posedge ${clocks[0].path})`,
    `        if (cycle_0 >= ${cycles}) $finish;`,
    "",
    "    initial begin",
    `        $dumpfile("${wave}");`,
    ...clock.map(record),
  ]
  return {
    clock,
    code: (signals: RunSignal[]) => ({
      code: [
        ...head,
        ...signals.map(record),
        "    end",
        "",
        "endmodule",
        "",
      ].join("\n"),
      firstLine: head.length + 1,
    }),
  }
}

export async function runBehavior(
  root: string,
  module: string,
  given: Partial<Bench>
) {
  const { folder, relative } = await folderOf(root, module)
  const key = keyOf(root, module)
  return whileRunning(key, module, async (temporary) => {
    const { scopes, error } = await describeInternals(
      root,
      module,
      given.params ?? {}
    )
    if (error) throw new UserError(error)
    if (!scopes.length) throw new UserError(`${module} couldn't be read.`)
    const { ports } = scopes[0]
    if (ports.some(({ name }) => !/^[A-Za-z_]\w*$/.test(name))) {
      throw new UserError("Ports with special characters aren't supported.")
    }

    const { sources } = await findSources(root)
    const taken = new Set(sources.flatMap(({ modules }) => modules))
    const bench = completeBench(given)
    const problem = cyclesError(bench.cycles)
    if (problem) throw new UserError(problem)
    for (const trigger of bench.triggers) {
      trigger.outputs = await readMemories(trigger.outputs, async (file) => {
        const { target } = await resolveInRoot(root, file)
        return fs.readFile(target, "utf8")
      })
      if (trigger.code === undefined) continue
      const found = await describeCode(root, trigger.code)
      Object.assign(trigger, { error: found.error, ports: found.ports })
    }
    const { triggers, edges } = settle(
      module,
      ports,
      bench,
      benchNodes(module, ports, bench)
    )
    const clocks = clockNames(triggers)
    for (const trigger of triggers) {
      const others = triggers.filter((item) => item !== trigger)
      const errors = Object.values(
        triggerErrors(trigger, clocks, [
          ...taken,
          ...others.map(({ name }) => name),
        ])
      )
      if (errors.length) {
        throw new UserError(`${trigger.name}: ${errors.join("\n")}`)
      }
    }
    const nodes = benchNodes(module, ports, { ...bench, triggers })
    const wrong = findProblems({ nodes, edges }).find(
      ({ level }) => level === "error"
    )
    if (wrong) throw new UserError(wrong.text)

    const names = new Set([...taken, ...triggers.map(({ name }) => name)])
    function free(name: string) {
      while (names.has(name)) name += "_"
      names.add(name)
      return name
    }
    const design = free(`${module}_bench`)
    const top = free(`${module}_behavior`)
    const found = clocksOf(design, { ...bench, triggers, edges })
    if (!found.length) {
      throw new UserError(
        "Cycles can't be counted: a trigger has to make a clock."
      )
    }
    const { clock, code } = testbench(
      top,
      design,
      found,
      bench.cycles,
      `${relative}/${WAVE}`
    )
    const { signals: wanted, skipped } = signalsIn(design, scopes, clock)

    await writeJson(folder, SETUP, given)
    // Of the run before, they would be wrong when this one can't be compiled.
    const last = await readJson<BehaviorInfo>(folder, relative, INFO)
    for (const file of [INFO, WAVE, ...(last?.generated ?? [])]) {
      await fs.rm(path.join(folder, path.basename(file)), { force: true })
    }
    const intro = `// Generated by the Behavior Inspector.
// Change it there: this file is overwritten by every run.
`
    const files = {
      ...Object.fromEntries(
        triggers.map((trigger) => [
          `${trigger.name}.v`,
          trigger.code ?? intro + triggerVerilog(trigger, clocks),
        ])
      ),
      [`${design}.v`]: generateVerilog(design, { nodes, edges }, intro.trim()),
    }
    for (const [file, content] of Object.entries(files)) {
      await fs.writeFile(path.join(folder, file), content)
    }

    const createdAt = new Date().toISOString()
    const result = await runSimulation({
      key,
      temporary,
      root,
      folder,
      relative,
      sources,
      // A trigger written by hand can use other modules too.
      modules: [
        module,
        ...triggers.flatMap(({ code }) => code?.match(/[A-Za-z_]\w*/g) ?? []),
      ],
      generated: Object.keys(files),
      top,
      signals: wanted,
      testbench: code,
    })
    const recorded = new Set(result.signals)
    const info: BehaviorInfo = {
      module,
      bench: completeBench(given),
      createdAt,
      status: result.status,
      clock,
      signals: result.signals,
      scopes,
      skipped: [
        ...skipped,
        ...wanted
          .filter((signal) => !recorded.has(signal))
          .map(({ label }) => label),
      ],
      files: result.files,
      generated: [...Object.keys(files), `${top}.v`],
    }
    await writeJson(folder, INFO, info)
    return {}
  })
}

export function stopBehavior(root: string, module: string) {
  return stopSimulation(keyOf(root, module))
}
