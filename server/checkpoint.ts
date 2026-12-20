import { promises as fs } from "node:fs"
import path from "node:path"

import { BEHAVIOR, SETUP } from "./behavior.ts"
import { RUN_NAME, UserError, nodesIn, timeName, versionOf } from "./shared.ts"

// A checkpoint is a folder .chkpt/<date>_<time> with the files that changed since
// the checkpoint before it. The first one holds every file.

export const CHECKPOINTS = ".chkpt"
const MANIFEST = "checkpoint.json"
const tracked = [
  "rtl",
  "tb",
  "memory",
  "flow",
  "notes",
  BEHAVIOR,
  "plan", // from older versions of the app
  "scripts",
  "constraints",
  "Makefile",
]

type Manifest = {
  createdAt: string
  added: string[]
  changed: string[]
  deleted: string[]
  // Every tracked file at that moment with its version, also the unchanged ones.
  // The next checkpoint is compared with this.
  files: Record<string, string>
}

// Deleting a checkpoint folder by hand is fine: the one before it counts then.
async function lastManifest(folder: string) {
  let last: Manifest | undefined
  for (const name of await fs.readdir(folder).catch(() => [])) {
    try {
      const file = path.join(folder, name, MANIFEST)
      const manifest: Manifest = JSON.parse(await fs.readFile(file, "utf8"))
      if (!manifest.files || !manifest.createdAt) continue
      if (!last || manifest.createdAt > last.createdAt) last = manifest
    } catch {
      // Not a checkpoint.
    }
  }
  return last
}

export async function createCheckpoint(root: string) {
  const folder = path.join(root, CHECKPOINTS)
  const stat = await fs.lstat(folder).catch(() => null)
  if (stat && !stat.isDirectory()) {
    throw new UserError(`${CHECKPOINTS} is not a regular folder.`)
  }

  const last = await lastManifest(folder)
  const now = new Date()
  const name = timeName(now)
  const target = path.join(folder, name)
  if (await fs.lstat(target).catch(() => null)) {
    throw new UserError(
      "There is already a checkpoint for this second. Try again."
    )
  }

  const manifest: Manifest = {
    createdAt: now.toISOString(),
    added: [],
    changed: [],
    deleted: [],
    files: {},
  }
  // Gets its real name once complete, so a failure never leaves half a checkpoint.
  const unfinished = path.join(folder, `.unfinished-${name}`)
  try {
    const found = await Promise.all(tracked.map((item) => nodesIn(root, item)))
    for (const { path: file, folder: isFolder } of found.flat()) {
      if (isFolder) continue
      // Simulation runs are results, and their waves can be large.
      const [area, run = ""] = file.split("/")
      if (area === "flow" && RUN_NAME.test(run)) continue
      if (area === BEHAVIOR && path.basename(file) !== SETUP) continue
      const source = path.join(root, file)
      const data = await fs.readFile(source)
      const version = versionOf(data)
      const before = last?.files[file]
      manifest.files[file] = version
      if (version === before) continue

      manifest[before ? "changed" : "added"].push(file)
      const copy = path.join(unfinished, file)
      await fs.mkdir(path.dirname(copy), { recursive: true })
      await fs.writeFile(copy, data)
    }
    manifest.deleted = Object.keys(last?.files ?? {}).filter(
      (file) => !(file in manifest.files)
    )

    const { added, changed, deleted } = manifest
    const isEmpty = !added.length && !changed.length && !deleted.length
    if (!isEmpty) {
      await fs.mkdir(unfinished, { recursive: true })
      await fs.writeFile(
        path.join(unfinished, MANIFEST),
        JSON.stringify(manifest, null, 2) + "\n"
      )
      await fs.rename(unfinished, target)
    }
    return {
      // Null when nothing changed, then there is no new folder.
      folder: isEmpty ? null : `${CHECKPOINTS}/${name}`,
      first: !last,
      added,
      changed,
      deleted,
    }
  } catch (error) {
    await fs.rm(unfinished, { recursive: true, force: true })
    throw error
  }
}
