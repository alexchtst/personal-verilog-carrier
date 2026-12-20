import { promises as fs } from "node:fs"
import path from "node:path"

import { CLOCK_GENERATOR } from "../src/lib/flow/flow-design.ts"
import { moduleNameError } from "../src/lib/project/verilog.ts"
import { checkDesign, findSources } from "./flow.ts"
import { UserError, regularFile, resolveInRoot, versionOf } from "./shared.ts"

// Saves what the app makes for a testbench in tb/<module>.v: readers, streamers and
// the testbench itself.

const MARK = "// Generated for a testbench, seal "

const sealOf = (content: string) => versionOf(content).slice(0, 12)

// Whether the file is still as it was generated.
function isUntouched(file: string) {
  const text = file.replaceAll("\r\n", "\n")
  const end = text.indexOf("\n")
  return (
    text.startsWith(MARK) &&
    text.slice(MARK.length, end) === sealOf(text.slice(end + 1))
  )
}

// A built-in module as a file of the project: make only finds those. Gives its path
// when it wasn't there yet.
export async function copyBuiltIn(root: string, name: string) {
  const error = moduleNameError(name)
  if (error) throw new UserError(error)
  const { sources } = await findSources(root)
  const source = sources.find(({ modules }) => modules.includes(name))
  if (!source?.builtIn) return {}
  const { target, relative } = await resolveInRoot(root, `tb/${name}.v`)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.copyFile(source.path, target, fs.constants.COPYFILE_EXCL)
  return { path: relative }
}

// `isNew` is false when the file is generated again: then it's only a question
// when it was changed by hand.
export async function saveTestbenchFile(
  root: string,
  name: string,
  content: string,
  { isNew, overwrite }: { isNew: boolean; overwrite: boolean }
) {
  const error = moduleNameError(name)
  if (error) throw new UserError(error)
  const { target, relative } = await resolveInRoot(root, `tb/${name}.v`)
  if ((await regularFile(target, relative)) && !overwrite) {
    const current = await fs.readFile(target, "utf8")
    if (isNew || !isUntouched(current)) return { path: relative, exists: true }
  }
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, `${MARK}${sealOf(content)}\n${content}`)

  const usesClock = new RegExp(`^\\s*${CLOCK_GENERATOR}\\b`, "m").test(content)
  const clock = usesClock ? await copyBuiltIn(root, CLOCK_GENERATOR) : {}
  const makefile = await fs
    .readFile(path.join(root, "Makefile"), "utf8")
    .catch(() => "")
  return {
    path: relative,
    exists: false,
    added: clock.path ? [clock.path] : [],
    check: await checkDesign(root, name),
    // From before testbenches could have parts of their own.
    oldMakefile: /\biverilog\b/.test(makefile) && !/-y *tb\b/.test(makefile),
  }
}
