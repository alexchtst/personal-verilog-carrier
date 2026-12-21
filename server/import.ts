import { constants, promises as fs } from "node:fs"
import path from "node:path"

import { topsOf } from "./modules.ts"
import { UserError, realFolder } from "./shared.ts"
import { fillTemplate } from "./template.ts"

// A project made without this app, such as a Vivado project or a repository with
// src or hdl, is copied into a new project. The folder it comes from is only read.

export type ImportKind =
  "design" | "testbench" | "header" | "memory" | "constraint"

export type ImportFile = {
  from: string // full path
  shown: string // relative to the folder, or the full path when outside it
  to: string // in the new project
  kind: ImportKind
  modules: string[]
}

const MAX_FILES = 3000
const MAX_DEPTH = 12
const MAX_CODE_SIZE = 2 * 1024 * 1024

// Made by the tools, not by the user: Vivado's runs, simulations and IP output.
const isSkipped = (name: string) =>
  name.startsWith(".") ||
  ["node_modules", "build", "xsim.dir", "__pycache__"].includes(name) ||
  /\.(runs|cache|hw|ip_user_files|sim|gen)$/i.test(name)

const kindOf = (file: string): ImportKind | undefined => {
  const extension = path.extname(file).toLowerCase()
  if (extension === ".v" || extension === ".sv") return "design"
  if (extension === ".vh" || extension === ".svh") return "header"
  if ([".mem", ".coe", ".hex", ".mif"].includes(extension)) return "memory"
  if (extension === ".xdc") return "constraint"
}

// Folders that only say what is in them, left out of the new path.
const isContainer = (name: string) =>
  /^(src|srcs|source|sources|rtl|hdl|verilog|design|sources_\d+|sim_\d+|constrs_\d+|new|imports|tb|sim|test|tests|testbench|constraints?|mem|memory|data)$/i.test(
    name
  ) || /\.srcs$/i.test(name)

const isTestFolder = (name: string) =>
  /^(sim|sim_\d+|tb|test|tests|testbench|verification)$/i.test(name)

const withoutComments = (code: string) =>
  code.replace(/"(?:\\.|[^"\\\n])*"|\/\/.*|\/\*[\s\S]*?\*\//g, " ")

function modulesIn(code: string) {
  return [
    ...code.matchAll(/\bmodule\s+(?:(?:automatic|static)\s+)?([A-Za-z_]\w*)/g),
  ].map((match) => match[1])
}

// A testbench has no ports, or is named like one.
function isTestbench(code: string, modules: string[]) {
  if (modules.some((name) => /^tb_|_tb$|^tb$|testbench/i.test(name))) {
    return true
  }
  return modules.length > 0 && modules.every((name) => !hasPorts(code, name))
}

// Where the brackets that start at `start` end, after the closing one.
function afterBrackets(code: string, start: number) {
  let depth = 0
  for (let index = start; index < code.length; index += 1) {
    if (code[index] === "(") depth += 1
    else if (code[index] === ")" && --depth === 0) return index + 1
  }
  return code.length
}

// Whether the header of `name` lists ports, past its parameters `#( … )`.
function hasPorts(code: string, name: string) {
  const match = new RegExp(
    `\\bmodule\\s+(?:(?:automatic|static)\\s+)?${name}\\b`
  ).exec(code)
  if (!match) return false
  const skipSpace = (index: number) => {
    while (/\s/.test(code[index] ?? "")) index += 1
    return index
  }
  let index = skipSpace(match.index + match[0].length)
  if (code[index] === "#") {
    index = skipSpace(index + 1)
    if (code[index] === "(") index = skipSpace(afterBrackets(code, index))
  }
  if (code[index] !== "(") return false
  const end = afterBrackets(code, index)
  return code.slice(index + 1, end - 1).trim().length > 0
}

// Every file of the folder that can be used, with the folders of Vivado's own
// output left out.
async function walk(folder: string) {
  const found: string[] = []
  const projects: string[] = []
  let isCut = false
  async function visit(current: string, depth: number) {
    if (depth > MAX_DEPTH) return
    const entries = await fs
      .readdir(current, { withFileTypes: true })
      .catch(() => [])
    for (const entry of entries) {
      if (isSkipped(entry.name)) continue
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) await visit(full, depth + 1)
      else if (entry.isFile() && /\.xpr$/i.test(entry.name)) projects.push(full)
      else if (entry.isFile() && kindOf(entry.name)) {
        if (found.length >= MAX_FILES) {
          isCut = true
          return
        }
        found.push(full)
      }
    }
  }
  await visit(folder, 0)
  return { found, projects, isCut }
}

// The files of a Vivado project, which can be anywhere on the computer. With
// the fileset they are in: sim_1 has the testbenches.
async function vivadoFiles(project: string) {
  const content = await fs.readFile(project, "utf8").catch(() => "")
  const folder = path.dirname(project)
  const sources = path.join(
    folder,
    `${path.basename(project, path.extname(project))}.srcs`
  )
  const files: { file: string; isTest: boolean }[] = []
  for (const set of content.split(/<FileSet\b/).slice(1)) {
    const isTest = /Type="SimulationSrcs"/.test(set.slice(0, 300))
    for (const [, value] of set.matchAll(/<File\s+Path="([^"]+)"/g)) {
      const file = path.resolve(
        value
          .replace(/\$PPRDIR/g, folder)
          .replace(/\$PSRCDIR/g, sources)
          .replace(/&amp;/g, "&")
      )
      if (kindOf(file)) files.push({ file, isTest })
    }
  }
  return files
}

const cleanPart = (part: string) => part.replace(/[^\w.+-]/g, "_")

export async function scanImport(source: string) {
  const folder = await realFolder(source)
  const { found, projects, isCut } = await walk(folder)
  // Vivado's filesets say what a file is: no guess is needed for those.
  const tests = new Set<string>()
  const designs = new Set<string>()
  for (const project of projects) {
    for (const { file, isTest } of await vivadoFiles(project)) {
      const stat = await fs.stat(file).catch(() => null)
      if (!stat?.isFile()) continue
      const real = await fs.realpath(file)
      if (!found.includes(real)) found.push(real)
      if (isTest) tests.add(real)
      else designs.add(real)
    }
  }

  // A Vivado project in a folder of the chosen one starts the paths of its files.
  const projectFolders = projects
    .map((project) => path.dirname(project))
    .sort((a, b) => b.length - a.length)
  const files: ImportFile[] = []
  for (const from of found) {
    const relative = path.relative(folder, from)
    const isOutside = relative.startsWith("..") || path.isAbsolute(relative)
    const home = projectFolders.find((item) => from.startsWith(`${item}/`))
    const parts = isOutside
      ? [path.basename(from)]
      : path.relative(home ?? folder, from).split(path.sep)
    const folders = parts.slice(0, -1)
    const isDesign = designs.has(from) && !tests.has(from)
    const isTest = tests.has(from) || (!isDesign && folders.some(isTestFolder))
    let kind = kindOf(from)!
    let modules: string[] = []
    if (kind === "design") {
      const stat = await fs.stat(from)
      const code =
        stat.size > MAX_CODE_SIZE
          ? ""
          : withoutComments(await fs.readFile(from, "utf8"))
      modules = modulesIn(code)
      if (isTest || (!isDesign && isTestbench(code, modules))) {
        kind = "testbench"
      }
    }
    const base = {
      design: "rtl",
      testbench: "tb",
      header: isTest ? "tb" : "rtl",
      memory: isTest ? "memory/tb" : "memory/rtl",
      constraint: "constraints",
    }[kind]
    const kept = folders.slice(folders.findIndex((name) => !isContainer(name)))
    const inside = folders.every(isContainer) ? [] : kept
    files.push({
      from,
      shown: isOutside ? from : relative.split(path.sep).join("/"),
      to: [base, ...[...inside, parts.at(-1)!].map(cleanPart)].join("/"),
      kind,
      modules,
    })
  }

  // Two files with the same new path keep more of where they were.
  const counts = new Map<string, number>()
  for (const file of files) counts.set(file.to, (counts.get(file.to) ?? 0) + 1)
  const used = new Set<string>()
  for (const file of files) {
    let to = file.to
    if ((counts.get(to) ?? 0) > 1 && !path.isAbsolute(file.shown)) {
      const base = to.startsWith("memory/")
        ? to.split("/", 2).join("/")
        : to.split("/")[0]
      to = [base, ...file.shown.split("/").map(cleanPart)].join("/")
    }
    for (let number = 2; used.has(to); number += 1) {
      to = file.to.replace(/(\.\w+)$/, `_${number}$1`)
    }
    used.add(to)
    file.to = to
  }
  files.sort((a, b) => a.kind.localeCompare(b.kind) || a.to.localeCompare(b.to))

  const design = files
    .filter(({ kind, modules }) => kind === "design" && modules.length)
    .map(({ from, modules }) => ({ path: from, modules }))
  const tops = (await topsOf("/", design)).map(({ name }) => name)
  return { folder, files, tops, isVivado: projects.length > 0, isCut }
}

// A new project in `parent`/`name`, with the chosen files of `source` copied
// into it. Nothing of `source` changes.
export async function importProject(
  source: string,
  parent: string,
  name: string,
  chosen: string[],
  projectName: string
) {
  if (!/^[\w.+-]+$/.test(name) || name === "." || name === "..") {
    throw new UserError(
      "Use only letters, numbers, ., -, + and _ for the folder."
    )
  }
  const { folder, files } = await scanImport(source)
  const target = path.join(await realFolder(parent), name)
  const relative = path.relative(folder, target)
  if (!relative.startsWith("..") && !path.isAbsolute(relative)) {
    throw new UserError(
      `Choose a place outside ${folder}, so that it stays as it is.`
    )
  }
  const existing = await fs.readdir(target).catch(() => null)
  if (existing?.length) throw new UserError(`${target} isn't empty.`)

  const picked = files.filter(({ from }) => chosen.includes(from))
  if (!picked.length) throw new UserError("Choose at least one file.")
  await fs.mkdir(target, { recursive: true })
  await fillTemplate(target, projectName)
  for (const { from, to } of picked) {
    const copy = path.join(target, to)
    await fs.mkdir(path.dirname(copy), { recursive: true })
    await fs.copyFile(from, copy, constants.COPYFILE_EXCL).catch((reason) => {
      // A template file with the same name stays.
      if (reason?.code !== "EEXIST") throw reason
    })
  }
  return target
}
