import { promises as fs } from "node:fs"
import path from "node:path"

import {
  VIVADO_MARK,
  VIVADO_SCRIPT,
  partError,
  vivadoName,
  vivadoScript,
  type VivadoInfo,
  type VivadoSettings,
} from "../src/lib/project/vivado.ts"
import { findSources, type Source } from "./flow.ts"
import { UserError, nodesIn, regularFile, resolveInRoot } from "./shared.ts"

// Export to Vivado: what can be chosen for it, and saving the script.

// For each module the other ones that it instantiates.
async function instancesIn(root: string, sources: Source[]) {
  const names = new Set(sources.flatMap(({ modules }) => modules))
  const uses = new Map<string, Set<string>>()
  for (const source of sources) {
    const code = (await fs.readFile(path.join(root, source.path), "utf8"))
      .replace(/"(?:\\.|[^"\\\n])*"|\/\/.*|\/\*[\s\S]*?\*\//g, " ")
      .replace(/`(?:define|include)\b.*/g, " ")
    // "spi_burst #(.W(8)) uut (", or without parameters.
    for (const part of code.split(/\bmodule\b(?!\w)/).slice(1)) {
      const [name] = /[A-Za-z_]\w*/.exec(
        part.replace(/^\s*(automatic|static)\b/, "")
      ) ?? [""]
      const found = [
        ...part.matchAll(/\b([A-Za-z_]\w*)\s*(?:#\s*\(|[A-Za-z_]\w*\s*[[(])/g),
      ]
        .map((match) => match[1])
        .filter((other) => other !== name && names.has(other))
      uses.set(name, new Set(found))
    }
  }
  return uses
}

function everythingIn(uses: Map<string, Set<string>>, name: string) {
  const found = new Set<string>()
  const left = [...(uses.get(name) ?? [])]
  for (let next = left.pop(); next !== undefined; next = left.pop()) {
    if (next === name || found.has(next)) continue
    found.add(next)
    left.push(...(uses.get(next) ?? []))
  }
  return found
}

// Modules that aren't inside another one, the largest first.
async function topsOf(root: string, sources: Source[]) {
  const uses = await instancesIn(root, sources)
  const used = new Set([...uses.values()].flatMap((names) => [...names]))
  return sources
    .flatMap(({ path: file, modules }) =>
      modules.map((name) => ({
        name,
        file,
        uses: everythingIn(uses, name).size,
      }))
    )
    .filter(({ name }) => !used.has(name))
    .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name))
}

const contentOf = (root: string, file: string) =>
  fs.readFile(path.join(root, file), "utf8").catch(() => "")

// The script from before has the last choices. Another script can have the part.
async function readSettings(root: string): Promise<Partial<VivadoSettings>> {
  const script = await contentOf(root, VIVADO_SCRIPT)
  if (script.startsWith(VIVADO_MARK)) {
    const value = (name: string) =>
      new RegExp(`^set ${name} \\{?([^\\s{}]*)`, "m").exec(script)?.[1]
    return { part: value("PART"), top: value("TOP"), simTop: value("SIM_TOP") }
  }
  for (const { path: file } of await nodesIn(root, "scripts")) {
    if (!file.endsWith(".tcl")) continue
    const part = /\bxc[a-z0-9]+-[a-z0-9-]+\b/i.exec(await contentOf(root, file))
    if (part) return { part: part[0] }
  }
  return {}
}

// Of the newest Vivado, in the folders where its installer puts it.
async function findVivado() {
  const found: string[] = []
  const folders = ["/tools/Xilinx", "/tools/xilinx", "/opt/Xilinx"]
  const home = process.env.HOME
  if (home) folders.push(path.join(home, "Xilinx"))
  for (const folder of folders) {
    const versions = [
      // Since 2025.1 the version comes first.
      ...(await fs.readdir(folder).catch(() => [])).map((name) => ({
        version: name,
        path: path.join(folder, name, "Vivado"),
      })),
      ...(await fs.readdir(path.join(folder, "Vivado")).catch(() => [])).map(
        (name) => ({ version: name, path: path.join(folder, "Vivado", name) })
      ),
    ].filter(({ version }) => /^\d{4}\.\d/.test(version))
    versions.sort((a, b) => a.version.localeCompare(b.version))
    for (const { path: place } of versions) {
      const file = path.join(place, "bin", "vivado")
      if (await fs.stat(file).catch(() => null)) found.push(file)
    }
  }
  return found.at(-1) ?? ""
}

export async function vivadoInfo(root: string): Promise<VivadoInfo> {
  const { sources } = await findSources(root)
  const own = sources.filter(({ builtIn }) => !builtIn)
  const [tops, testbenches, constraints, settings, program] = await Promise.all(
    [
      topsOf(
        root,
        own.filter(({ testbench }) => !testbench)
      ),
      topsOf(
        root,
        own.filter(({ testbench }) => testbench)
      ),
      nodesIn(root, "constraints"),
      readSettings(root),
      findVivado(),
    ]
  )
  return {
    settings,
    tops,
    testbenches: testbenches.map(({ name }) => name),
    constraints: constraints
      .map(({ path: file }) => file)
      .filter((file) => file.endsWith(".xdc")),
    program,
  }
}

// Doesn't replace a script with the same name that isn't from here, unless asked to.
export async function saveVivado(
  root: string,
  { part, top, simTop }: VivadoSettings,
  overwrite: boolean
) {
  const error = partError(part)
  if (error) throw new UserError(error)
  if (!/^\w+$/.test(top) || !/^\w*$/.test(simTop)) {
    throw new UserError("Choose a top module.")
  }
  const { target, relative } = await resolveInRoot(root, VIVADO_SCRIPT)
  if ((await regularFile(target, relative)) && !overwrite) {
    const current = await fs.readFile(target, "utf8")
    if (!current.startsWith(VIVADO_MARK))
      return { path: relative, exists: true }
  }
  await fs.mkdir(path.dirname(target), { recursive: true })
  const name = vivadoName(path.basename(root))
  await fs.writeFile(target, vivadoScript(name, { part, top, simTop }))
  return { path: relative, exists: false }
}
