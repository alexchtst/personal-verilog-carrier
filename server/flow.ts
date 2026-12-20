import { execFile } from "node:child_process"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"

import {
  GENERATED_MARK,
  type Design,
  type Internals,
  type ModuleInfo,
  type Parameter,
  type Port,
  type Scope,
} from "../src/lib/flow/flow-design.ts"
import { moduleNameError } from "../src/lib/project/verilog.ts"
import { UserError, nodesIn, regularFile, resolveInRoot } from "./shared.ts"

// The flow generator's side of the disk: Icarus Verilog reads the modules, the
// designs are kept in flow/<name>.json and become rtl/<name>.v.

const DESIGNS = "flow"

// Modules that every project can use, such as the clock generator.
export const LIBRARY = path.join(import.meta.dirname, "library")

export type Source = {
  path: string
  modules: string[]
  builtIn?: boolean
  testbench?: boolean // from tb
}

function checkName(name: string) {
  const error = moduleNameError(name)
  if (error) throw new UserError(error)
}

// Runs in the root, so that messages have short paths.
export function icarus(root: string, args: string[]) {
  return new Promise<{ ok: boolean; output: string }>((resolve, reject) => {
    execFile(
      "iverilog",
      ["-g2012", ...args],
      { cwd: root, timeout: 20_000, maxBuffer: 10 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error?.code === "ENOENT") {
          reject(new UserError("Icarus Verilog (iverilog) isn't installed."))
        } else {
          const output = `${stdout}${stderr}`
            .trim()
            .replaceAll(`${LIBRARY}/`, "")
          resolve({
            ok: !error,
            output: error?.killed ? "Icarus Verilog took too long." : output,
          })
        }
      }
    )
  })
}

// Every Verilog file in rtl, memory/rtl and tb, with the modules it holds, and the
// built-in ones. The project wins when it has a module with the same name.
export async function findSources(root: string) {
  const nodes = [
    ...(await nodesIn(root, "rtl")),
    ...(await nodesIn(root, "memory/rtl")),
    ...(await nodesIn(root, "tb")).map((node) => ({
      ...node,
      testbench: true,
    })),
  ]
  const builtIn = (await fs.readdir(LIBRARY)).map((file) => ({
    path: path.join(LIBRARY, file),
    folder: false,
    builtIn: true,
  }))
  const sources: Source[] = []
  const skipped: string[] = []
  for (const { path: file, folder, ...rest } of [...nodes, ...builtIn]) {
    if (folder || !/\.s?v$/i.test(file)) continue
    // Icarus passes its arguments through a shell.
    if (!/^[\w./+-]+$/.test(file)) {
      skipped.push(file)
      continue
    }
    const code = (await fs.readFile(path.resolve(root, file), "utf8"))
      // Strings and comments can contain the word "module" too.
      .replace(/"(?:\\.|[^"\\\n])*"|\/\/.*|\/\*[\s\S]*?\*\//g, " ")
    const found = code.matchAll(
      /\bmodule\s+(?:(?:automatic|static)\s+)?([A-Za-z_]\w*)/g
    )
    const modules = [...found].map((match) => match[1])
    const isReplaced =
      "builtIn" in rest &&
      sources.some((source) =>
        source.modules.some((name) => modules.includes(name))
      )
    if (!isReplaced) sources.push({ path: file, modules, ...rest })
  }
  // Macros and packages have to be read before the modules that use them.
  sources.sort(
    (a, b) => Number(a.modules.length > 0) - Number(b.modules.length > 0)
  )
  return { sources, skipped }
}

const fileLabel = (source: Source) =>
  source.builtIn ? "Built-in module" : source.path

const foldersOf = (sources: Source[]) => [
  ...new Set(sources.map((source) => path.posix.dirname(source.path))),
]

// The header files (.vh) of a project.
export async function findHeaders(root: string) {
  const nodes = await Promise.all(
    ["rtl", "memory/rtl", "tb"].map((folder) => nodesIn(root, folder))
  )
  return nodes
    .flat()
    .filter(({ path: file }) => /^[\w./+-]+\.s?vh$/i.test(file))
    .map(({ path: file }) => file)
}

// Where `include looks: next to the sources, and in folders with only headers.
export async function includeFolders(root: string, sources: Source[]) {
  const headers = await findHeaders(root)
  return [
    ...new Set([
      ...foldersOf(sources),
      ...headers.map((file) => path.posix.dirname(file)),
    ]),
  ]
}

// The files that the modules need, also indirectly. Every name in a file that
// is declared in another one counts. Packages come first, as Icarus wants.
export async function filesFor(
  root: string,
  sources: Source[],
  modules: string[]
) {
  const texts = new Map<Source, string>()
  const owners = new Map<string, Source>()
  const packages = new Set<Source>()
  for (const source of sources) {
    const code = await fs.readFile(path.resolve(root, source.path), "utf8")
    const text = code.replace(
      /"(?:\\.|[^"\\\n])*"|\/\/.*|\/\*[\s\S]*?\*\//g,
      " "
    )
    texts.set(source, text)
    for (const [, kind, name] of text.matchAll(
      /(`define|\b(?:module|interface|package|program|primitive))\s+(?:(?:automatic|static)\s+)?([A-Za-z_]\w*)/g
    )) {
      if (!owners.has(name)) owners.set(name, source)
      if (kind === "package") packages.add(source)
    }
  }
  const needed = new Set<Source>()
  const names = [...modules]
  for (let name = names.pop(); name !== undefined; name = names.pop()) {
    const source = owners.get(name)
    if (!source || needed.has(source)) continue
    needed.add(source)
    names.push(...new Set(texts.get(source)!.match(/[A-Za-z_]\w*/g)))
  }
  return sources
    .filter((source) => needed.has(source))
    .sort((a, b) => Number(packages.has(b)) - Number(packages.has(a)))
}

// Compiles a module with everything in the project. When that fails, because of
// a mistake in another file for example, only with the files it really needs.
async function compile(
  root: string,
  sources: Source[],
  module: string,
  args: string[]
) {
  const files = sources.map((source) => source.path)
  const folders = foldersOf(sources)
  const includes = (await includeFolders(root, sources)).map(
    (folder) => `-I${folder}`
  )
  const common = [...args, ...includes, "-s", module]

  const all = await icarus(root, [...common, ...files])
  if (all.ok) return all
  const own = files.filter((_, index) =>
    sources[index].modules.includes(module)
  )
  if (own.length !== 1) return all
  const needed = await filesFor(root, sources, [module])
  const found = await icarus(root, [
    ...common,
    ...needed.map((source) => source.path),
  ])
  if (found.ok) return found
  // A signal can have the same name as a module in the file with the mistake. The
  // compiler itself only looks for modules, but by the names of the files.
  const library = folders.flatMap((folder) => ["-y", folder])
  const byName = await icarus(root, [
    ...common,
    ...["-Y", ".v", "-Y", ".sv"],
    ...library,
    ...own,
  ])
  return byName.ok ? byName : found
}

// "+C4<1101>" -> "-3". The + marks a signed value. Reals have a mantissa and an
// exponent: "Cr<m6400000000000000gfc5>" -> "12.5".
function parameterValue(text: string) {
  const real = /^Cr<m([0-9a-f]+)g([0-9a-f]+)>/.exec(text)
  if (real) {
    const exponent = parseInt(real[2], 16)
    const size = Number(`0x${real[1]}`) * 2 ** ((exponent & 0x3fff) - 0x1000)
    return String(exponent & 0x4000 ? -size : size)
  }
  const match = /^(\+?)C\d+<([01]+)>$/.exec(text)
  if (!match) return undefined
  const value = BigInt(`0b${match[2]}`)
  return String(match[1] ? BigInt.asIntN(match[2].length, value) : value)
}

// The scopes in the compiled file, with their final sizes: the module itself
// first, then everything inside it.
function readScopes(compiled: string, sources: Source[]) {
  const found: Scope[] = []
  const parents = new Map<string, string | undefined>()
  const lines = new Map<Parameter, number>()
  let scope: Scope | undefined
  for (const line of compiled.split("\n")) {
    const start = /^(S_\w+) \.scope (\w+)\S*, "(.*?)" "(.*?)" .*;$/.exec(line)
    if (start) {
      const [, id, type, name, module] = start
      const isModule = type === "module"
      const source = isModule
        ? sources.find(({ modules }) => modules.includes(module))
        : undefined
      scope = {
        id,
        depth: 0,
        path: "",
        name,
        // "autofunction" is a function too.
        kind: type.replace(/^auto/, ""),
        module: isModule ? module : undefined,
        file: source && fileLabel(source),
        ports: [],
        parameters: [],
        signals: [],
      }
      found.push(scope)
      parents.set(id, /, (S_\w+);$/.exec(line)?.[1])
      continue
    }
    // After the scopes comes the code, which names its scope again.
    if (/^ +\.scope /.test(line)) break
    if (!scope) continue

    const port = /^ +\.port_info \d+ \/(INPUT|OUTPUT|INOUT) (\d+) "(.+)";/.exec(
      line
    )
    if (port) {
      scope.ports.push({
        name: port[3],
        direction: port[1].toLowerCase() as Port["direction"],
        width: Number(port[2]),
      })
      continue
    }
    const param = /^P_\w+ \.param\/\w+ "(.+?)" ([01]) \d+ (\d+), (.+);/.exec(
      line
    )
    if (param) {
      const parameter = {
        name: param[1],
        value: parameterValue(param[4]) ?? param[4],
        local: param[2] === "1", // a localparam
        real: param[4].startsWith("Cr<"),
      }
      scope.parameters.push(parameter)
      lines.set(parameter, Number(param[3]))
      continue
    }
    // The compiler's own signals have a * before the name.
    const signal =
      /^v\w+ \.(var|net8?|array)(?:\/(\w+))? "(.+?)", ([-\d ]+)(?:, ([-\d ]+))?[;,]/.exec(
        line
      )
    if (!signal) continue
    const [, kind, flag, name, first, second] = signal
    if (scope.ports.some((item) => item.name === name)) continue
    const isMemory = kind === "array"
    const [high, low] = (isMemory ? (second ?? "0 0") : first).split(" ")
    const [last, zero] = first.split(" ").map(Number)
    const base =
      flag === "real" ? "real" : kind.startsWith("net") ? "wire" : "reg"
    scope.signals.push({
      name,
      type: flag === "s" ? `${base} signed` : base,
      range: high === low ? "" : `[${high}:${low}]`,
      ...(isMemory && {
        words: Math.abs(last - zero) + 1,
        first: Math.min(last, zero),
      }),
    })
  }

  const scopes: Scope[] = []
  function collect(item: Scope, depth: number, itemPath: string) {
    // The compiler sorts them by name, this is the order in the code.
    item.parameters.sort((a, b) => lines.get(a)! - lines.get(b)!)
    scopes.push({ ...item, depth, path: itemPath })
    for (const child of found) {
      if (parents.get(child.id) !== item.id) continue
      const prefix = itemPath && `${itemPath}.`
      collect(child, depth + 1, prefix + child.name)
    }
  }
  const top = found.find(
    ({ id, kind }) => kind === "module" && !parents.get(id)
  )
  if (top) collect(top, 0, "")
  return scopes
}

// The messages with a place in a file, without the compiler's summary.
function readMessages(output: string) {
  const errors: string[] = []
  const warnings: string[] = []
  let current = errors
  for (const line of output.split("\n")) {
    if (!/^\S+?:\d+:/.test(line)) continue
    const isMore = /^\S+?:\d+:\s+:/.test(line)
    if (!isMore) current = line.includes(" warning:") ? warnings : errors
    if (isMore && current.length) current[current.length - 1] += `\n${line}`
    else if (!current.includes(line)) current.push(line)
  }
  return { errors, warnings }
}

// Only the part of a module that declares its ports, for when the rest can't be
// compiled.
async function headerOf(root: string, file: string, module: string) {
  const code = (await fs.readFile(path.resolve(root, file), "utf8")).replace(
    /"(?:\\.|[^"\\\n])*"|\/\/.*|\/\*[\s\S]*?\*\//g,
    (found) => (found.startsWith('"') ? found : " ")
  )
  const header = new RegExp(
    `\\bmodule\\s+(?:(?:automatic|static)\\s+)?${module}\\b[^;]*;`
  ).exec(code)
  if (!header) return
  const directives = code
    .slice(0, header.index)
    .match(/^[ \t]*`(?:include|define)\b(?:.*\\\n)*.*$/gm)
  return [...(directives ?? []), header[0], "endmodule", ""].join("\n")
}

type Examined = {
  source: Source
  scopes: Scope[]
  isPartial: boolean // only the ports and parameters could be read
  error?: string
  warnings: string[]
}

// Compiles a module and reads what is in it.
async function examine(
  root: string,
  sources: Source[],
  module: string,
  params: Record<string, string>
): Promise<Examined> {
  checkName(module)
  for (const [name, value] of Object.entries(params)) {
    if (!/^\w+$/.test(name) || !/^-?\d+(\.\d+)?$/.test(value)) {
      throw new UserError(`${name} must be a number.`)
    }
  }
  const source = sources.find(({ modules }) => modules.includes(module))
  if (!source)
    throw new UserError(`Module ${module} isn't in rtl, memory/rtl or tb.`)

  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "flow-"))
  try {
    const compiled = path.join(folder, "compiled")
    const args = [
      "-o",
      compiled,
      ...Object.entries(params).map(
        ([name, value]) => `-P${module}.${name}=${value}`
      ),
    ]
    const read = async () =>
      readScopes(await fs.readFile(compiled, "utf8"), sources)

    const checks = ["-Wall", "-Wno-timescale"]
    const result = await compile(root, sources, module, [...args, ...checks])
    const { errors, warnings } = readMessages(result.output)
    if (result.ok) {
      return { source, scopes: await read(), warnings, isPartial: false }
    }

    const error = errors.join("\n") || result.output || "It can't be compiled."
    const failed = { source, error, warnings }
    // -i leaves out submodules that are missing.
    if ((await compile(root, sources, module, [...args, "-i"])).ok) {
      return { ...failed, scopes: await read(), isPartial: false }
    }
    const header = await headerOf(root, source.path, module)
    if (header) {
      const headerFile = path.join(folder, "header.sv")
      await fs.writeFile(headerFile, header)
      const includes = (await includeFolders(root, sources)).map(
        (item) => `-I${item}`
      )
      const all = [...args, ...includes, "-s", module, headerFile]
      if ((await icarus(root, all)).ok) {
        return { ...failed, scopes: await read(), isPartial: true }
      }
    }
    return { ...failed, scopes: [], isPartial: true }
  } finally {
    await fs.rm(folder, { recursive: true, force: true })
  }
}

async function analyze(
  root: string,
  sources: Source[],
  module: string,
  params: Record<string, string>
): Promise<ModuleInfo> {
  const { source, scopes, error, warnings } = await examine(
    root,
    sources,
    module,
    params
  )
  const top = scopes.at(0)
  return {
    name: module,
    file: fileLabel(source),
    builtIn: source.builtIn,
    testbench: source.testbench,
    ports: top?.ports ?? [],
    // Text can't be changed in the app.
    parameters: (top?.parameters ?? [])
      .filter(({ local, value }) => !local && /^-?\d+(\.\d+)?$/.test(value))
      .map(({ name, value, real }) => ({ name, value, real })),
    error,
    warnings,
  }
}

export async function listModules(root: string) {
  const { sources, skipped } = await findSources(root)
  const names = [...new Set(sources.flatMap((source) => source.modules))].sort()
  const modules: ModuleInfo[] = []
  // A few at a time, each one starts the compiler.
  for (let index = 0; index < names.length; index += 8) {
    const group = names.slice(index, index + 8)
    modules.push(
      ...(await Promise.all(
        group.map((name) => analyze(root, sources, name, {}))
      ))
    )
  }
  return { modules, skipped }
}

// The module with other parameter values, which can change its port widths.
export async function describeModule(
  root: string,
  module: string,
  params: Record<string, string>
) {
  const { sources } = await findSources(root)
  return analyze(root, sources, module, params)
}

// Everything inside the module, with the same parameter values.
export async function describeInternals(
  root: string,
  module: string,
  params: Record<string, string>
): Promise<Internals> {
  const { sources } = await findSources(root)
  const found = await examine(root, sources, module, params)
  return { scopes: found.isPartial ? [] : found.scopes, error: found.error }
}

// The module in a piece of Verilog that isn't a file of the project, with its
// ports. It can use the project's modules.
export async function describeCode(
  root: string,
  code: string
): Promise<{ name?: string; ports: Port[]; error?: string }> {
  const text = code.replace(/"(?:\\.|[^"\\\n])*"|\/\/.*|\/\*[\s\S]*?\*\//g, " ")
  const name = /\bmodule\s+(?:(?:automatic|static)\s+)?([A-Za-z_]\w*)/.exec(
    text
  )?.[1]
  if (!name) return { ports: [], error: "There is no module in this code." }
  const { sources } = await findSources(root)
  const other = sources.find(({ modules }) => modules.includes(name))
  if (other) {
    const error = `${fileLabel(other)} already has a module named ${name}.`
    return { name, ports: [], error }
  }
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "flow-"))
  try {
    const file = path.join(folder, `${name}.v`)
    await fs.writeFile(file, code)
    const own: Source = { path: file, modules: [name] }
    const { scopes, error } = await examine(root, [own, ...sources], name, {})
    return {
      name,
      ports: scopes.at(0)?.ports ?? [],
      error: error?.replaceAll(`${folder}/`, ""),
    }
  } finally {
    await fs.rm(folder, { recursive: true, force: true })
  }
}

export async function listDesigns(root: string) {
  const nodes = await nodesIn(root, DESIGNS)
  const names = nodes
    .map(({ path: file }) => /^flow\/(\w+)\.json$/.exec(file)?.[1])
    .filter((name) => name !== undefined)
  const testbenches: string[] = []
  for (const name of names) {
    try {
      const { content } = await loadDesign(root, name)
      if ((JSON.parse(content) as Design).testbench) testbenches.push(name)
    } catch {
      // Damaged, opening it says so.
    }
  }
  return { names, testbenches }
}

function designFile(root: string, name: string) {
  checkName(name)
  return resolveInRoot(root, path.join(DESIGNS, `${name}.json`))
}

export async function loadDesign(root: string, name: string) {
  const { target, relative } = await designFile(root, name)
  if (!(await regularFile(target, relative))) {
    throw new UserError(`There is no design named ${name}.`)
  }
  return { content: await fs.readFile(target, "utf8") }
}

export async function saveDesign(root: string, name: string, content: string) {
  const { target, relative } = await designFile(root, name)
  await regularFile(target, relative)
  await fs.mkdir(path.dirname(target), { recursive: true })
  // Written next to it first, so that a crash can't leave half a design.
  const unfinished = `${target}.unfinished`
  await fs.writeFile(unfinished, content)
  await fs.rename(unfinished, target)
  return {}
}

// Asks before it overwrites a file that the flow generator didn't make.
export async function saveGenerated(
  root: string,
  name: string,
  verilog: string,
  overwrite: boolean
) {
  checkName(name)
  const { target, relative } = await resolveInRoot(root, `rtl/${name}.v`)
  const exists = await regularFile(target, relative)
  if (exists && !overwrite) {
    const current = await fs.readFile(target, "utf8")
    if (!current.startsWith(GENERATED_MARK)) {
      return { path: relative, exists: true }
    }
  }
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, verilog)
  return { path: relative, exists: false }
}

export async function checkDesign(root: string, name: string) {
  const { sources } = await findSources(root)
  const checks = ["-t", "null", "-Wall", "-Wno-timescale"]
  return compile(root, sources, name, checks)
}
