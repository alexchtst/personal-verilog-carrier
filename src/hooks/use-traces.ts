import * as React from "react"

import type { Scope } from "@/lib/flow/flow-design"
import { filesApi } from "@/lib/project/files-api"
import { traceModule } from "@/lib/waves/code-trace"
import type { Traces } from "@/lib/waves/signal-sources"

const none: Traces = new Map()

// The code of every module in a simulation, read once per run.
export function useTraces(root: string, scopes: Scope[]) {
  const [traces, setTraces] = React.useState(none)
  React.useEffect(() => {
    let isCurrent = true
    const files = new Map(
      scopes.flatMap(({ module, file }) =>
        module && file && /^(rtl|tb|memory)\//.test(file)
          ? [[module, file] as const]
          : []
      )
    )
    const contents = new Map<string, Promise<string>>()
    for (const file of files.values()) {
      if (contents.has(file)) continue
      const content = filesApi.read(root, file).then(
        (found) => found.content,
        () => ""
      )
      contents.set(file, content)
    }
    Promise.all(
      [...files].map(async ([module, file]) => {
        const trace = traceModule(await contents.get(file)!, module)
        return trace ? [[module, trace] as const] : []
      })
    ).then((found) => isCurrent && setTraces(new Map(found.flat())))
    return () => {
      isCurrent = false
    }
  }, [root, scopes])
  return traces
}
