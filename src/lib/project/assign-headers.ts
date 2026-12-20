import { isIn } from "@/lib/project/files"
import { filesApi } from "@/lib/project/files-api"
import { markedHeaders, readHeaders } from "@/lib/project/header-files"
import { includeHeaders } from "@/lib/project/headers"
import { refreshFile } from "@/lib/project/open-files"
import { moduleName } from "@/lib/project/verilog"

// A module file, so not a header.
export const isModuleFile = (path: string) => moduleName(path) !== undefined

// Puts the marked headers in a file that was just created in rtl.
export async function addMarkedHeaders(root: string, path: string) {
  if (!isIn(path, "rtl") || !isModuleFile(path)) return
  const headers = await readHeaders(root)
  const marked = markedHeaders(root, headers)
  if (!marked.length) return
  const { content, version } = await filesApi.read(root, path)
  const { text, added } = includeHeaders(content, marked, headers)
  if (added.length) await filesApi.save(root, path, text, version)
}

// Only when the file is still what `version` says. Returns whether it was saved.
export async function replaceText(
  root: string,
  path: string,
  text: string,
  version: string
) {
  const { conflict } = await filesApi.save(root, path, text, version)
  if (!conflict) await refreshFile(root, path)
  return !conflict
}
