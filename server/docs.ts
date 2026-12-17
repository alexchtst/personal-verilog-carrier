import { promises as fs } from "node:fs"
import path from "node:path"

import { docNameError, parseDoc } from "../src/lib/docs/doc.ts"
import { UserError, regularFile, resolveInRoot, versionOf } from "./shared.ts"

// The documentation of modules: Markdown files in a folder that the user chose, see
// doc.ts for what is in them. Other files in that folder are never changed.

const MAX_SIZE = 5 * 1024 * 1024

async function docFile(root: string, name: string) {
  const error = docNameError(name)
  if (error) throw new UserError(error)
  return resolveInRoot(root, `${name}.md`)
}

// The contents, when it's the documentation of a module.
async function readDoc(target: string, relative: string) {
  const stat = await regularFile(target, relative)
  if (!stat || stat.size > MAX_SIZE) return
  const content = await fs.readFile(target, "utf8")
  return parseDoc(content) && content
}

export async function listDocs(root: string) {
  const files: { name: string; content: string; version: string }[] = []
  const others: string[] = [] // Markdown, but not made here
  for (const entry of await fs.readdir(root, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue
    const name = entry.name.slice(0, -".md".length)
    const content = docNameError(name)
      ? undefined
      : await readDoc(path.join(root, entry.name), entry.name)
    if (content === undefined) others.push(entry.name)
    else files.push({ name, content, version: versionOf(content) })
  }
  return { files, others }
}

// Without a version it has to be a new file. With one, the file must still have the
// contents that were opened.
export async function saveDoc(
  root: string,
  name: string,
  content: string,
  version?: unknown
) {
  const { target, relative } = await docFile(root, name)
  if (!version) {
    if (await fs.lstat(target).catch(() => null)) {
      throw new UserError(`${relative} already exists in this folder.`)
    }
    await fs.writeFile(target, content, { flag: "wx" })
    return { version: versionOf(content) }
  }
  const stat = await regularFile(target, relative)
  if (!stat || versionOf(await fs.readFile(target)) !== version) {
    return { conflict: true }
  }
  // Written next to it first, so that a crash can't leave half a file.
  const unfinished = `${target}.unfinished`
  await fs.writeFile(unfinished, content)
  await fs.rename(unfinished, target)
  return { version: versionOf(content) }
}

export async function deleteDoc(root: string, name: string) {
  const { target, relative } = await docFile(root, name)
  if ((await readDoc(target, relative)) === undefined) {
    throw new UserError(`${relative} isn't the documentation of a module.`)
  }
  await fs.rm(target)
  return {}
}
