import { promises as fs } from "node:fs"
import path from "node:path"

import { findSources, type Source } from "./flow.ts"

// Which modules a project has and what is inside them, from the code alone: without
// the compiler, so it also works while there are mistakes in it.

// For each module the other ones that it instantiates.
async function instancesIn(root: string, sources: Source[]) {
  const names = new Set(sources.flatMap(({ modules }) => modules))
  const uses = new Map<string, Set<string>>()
  for (const source of sources) {
    const code = (await fs.readFile(path.resolve(root, source.path), "utf8"))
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
export async function topsOf(root: string, sources: Source[]) {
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

export async function listCode(root: string) {
  const { sources } = await findSources(root)
  const own = sources.filter(({ builtIn }) => !builtIn)
  const design = own.filter(({ testbench }) => !testbench)
  const uses = await instancesIn(root, sources)
  return {
    modules: own
      .flatMap(({ path: file, modules }) =>
        modules.map((name) => ({
          name,
          file,
          // The other modules it has inside, of this project or of the library.
          submodules: [...(uses.get(name) ?? [])].sort(),
        }))
      )
      .sort((a, b) => a.name.localeCompare(b.name)),
    tops: (await topsOf(root, design)).map(({ name }) => name),
  }
}
