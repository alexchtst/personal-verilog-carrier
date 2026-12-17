import { createHash } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"
import type { Plugin } from "vite"

const SOURCE = path.join(import.meta.dirname, "../src/service-worker.js")

// Adds the service worker to a build, with the list of files that it keeps.
export function serviceWorker(): Plugin {
  let publicDir = ""
  return {
    name: "service-worker",
    apply: "build",
    configResolved(config) {
      publicDir = config.publicDir
    },
    generateBundle: {
      order: "post",
      async handler(_, bundle) {
        const built = Object.keys(bundle).filter(
          (name) => name !== "index.html"
        )
        const files = [
          "/",
          ...[...built, ...(await fs.readdir(publicDir))]
            .sort()
            .map((name) => `/${name}`),
        ]
        const source = await fs.readFile(SOURCE, "utf8")
        // The names of built files change with their contents.
        const version = createHash("sha256")
          .update(source + files.join())
          .digest("hex")
          .slice(0, 8)
        this.emitFile({
          type: "asset",
          fileName: "service-worker.js",
          source: source
            .replace("__FILES__", JSON.stringify(files))
            .replace("__VERSION__", version),
        })
      },
    },
  }
}
