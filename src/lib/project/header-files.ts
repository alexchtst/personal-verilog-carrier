import { filesIn, headersOf } from "@/lib/project/entries"
import { isIn } from "@/lib/project/files"
import { filesApi } from "@/lib/project/files-api"
import { isHeader, readHeader, type Headers } from "@/lib/project/headers"

// The headers of a project as they are on disk. They can be changed by another
// program too, so they are only kept for a moment.

const KEEP = 3000
const kept = new Map<string, { at: number; headers: Promise<Headers> }>()

async function readAll(root: string): Promise<Headers> {
  const paths = filesIn(root)
    .filter(({ path, folder }) => !folder && isHeader(path))
    .map(({ path }) => path)
  const found = await Promise.all(
    paths.map(async (path) => {
      try {
        return readHeader(path, (await filesApi.read(root, path)).content)
      } catch {
        // No longer on disk.
      }
    })
  )
  const headers: Headers = new Map()
  for (const header of found) {
    // With the same name twice, the compiler takes one of them. rtl wins here.
    if (!header) continue
    if (!headers.has(header.name) || isIn(header.path, "rtl")) {
      headers.set(header.name, header)
    }
  }
  return headers
}

export function readHeaders(root: string, again = false) {
  const last = kept.get(root)
  if (last && !again && Date.now() - last.at < KEEP) return last.headers
  const headers = readAll(root)
  kept.set(root, { at: Date.now(), headers })
  return headers
}

// The names of the headers that are for every module.
export function markedHeaders(root: string, headers: Headers) {
  const marked = headersOf(root)
  return [...headers.values()]
    .filter(({ path }) => marked.includes(path))
    .map(({ name }) => name)
}
