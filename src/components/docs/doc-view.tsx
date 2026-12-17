import * as React from "react"

import { DocDiagram } from "@/components/docs/doc-diagram"
import { DocMarkdown } from "@/components/docs/doc-markdown"
import type { Doc, DocPort } from "@/lib/docs/doc"

// The documentation of a module, to read.
export function DocView({ doc }: { doc: Doc }) {
  const { ports, portsText, diagram, diagramText } = doc
  return (
    <div className="grid gap-4">
      {doc.intro && <DocMarkdown text={doc.intro} />}
      <Part title="Problem">
        <Text text={doc.problem} />
        <Text title="Limits" text={doc.limits} />
      </Part>
      <Part title="Works">
        <Text title="Idea" text={doc.idea} />
        {(ports.length > 0 || portsText) && (
          <Section title="Ports">
            {ports.length > 0 && <PortTable ports={ports} />}
            {portsText && <DocMarkdown text={portsText} />}
          </Section>
        )}
        {(diagram.blocks.length > 0 || diagramText) && (
          <Section title="Diagram">
            {diagramText ? (
              <DocMarkdown text={diagramText} />
            ) : (
              <DocDiagram diagram={diagram} />
            )}
          </Section>
        )}
        <Text title="Code" text={doc.code} />
      </Part>
      <Part title="Test">
        <Text title="What is tested" text={doc.what} />
        <Text title="How" text={doc.how} />
        <Text title="Result" text={doc.result} />
      </Part>
    </div>
  )
}

export function Part({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section
      aria-label={title}
      className="grid min-w-0 gap-5 rounded-xl border p-6"
    >
      <h2 className="text-base font-medium">{title}</h2>
      {children}
      {/* Only when there is nothing after the title. */}
      <p className="hidden text-sm text-muted-foreground nth-2:block">
        Not written yet.
      </p>
    </section>
  )
}

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <div className="grid min-w-0 gap-2">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      {children}
    </div>
  )
}

function Text({ title, text }: { title?: string; text: string }) {
  if (!text.trim()) return null
  if (!title) return <DocMarkdown text={text} />
  return (
    <Section title={title}>
      <DocMarkdown text={text} />
    </Section>
  )
}

function PortTable({ ports }: { ports: DocPort[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="bg-muted text-left text-xs">
          <tr>
            {["Port", "Direction", "Width", "Description"].map((name) => (
              <th key={name} className="px-3 py-1.5 font-medium">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {ports.map(({ name, direction, width, description }, index) => (
            <tr key={index} className="align-top">
              <td className="px-3 py-1.5 font-mono">{name}</td>
              <td className="px-3 py-1.5">{direction}</td>
              <td className="px-3 py-1.5 font-mono">{width}</td>
              <td className="w-full min-w-40 px-3 py-1.5">{description}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
