import { spawn, type ChildProcess } from "node:child_process"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"

import type { RunSignal, RunStatus } from "../src/lib/flow/flow-design.ts"
import { includesIn } from "../src/lib/project/headers.ts"
import {
  LIBRARY,
  filesFor,
  findHeaders,
  icarus,
  includeFolders,
  type Source,
} from "./flow.ts"
import { UserError, regularFile, resolveInRoot, versionOf } from "./shared.ts"

// Simulates with Icarus Verilog. What is generated for a run and its results are
// in a folder of their own. The project's files aren't copied but listed in
// files.f.

const LOG = "run.log"
export const WAVE = "wave.vcd"
const FILES = "files.f"

const MAX_SECONDS = 60
const MAX_WAVE = 20 * 1024 * 1024
const MAX_LOG = 1024 * 1024

// The running simulations, and why they were ended.
const running = new Map<
  string,
  { child?: ChildProcess; reason?: "stopped" | "timeout" | "full" }
>()

// `name` is what the message calls it. The folder for temporary files is removed
// at the end.
export async function whileRunning<T>(
  key: string,
  name: string,
  task: (temporary: string) => Promise<T>
) {
  if (running.has(key)) throw new UserError(`${name} is already running.`)
  running.set(key, {})
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "flow-"))
  try {
    return await task(temporary)
  } finally {
    running.delete(key)
    await fs.rm(temporary, { recursive: true, force: true })
  }
}

export function stopSimulation(key: string) {
  const state = running.get(key)
  if (state) {
    state.reason ??= "stopped"
    state.child?.kill("SIGKILL")
  }
  return {}
}

function simulate(
  key: string,
  root: string,
  compiled: string,
  wave: string
): Promise<{ output: string; status: RunStatus }> {
  const state = running.get(key)!
  return new Promise((resolve, reject) => {
    // In the root, so that $readmemh finds memory/rtl/... -n ends at $stop.
    const child = spawn("vvp", ["-n", compiled], {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
    })
    state.child = child
    const end = (reason: "stopped" | "timeout" | "full") => {
      state.reason ??= reason
      child.kill("SIGKILL")
    }
    if (state.reason) end(state.reason)

    let output = ""
    const collect = (chunk: string) => {
      if (output.length < MAX_LOG) output += chunk
    }
    child.stdout.setEncoding("utf8").on("data", collect)
    child.stderr.setEncoding("utf8").on("data", collect)

    const timeout = setTimeout(() => end("timeout"), MAX_SECONDS * 1000)
    const sizeCheck = setInterval(async () => {
      const stat = await fs.stat(wave).catch(() => null)
      if (stat && stat.size > MAX_WAVE) end("full")
    }, 100)
    const finish = () => {
      clearTimeout(timeout)
      clearInterval(sizeCheck)
    }
    child.on("error", (error: NodeJS.ErrnoException) => {
      finish()
      reject(
        error.code === "ENOENT"
          ? new UserError("Icarus Verilog (vvp) isn't installed.")
          : error
      )
    })
    child.on("close", (code) => {
      finish()
      if (output.length >= MAX_LOG) output += "\n(The rest isn't kept.)\n"
      resolve({
        output,
        status: state.reason ?? (code === 0 ? "done" : "failed"),
      })
    })
  })
}

// Compiles and runs, inside whileRunning. Signals that can't be recorded are left
// out, the rest is returned.
export async function runSimulation({
  key,
  temporary,
  root,
  folder,
  relative,
  sources,
  modules,
  generated = [],
  top,
  signals: wanted,
  testbench,
}: {
  key: string
  temporary: string
  root: string
  folder: string // for the results
  relative: string // the same folder, from the root
  sources: Source[] // every file that can be used
  modules: string[] // what is needed from them
  generated?: string[] // other files in the folder
  top: string // the testbench module
  signals: RunSignal[]
  // `firstLine` is the line that records the first of the signals.
  testbench: (signals: RunSignal[]) => { code: string; firstLine: number }
}) {
  const write = (file: string, content: string) =>
    fs.writeFile(path.join(folder, file), content)

  // Built-in modules are copied, they aren't part of the project.
  async function writeFiles(list: Source[]) {
    const folders = await includeFolders(
      root,
      sources.filter(({ builtIn }) => !builtIn)
    )
    const paths: string[] = []
    for (const source of list) {
      if (source.builtIn) {
        const file = path.basename(source.path)
        await fs.copyFile(path.join(LIBRARY, file), path.join(folder, file))
        paths.push(`${relative}/${file}`)
      } else {
        paths.push(source.path)
      }
    }
    const lines = [
      `// iverilog -g2012 -c ${relative}/${FILES} -s ${top} -o <file>`,
      "// Run it from the root of the project.",
      // For files that don't have their own.
      "+timescale+1ns/1ps",
      ...folders.map((item) => `+incdir+${item}`),
      ...paths,
      ...[...generated, `${top}.v`].map((file) => `${relative}/${file}`),
    ]
    await write(FILES, lines.join("\n") + "\n")
  }

  const compiled = path.join(temporary, "compiled")
  let signals = wanted
  // Some signals can't be recorded, such as a variable of an automatic function.
  // Those are left out and the rest is tried again.
  async function compile() {
    const topFile = `${relative}/${top}.v`
    signals = wanted
    for (;;) {
      const { code, firstLine } = testbench(signals)
      await write(`${top}.v`, code)
      const result = await icarus(root, [
        "-Wall",
        "-Wno-timescale",
        ...["-c", `${relative}/${FILES}`, "-s", top, "-o", compiled],
      ])
      if (result.ok) return result
      const refused = new Set<number>()
      for (const line of result.output.split("\n")) {
        if (!line.startsWith(`${topFile}:`)) continue
        refused.add(parseInt(line.slice(topFile.length + 1)) - firstLine)
      }
      const kept = signals.filter((_, index) => !refused.has(index))
      if (kept.length === signals.length) return result
      signals = kept
    }
  }

  let files = await filesFor(root, sources, modules)
  await writeFiles(files)
  let result = await compile()
  if (!result.ok) {
    // A file can also need one that only has macros, for example.
    const ownFiles = files
    files = sources
    await writeFiles(files)
    const second = await compile()
    if (second.ok) {
      result = second
    } else {
      files = ownFiles
      await writeFiles(files)
    }
  }

  const log = [result.output]
  let status: RunStatus = "failed"
  if (result.ok) {
    const wave = path.join(folder, WAVE)
    const simulation = await simulate(key, root, compiled, wave)
    status = simulation.status
    const lines = simulation.output.split("\n")
    // About the recording itself.
    log.push(
      lines
        .filter((line) => !/^VCD (info|warning: array word)/.test(line))
        .join("\n")
        .trim()
    )
  }
  await write(LOG, log.filter(Boolean).join("\n\n") + "\n")

  const versions: Record<string, string> = {}
  for (const { path: file, builtIn } of files) {
    if (builtIn) continue
    versions[file] = versionOf(await fs.readFile(path.join(root, file)))
  }
  // The results are also old when a constant changes.
  for (const file of await usedHeaders(root, Object.keys(versions))) {
    versions[file] = versionOf(await fs.readFile(path.join(root, file)))
  }
  return { status, signals, files: versions }
}

// The headers that these files include, also in each other.
async function usedHeaders(root: string, files: string[]) {
  const headers = await findHeaders(root)
  const used = new Set<string>()
  const open = [...files]
  for (let file = open.pop(); file !== undefined; file = open.pop()) {
    const text = await fs.readFile(path.join(root, file), "utf8")
    const names = new Set(includesIn(text).map(({ name }) => name))
    for (const header of headers) {
      if (used.has(header) || !names.has(path.posix.basename(header))) continue
      used.add(header)
      open.push(header)
    }
  }
  return used
}

// Reads at most `limit` bytes, and nothing when the file isn't there.
async function readStart(file: string, relative: string, limit: number) {
  if (!(await regularFile(file, relative))) return ""
  const handle = await fs.open(file)
  try {
    const { size } = await handle.stat()
    const data = Buffer.alloc(Math.min(size, limit))
    const { bytesRead } = await handle.read(data, 0, data.length, 0)
    return data.toString("utf8", 0, bytesRead)
  } finally {
    await handle.close()
  }
}

// What a run left in its folder. `files` are the versions that it used.
export async function readResults(
  root: string,
  folder: string,
  relative: string,
  files: Record<string, string>
) {
  const read = (file: string, limit: number) =>
    readStart(path.join(folder, file), `${relative}/${file}`, limit)

  // Files that are no longer what was simulated.
  const changed: string[] = []
  for (const [file, version] of Object.entries(files)) {
    const { target: source } = await resolveInRoot(root, file)
    const data = await fs.readFile(source).catch(() => null)
    if (!data || versionOf(data) !== version) changed.push(file)
  }
  return {
    changed,
    log: await read(LOG, 2 * MAX_LOG),
    wave: await read(WAVE, 2 * MAX_WAVE),
  }
}
