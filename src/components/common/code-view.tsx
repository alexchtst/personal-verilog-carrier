import * as React from "react"
import { EditorState } from "@codemirror/state"
import { EditorView } from "@codemirror/view"

import {
  codeEditExtensions,
  codeViewExtensions,
} from "@/lib/project/codemirror"

// Shows Verilog that the app made.
export const GeneratedCode = (props: { path: string; text: string }) => (
  <Code key={props.text} {...props} />
)

// Only starts with the text, after that the editor has its own.
export function Code({
  path,
  text,
  onChange,
}: {
  path: string
  text: string
  onChange?: (text: string) => void // without it, it can only be read
}) {
  const start = React.useRef({ path, text, onChange })
  React.useEffect(() => {
    start.current.onChange = onChange
  })
  const attach = React.useCallback((parent: HTMLDivElement) => {
    const { path, text, onChange } = start.current
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: text,
        extensions: onChange
          ? [
              codeEditExtensions(path),
              EditorView.updateListener.of((update) => {
                if (!update.docChanged) return
                start.current.onChange?.(update.state.doc.toString())
              }),
            ]
          : codeViewExtensions(path),
      }),
    })
    return () => view.destroy()
  }, [])
  return (
    <div ref={attach} className="min-h-0 flex-1 overflow-hidden font-mono" />
  )
}
