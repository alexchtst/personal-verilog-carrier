import Markdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"

import { highlightVerilog } from "@/lib/project/codemirror"

const components: Components = {
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="underline underline-offset-4"
    >
      {children}
    </a>
  ),
  code: ({ className, children }) => {
    const text = String(children)
    const isVerilog = /language-(system)?verilog/.test(className ?? "")
    if (!isVerilog) return <code className={className}>{children}</code>
    return (
      <code>
        {highlightVerilog(text).map(({ text, style }, index) => (
          <span key={index} className={style}>
            {text}
          </span>
        ))}
      </code>
    )
  },
}

// What was written in a field. HTML in it is shown as text.
export function DocMarkdown({ text }: { text: string }) {
  return (
    <div className="grid min-w-0 gap-3 text-sm leading-6 wrap-anywhere [&_:not(pre)>code]:rounded-sm [&_:not(pre)>code]:bg-muted [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:py-0.5 [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_code]:font-mono [&_code]:text-[0.8125rem] [&_h4]:font-medium [&_h5]:font-medium [&_h6]:font-medium [&_img]:max-w-full [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:bg-muted/40 [&_pre]:p-3 [&_pre]:leading-5 [&_pre]:wrap-normal [&_table]:block [&_table]:w-max [&_table]:max-w-full [&_table]:overflow-x-auto [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:font-medium [&_ul]:list-disc [&_ul]:pl-5">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </Markdown>
    </div>
  )
}
