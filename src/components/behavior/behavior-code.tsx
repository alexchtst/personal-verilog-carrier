import * as React from "react"
import { EditorState } from "@codemirror/state"
import { EditorView } from "@codemirror/view"

import {
  codeValues,
  namesPerLine,
  setCodeValues,
  type CodeValue,
} from "@/lib/behavior/code-values"
import { codeViewExtensions } from "@/lib/project/codemirror"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import type { Scope } from "@/lib/flow/flow-design"
import {
  clockLabels,
  endOfCycle,
  indexAt,
  textAt,
  valueColor,
  type Radix,
  type Vcd,
  type Wave,
} from "@/lib/waves/vcd"

// The module that a part belongs to: itself, or the one around a generate block.
function moduleAround(scopes: Scope[], path: string) {
  for (let rest = path; rest; rest = rest.slice(0, rest.lastIndexOf("."))) {
    const scope = scopes.find((item) => item.path === rest)
    if (scope?.module) return scope
    if (!rest.includes(".")) break
  }
  return scopes[0]
}

// The code of a part, with behind every line the values of its signals.
export function BehaviorCode({
  root,
  vcd,
  scopes,
  scope: path = "",
  radix,
  cursor,
}: {
  root: string
  vcd: Vcd
  scopes: Scope[]
  scope?: string
  radix: Radix
  cursor: number
}) {
  const scope = moduleAround(scopes, path)
  const { file } = scope
  const [code, setCode] = React.useState<{ file: string; text: string }>()
  const [error, setError] = React.useState("")

  React.useEffect(() => {
    let isCurrent = true
    if (!file) return
    filesApi.read(root, file).then(
      ({ content }) => {
        if (!isCurrent) return
        setCode({ file, text: content.replace(/\r\n?/g, "\n") })
        setError("")
      },
      (reason) => isCurrent && setError(errorMessage(reason))
    )
    return () => {
      isCurrent = false
    }
  }, [root, file, vcd])

  if (error || code?.file !== file || !code) {
    return (
      <p className="flex flex-1 items-center justify-center p-4 text-sm text-muted-foreground">
        {error || "Loading…"}
      </p>
    )
  }

  // Signals of the chosen part go before those of the module around it. Names in
  // other parts of the module count when there is only one.
  // The same moments as in the tables.
  const cycle = Math.max(indexAt(vcd.waves[1].times, cursor), 0)
  const now = endOfCycle(vcd.waves[1], cycle, vcd.end)
  const before =
    cycle > 0 ? endOfCycle(vcd.waves[1], cycle - 1, vcd.end) : undefined
  const waves = new Map(vcd.waves.map((wave) => [wave.label, wave]))
  const inside = scopes.filter(
    (item) => !item.module && moduleAround(scopes, item.path) === scope
  )
  const chosen = scopes.find((item) => item.path === path) ?? scope
  function waveOf(name: string): Wave | undefined {
    const at = (item: Scope) =>
      waves.get(item.path ? `${item.path}.${name}` : name)
    const direct = at(chosen) ?? at(scope)
    if (direct) return direct
    const found = inside.flatMap((item) => at(item) ?? [])
    return found.length === 1 ? found[0] : undefined
  }
  // A clock has the same value in every cycle.
  const clocks = clockLabels(vcd)
  const lines = new Map<number, CodeValue[]>()
  const parsed = namesPerLine(code.text, scope.module ?? "")
  const values = new Map<string, CodeValue | undefined>()
  parsed?.names.forEach((names, index) => {
    const found = names.flatMap((name) => {
      if (!values.has(name)) {
        const wave = waveOf(name)
        const text = wave && textAt(wave, now, radix)
        values.set(
          name,
          wave && text !== undefined && !clocks.has(wave.label)
            ? {
                name,
                text,
                isChanged:
                  before !== undefined && textAt(wave, before, radix) !== text,
                color: valueColor(text),
              }
            : undefined
        )
      }
      return values.get(name) ?? []
    })
    if (found.length) lines.set(parsed.first + index, found)
  })

  return (
    <CodeView
      key={code.file}
      path={code.file}
      text={code.text}
      firstLine={parsed?.first ?? 1}
      values={lines}
    />
  )
}

function CodeView({
  path,
  text,
  firstLine,
  values,
}: {
  path: string
  text: string
  firstLine: number
  values: Map<number, CodeValue[]>
}) {
  const [view, setView] = React.useState<EditorView>()

  const attach = React.useCallback(
    (parent: HTMLDivElement) => {
      const state = EditorState.create({
        doc: text,
        extensions: [codeViewExtensions(path), codeValues],
      })
      const view = new EditorView({ state, parent })
      setView(view)
      return () => view.destroy()
    },
    [path, text]
  )

  React.useEffect(() => {
    view?.dispatch({ effects: setCodeValues.of(values) })
  }, [view, values])

  // Another module of the same file was chosen.
  React.useEffect(() => {
    if (!view) return
    const { from } = view.state.doc.line(firstLine)
    view.dispatch({ effects: EditorView.scrollIntoView(from, { y: "start" }) })
  }, [view, firstLine])

  return (
    <div
      ref={attach}
      className="min-h-0 min-w-0 flex-1 overflow-hidden font-mono"
    />
  )
}
