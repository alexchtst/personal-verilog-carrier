import { constants, promises as fs, type Dirent } from "node:fs"
import type { IncomingMessage } from "node:http"
import os from "node:os"
import path from "node:path"
import type { Connect, Plugin } from "vite"

import {
  isEditable,
  isMemory,
  isMemoryFile,
  memoryFolders,
  nameError,
  newFileNameError,
} from "../src/lib/project/files.ts"
import type { Bench } from "../src/lib/behavior/trigger.ts"
import { withExtension } from "../src/lib/project/verilog.ts"
import {
  listBehaviorResults,
  loadBehavior,
  runBehavior,
  saveBehavior,
  stopBehavior,
} from "./behavior.ts"
import { CHECKPOINTS, createCheckpoint } from "./checkpoint.ts"
import {
  checkDesign,
  describeCode,
  describeInternals,
  describeModule,
  listDesigns,
  listModules,
  loadDesign,
  saveDesign,
  saveGenerated,
} from "./flow.ts"
import { listCode } from "./modules.ts"
import { exportNotes } from "./notes-export.ts"
import { changeNotes, listNotes } from "./notes.ts"
import {
  deleteRun,
  listRuns,
  loadRun,
  renameRun,
  runDesign,
  stopRun,
} from "./run.ts"
import {
  UserError,
  nodesIn,
  realFolder,
  regularFile,
  resolveInRoot,
  toRelative,
  versionOf,
} from "./shared.ts"
import { importProject, scanImport } from "./import.ts"
import { fillTemplate, newFileContent, templateFolders } from "./template.ts"
import { copyBuiltIn, saveTestbenchFile } from "./testbench.ts"
import { saveVivado, vivadoInfo } from "./vivado.ts"

// Lets the app work with files on this computer, through POST /api/files/<action>.

// The file itself, with any symlinked folders on the way resolved.
async function resolveSource(source: string) {
  if (!path.isAbsolute(source)) throw new UserError("Use a full file path.")
  const stat = await fs.stat(source).catch(() => null)
  if (!stat?.isFile()) throw new UserError(`File not found: ${source}`)
  const folder = await fs.realpath(path.dirname(source))
  return path.join(folder, path.basename(source))
}

// Only projects of this app have a checkpoint folder.
function hasCheckpoints(entries: Dirent[]) {
  return entries.some(
    (entry) => entry.name === CHECKPOINTS && entry.isDirectory()
  )
}

function hasRtl(entries: Dirent[]) {
  return entries.some((entry) => entry.name === "rtl" && entry.isDirectory())
}

// The files shown in the app: the standard folders are always listed, so that
// files can be added to them.
async function projectFiles(root: string) {
  const items = ["rtl", "tb", "memory", "scripts", "Makefile", "README.md"]
  const found = await Promise.all(items.map((item) => nodesIn(root, item)))
  const visible = found
    .flat()
    .filter(({ path }) => !path.split("/").some((name) => name.startsWith(".")))
  const missing = templateFolders.filter(
    (folder) => !visible.some(({ path }) => path === folder)
  )
  return [...visible, ...missing.map((path) => ({ path, folder: true }))]
}

const MAX_TEXT_SIZE = 5 * 1024 * 1024

// A folder below rtl or tb, never rtl or tb itself. `exists` is false when it's
// already gone.
async function deletableFolder(body: Body) {
  const { target, relative } = await resolveInRoot(
    text(body, "root"),
    text(body, "path")
  )
  if (!isEditable(path.posix.dirname(relative))) {
    throw new UserError("Only folders inside rtl or tb can be deleted.")
  }
  const stat = await fs.lstat(target).catch(() => null)
  if (stat && !stat.isDirectory()) {
    throw new UserError(`Not a regular folder: ${relative}`)
  }
  return { target, relative, exists: !!stat }
}

type Body = Record<string, unknown>

function text(body: Body, key: string) {
  const value = body[key]
  if (typeof value !== "string" || !value || value.includes("\0")) {
    throw new UserError(`Missing ${key}.`)
  }
  return value
}

const actions: Record<string, (body: Body) => Promise<unknown>> = {
  // Contents of a folder, for the file picker. Starts in the home folder.
  async list(body) {
    const folder = await realFolder(
      body.path ? text(body, "path") : os.homedir()
    )
    const entries = []
    const found = await fs.readdir(folder, { withFileTypes: true })
    for (const entry of found) {
      if (entry.name.startsWith(".")) continue
      const entryPath = path.join(folder, entry.name)
      const stat = entry.isSymbolicLink()
        ? await fs.stat(entryPath).catch(() => null)
        : entry
      if (stat?.isDirectory() || stat?.isFile()) {
        entries.push({
          name: entry.name,
          path: entryPath,
          folder: stat.isDirectory(),
        })
      }
    }
    entries.sort(
      (a, b) =>
        Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name)
    )
    const parent = path.dirname(folder)
    return {
      path: folder,
      parent: parent === folder ? null : parent,
      // Hidden files count too, although they aren't listed.
      empty: found.length === 0,
      project: hasCheckpoints(found),
      rtl: hasRtl(found),
      entries,
    }
  },

  // Fills an empty folder with the project template.
  async init(body) {
    const root = await realFolder(text(body, "root"))
    if ((await fs.readdir(root)).length) {
      throw new UserError("The root must be an empty folder.")
    }
    return { root, files: await fillTemplate(root, text(body, "name")) }
  },

  // Continues a project made earlier, or one with an rtl folder. Only reads the
  // folder, changes nothing.
  async open(body) {
    const root = await realFolder(text(body, "root"))
    const found = await fs.readdir(root, { withFileTypes: true })
    if (!hasCheckpoints(found) && !hasRtl(found)) {
      throw new UserError(
        `This folder has no ${CHECKPOINTS} or rtl folder. Import a copy of it instead.`
      )
    }
    return { root, files: await projectFiles(root) }
  },

  // What a folder made without this app has, to copy into a new project.
  importScan: (body) => scanImport(text(body, "source")),

  async importProject(body) {
    if (!Array.isArray(body.files)) throw new UserError("Missing files.")
    const root = await importProject(
      text(body, "source"),
      text(body, "parent"),
      text(body, "folder"),
      body.files.map(String),
      text(body, "name")
    )
    return { root, files: await projectFiles(root) }
  },

  // Copies files into a folder of the root. Never moves or overwrites anything.
  async add(body) {
    const root = await realFolder(text(body, "root"))
    const folder = text(body, "folder")
    if (!Array.isArray(body.sources)) throw new UserError("Missing sources.")

    // Check everything first, so that a conflict leaves nothing half copied.
    const paths: string[] = []
    const copies: { source: string; target: string }[] = []
    for (const item of body.sources) {
      const source = await resolveSource(String(item))
      const { target, relative } = await resolveInRoot(
        root,
        path.join(folder, path.basename(source))
      )
      if (!isEditable(path.posix.dirname(relative))) {
        throw new UserError("Files can only be copied into rtl or tb.")
      }
      if (paths.includes(relative)) {
        throw new UserError(
          `Two of the files are named ${path.basename(source)}. Nothing was copied.`
        )
      }
      paths.push(relative)
      // Already in place, for example after Remove from Project: just list it.
      if (source === target) continue
      if (await fs.lstat(target).catch(() => null)) {
        throw new UserError(`${relative} already exists. Nothing was copied.`)
      }
      copies.push({ source, target })
    }

    for (const { source, target } of copies) {
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.copyFile(source, target, constants.COPYFILE_EXCL)
    }
    return { paths }
  },

  async create(body) {
    const given = text(body, "name")
    const name = body.isFolder ? given : withExtension(given)
    const error = body.isFolder ? nameError(name) : newFileNameError(name)
    if (error) throw new UserError(error)
    const { target, relative } = await resolveInRoot(
      text(body, "root"),
      path.join(text(body, "folder"), name)
    )
    if (!isEditable(path.posix.dirname(relative))) {
      throw new UserError("Files can only be created in rtl or tb.")
    }
    const stat = await fs.lstat(target).catch(() => null)
    if (stat && !(body.isFolder && stat.isDirectory())) {
      throw new UserError(
        `${relative} already exists on disk. Use Add Existing Files instead.`
      )
    }
    if (body.isFolder) {
      await fs.mkdir(target, { recursive: true })
    } else {
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.writeFile(target, newFileContent(name), { flag: "wx" })
    }
    return { path: relative }
  },

  // Text of a file, for the editor.
  async read(body) {
    const { target, relative } = await resolveInRoot(
      text(body, "root"),
      text(body, "path")
    )
    const stat = await regularFile(target, relative)
    if (!stat) throw new UserError(`${relative} no longer exists on disk.`)
    if (stat.size > MAX_TEXT_SIZE) {
      throw new UserError(`${relative} is too large to open (over 5 MB).`)
    }
    const data = await fs.readFile(target)
    // Saving a file that was decoded wrongly would damage it, so don't open it.
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
    let content: string
    try {
      content = decoder.decode(data)
    } catch {
      throw new UserError(`${relative} is not a UTF-8 text file.`)
    }
    if (content.includes("\0")) {
      throw new UserError(`${relative} is not a text file.`)
    }
    return { content, version: versionOf(data) }
  },

  // Saves the editor's text. With a version, only when the file on disk still
  // has the contents that were opened.
  async save(body) {
    const { target, relative } = await resolveInRoot(
      text(body, "root"),
      text(body, "path")
    )
    if (!isEditable(path.posix.dirname(relative))) {
      throw new UserError("Only files in rtl or tb can be changed.")
    }
    if (typeof body.content !== "string")
      throw new UserError("Missing content.")
    const stat = await regularFile(target, relative)
    if (body.version) {
      const current = stat && versionOf(await fs.readFile(target))
      if (current !== body.version) return { conflict: true }
    }
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, body.content)
    return { version: versionOf(body.content) }
  },

  // Overwrites a file with the contents of another. The name stays the same.
  async replace(body) {
    const { target, relative } = await resolveInRoot(
      text(body, "root"),
      text(body, "path")
    )
    if (!isEditable(path.posix.dirname(relative))) {
      throw new UserError("Only files in rtl or tb can be replaced.")
    }
    await regularFile(target, relative)
    const source = await resolveSource(text(body, "source"))
    if ((await fs.realpath(source)) === target) {
      throw new UserError("Choose a different file.")
    }
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.copyFile(source, target)
    return {}
  },

  // Saves a file of the memory generator. Asks before it overwrites one.
  async saveMemory(body) {
    const folder = text(body, "folder")
    const name = text(body, "name")
    const content = text(body, "content")
    const error = nameError(name)
    if (error) throw new UserError(error)
    if (!isMemoryFile(name)) throw new UserError("Use a .mem or .md file.")
    const { target, relative } = await resolveInRoot(
      text(body, "root"),
      path.join(folder, name)
    )
    if (!memoryFolders.includes(path.posix.dirname(relative))) {
      throw new UserError(`Save it in ${memoryFolders.join(" or ")}.`)
    }
    const exists = !!(await regularFile(target, relative))
    if (exists && body.overwrite !== true) return { path: relative, exists }
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, content, { flag: exists ? "w" : "wx" })
    return { path: relative, exists: false }
  },

  // The flow generator, see flow.ts.
  async flowModules(body) {
    return listModules(await realFolder(text(body, "root")))
  },
  async codeModules(body) {
    return listCode(await realFolder(text(body, "root")))
  },
  async flowModule(body) {
    const params = body.params as Record<string, string>
    const root = await realFolder(text(body, "root"))
    return describeModule(root, text(body, "module"), params ?? {})
  },
  async flowInternals(body) {
    const params = body.params as Record<string, string>
    const root = await realFolder(text(body, "root"))
    return describeInternals(root, text(body, "module"), params ?? {})
  },
  async flowDesigns(body) {
    return listDesigns(await realFolder(text(body, "root")))
  },
  async flowLoad(body) {
    return loadDesign(text(body, "root"), text(body, "name"))
  },
  async flowSave(body) {
    const content = text(body, "content")
    return saveDesign(text(body, "root"), text(body, "name"), content)
  },
  async flowRun(body) {
    const root = await realFolder(text(body, "root"))
    return runDesign(root, text(body, "name"), Number(body.cycles))
  },
  async flowStop(body) {
    return stopRun(await realFolder(text(body, "root")), text(body, "name"))
  },
  async flowRuns(body) {
    return listRuns(await realFolder(text(body, "root")))
  },
  async flowLoadRun(body) {
    return loadRun(await realFolder(text(body, "root")), text(body, "run"))
  },
  async flowRenameRun(body) {
    const root = await realFolder(text(body, "root"))
    return renameRun(root, text(body, "run"), text(body, "name"))
  },
  async flowDeleteRun(body) {
    return deleteRun(await realFolder(text(body, "root")), text(body, "run"))
  },
  async flowGenerate(body) {
    const root = await realFolder(text(body, "root"))
    const name = text(body, "name")
    const verilog = text(body, "verilog")
    const saved = await saveGenerated(root, name, verilog, !!body.overwrite)
    if (saved.exists) return saved
    return { ...saved, check: await checkDesign(root, name) }
  },

  // Readers, streamers and testbenches in tb, see testbench.ts.
  async testbenchSave(body) {
    const root = await realFolder(text(body, "root"))
    return saveTestbenchFile(root, text(body, "name"), text(body, "verilog"), {
      isNew: body.isNew === true,
      overwrite: body.overwrite === true,
    })
  },

  async testbenchBuiltIn(body) {
    const root = await realFolder(text(body, "root"))
    return copyBuiltIn(root, text(body, "name"))
  },

  // The behavior inspector, see behavior.ts.
  async behavior(body) {
    const root = await realFolder(text(body, "root"))
    return loadBehavior(root, text(body, "module"))
  },
  async behaviorResults(body) {
    return listBehaviorResults(await realFolder(text(body, "root")))
  },
  async behaviorSave(body) {
    const root = await realFolder(text(body, "root"))
    return saveBehavior(root, text(body, "module"), body.setup)
  },
  async behaviorRun(body) {
    const root = await realFolder(text(body, "root"))
    if (!body.setup) throw new UserError("Missing setup.")
    return runBehavior(root, text(body, "module"), body.setup as Partial<Bench>)
  },
  async behaviorCode(body) {
    const root = await realFolder(text(body, "root"))
    return describeCode(root, typeof body.code === "string" ? body.code : "")
  },
  async behaviorStop(body) {
    const root = await realFolder(text(body, "root"))
    return stopBehavior(root, text(body, "module"))
  },

  // The notes next to the code, see notes.ts.
  async notes(body) {
    return listNotes(await realFolder(text(body, "root")))
  },
  // As NOTES/README.md and a PDF, see notes-export.ts.
  async notesExport(body) {
    return exportNotes(await realFolder(text(body, "root")))
  },
  async changeNotes(body) {
    const root = await realFolder(text(body, "root"))
    return changeNotes(root, text(body, "path"), body.changed, body.deleted)
  },

  // Export to Vivado, see vivado.ts.
  async vivado(body) {
    return vivadoInfo(await realFolder(text(body, "root")))
  },
  async vivadoSave(body) {
    return saveVivado(
      await realFolder(text(body, "root")),
      {
        part: text(body, "part"),
        top: text(body, "top"),
        simTop: body.simTop ? text(body, "simTop") : "",
      },
      body.overwrite === true
    )
  },

  async checkpoint(body) {
    return createCheckpoint(await realFolder(text(body, "root")))
  },

  async delete(body) {
    const { target, relative } = await resolveInRoot(
      text(body, "root"),
      text(body, "path")
    )
    const folder = path.posix.dirname(relative)
    if (!isEditable(folder) && !isMemory(folder)) {
      throw new UserError("Only files in rtl, tb or memory can be deleted.")
    }
    // Already gone is fine, the app then just drops it from the list.
    if (await regularFile(target, relative)) await fs.unlink(target)
    return {}
  },

  // Every file that deleteFolder would delete, hidden ones included.
  async folderFiles(body) {
    const { target, relative, exists } = await deletableFolder(body)
    if (!exists) return { paths: [] }
    const found = await fs.readdir(target, {
      recursive: true,
      withFileTypes: true,
    })
    const paths = found
      .filter((entry) => !entry.isDirectory())
      .map((entry) =>
        path.posix.join(
          relative,
          toRelative(target, path.join(entry.parentPath, entry.name))
        )
      )
    return { paths: paths.sort() }
  },

  // Deletes a folder with everything in it. Symlinks inside are removed, what
  // they point to is not.
  async deleteFolder(body) {
    const { target, exists } = await deletableFolder(body)
    if (exists) await fs.rm(target, { recursive: true })
    return {}
  },
}

// Browsers keep every name that ends in .localhost on this computer.
const localHosts = ["localhost", "127.0.0.1", "[::1]", "ach.pvc.localhost"]
const localAddresses = ["127.0.0.1", "::1", "::ffff:127.0.0.1"]

// Only this app, opened on this computer, may use the API. The origin and JSON
// checks stop other websites open in the browser from reaching it.
function isAllowed(request: IncomingMessage) {
  const { host = "", origin } = request.headers
  return (
    localAddresses.includes(request.socket.remoteAddress ?? "") &&
    localHosts.includes(host.replace(/:\d+$/, "")) &&
    (!origin || origin === `http://${host}` || origin === `https://${host}`) &&
    request.method === "POST" &&
    request.headers["content-type"] === "application/json"
  )
}

async function readBody(request: IncomingMessage): Promise<Body> {
  let data = ""
  for await (const chunk of request.setEncoding("utf8")) data += chunk
  const body: unknown = JSON.parse(data)
  if (!body || typeof body !== "object") throw new UserError("Invalid request.")
  return body as Body
}

const handler: Connect.NextHandleFunction = async (request, response) => {
  function send(status: number, result: unknown) {
    response.statusCode = status
    response.setHeader("Content-Type", "application/json")
    response.end(JSON.stringify(result))
  }

  if (!isAllowed(request)) return send(403, { error: "Not allowed." })
  const name = (request.url ?? "").replace(/^\//, "")
  if (!Object.hasOwn(actions, name)) return send(404, { error: "Not found." })

  try {
    send(200, await actions[name](await readBody(request)))
  } catch (error) {
    if (error instanceof UserError) return send(400, { error: error.message })
    const code = (error as NodeJS.ErrnoException).code
    if (code === "EACCES" || code === "EPERM") {
      return send(400, { error: "Permission denied." })
    }
    console.error(error)
    send(500, { error: "Something went wrong. See the terminal for details." })
  }
}

export function filesApi(): Plugin {
  return {
    name: "files-api",
    configureServer(server) {
      server.middlewares.use("/api/files", handler)
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/files", handler)
    },
  }
}
