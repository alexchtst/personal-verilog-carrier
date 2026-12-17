import type { XYPosition } from "@xyflow/react"

import type { ModuleInfo } from "../flow/flow-design.ts"

// Shared by the app and server/docs.ts. The documentation of a module is a Markdown
// file that explains the problem it solves, how it works and how it's tested. It can
// be read and changed without this app, so everything that isn't recognized stays as
// text in the field that it was found in.

export const directions = ["input", "output", "inout"] as const
export type DocPort = {
  name: string
  direction: (typeof directions)[number]
  width: string // "8" or "WIDTH"
  description: string
}

export type DiagramBlock = { id: string; name: string; position: XYPosition }
export type DiagramLine = {
  id: string
  source: string
  target: string
  label?: string
}
export type Diagram = { blocks: DiagramBlock[]; lines: DiagramLine[] }

export type Doc = {
  title: string
  intro: string // above the first part
  problem: string
  limits: string
  idea: string
  ports: DocPort[]
  portsText: string // what is written with the table
  diagram: Diagram
  diagramText: string // anything but a diagram that was drawn here
  code: string
  what: string
  how: string
  result: string
}
type TextField = Exclude<keyof Doc, "ports" | "diagram">
type Field = TextField | "ports" | "diagram"

// The first field of a part can do without its heading.
const layout: { part: string; fields: [Field, string][] }[] = [
  {
    part: "Problem",
    fields: [
      ["problem", ""],
      ["limits", "Limits"],
    ],
  },
  {
    part: "Works",
    fields: [
      ["idea", "Idea"],
      ["ports", "Ports"],
      ["diagram", "Diagram"],
      ["code", "Code"],
    ],
  },
  {
    part: "Test",
    fields: [
      ["what", "What is tested"],
      ["how", "How"],
      ["result", "Result"],
    ],
  },
]

export const newDoc = (title: string, ports: DocPort[] = []): Doc => ({
  title,
  intro: "",
  problem: "",
  limits: "",
  idea: "",
  ports,
  portsText: "",
  diagram: { blocks: [], lines: [] },
  diagramText: "",
  code: "",
  what: "",
  how: "",
  result: "",
})

// The ports as they are in the code. What was written about them is kept.
export function portsOf(module: ModuleInfo, old: DocPort[] = []): DocPort[] {
  return module.ports.map(({ name, direction, width }) => ({
    name,
    direction,
    width: String(width),
    description: old.find((port) => port.name === name)?.description ?? "",
  }))
}

// What a reader needs at least, to show which modules aren't complete.
export function missingParts(doc: Doc) {
  const needed = { Problem: doc.problem, Works: doc.idea, Test: doc.result }
  return Object.entries(needed)
    .filter(([, text]) => !text.trim())
    .map(([part]) => part)
}

export const docNameError = (name: string) =>
  /^[a-z0-9_][a-z0-9_-]*$/i.test(name)
    ? undefined
    : "Use only letters, numbers, - and _ (no spaces)."

// Every line, with whether it's in a block of code: a # there isn't a heading.
function linesOf(text: string) {
  let fence = ""
  const lines = text.split("\n").map((line) => {
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    const isInside = !!fence
    if (mark && !fence) {
      fence = mark[1]
    } else if (
      mark &&
      mark[1][0] === fence[0] &&
      mark[1].length >= fence.length &&
      !mark[2].trim()
    ) {
      fence = ""
    }
    return { line, isCode: isInside || !!mark }
  })
  return { lines, openFence: fence }
}

const columns = ["Port", "Direction", "Width", "Description"]
const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll("\\|", "|"))

// Undefined when it isn't a table like the one that is written here.
function parsePorts(text: string) {
  const lines = text.split("\n")
  const start = lines.findIndex((line) => line.trim().startsWith("|"))
  if (start === -1) return { ports: [], portsText: text }
  let end = start
  while (lines[end]?.trim().startsWith("|")) end++
  const [head, , ...rows] = lines.slice(start, end).map(cellsOf)
  const ports = rows.flatMap(([name = "", direction, width, description]) => {
    const found = directions.find((item) => item === direction)
    if (!found) return []
    return [
      {
        name: name.replace(/^`(.*)`$/, "$1"),
        direction: found,
        width: width ?? "",
        description: description ?? "",
      },
    ]
  })
  const isSame =
    head.join() === columns.join() &&
    ports.length === rows.length &&
    rows.every((row) => row.length === columns.length)
  if (!isSame) return { ports: [], portsText: text }
  const around = [lines.slice(0, start), lines.slice(end)]
  return {
    ports,
    portsText: around
      .map((part) => part.join("\n").trim())
      .filter(Boolean)
      .join("\n\n"),
  }
}

// GitHub and other Markdown viewers draw these. Where the blocks are is kept in
// comments, which Mermaid ignores.
function parseDiagram(text: string): Diagram | undefined {
  const lines = text.trim().split("\n")
  if (lines[0] !== "```mermaid" || lines[1]?.trim() !== "flowchart LR") return
  if (lines.at(-1) !== "```") return
  const names = new Map<string, string>()
  const places = new Map<string, XYPosition>()
  const found: DiagramLine[] = []
  const unescape = (value: string) => value.replaceAll("#quot;", '"')
  for (const line of lines.slice(2, -1)) {
    const block = /^\s*(\w+)\["([^"]*)"\]\s*$/.exec(line)
    const arrow = /^\s*(\w+) -->(?:\|"([^"]*)"\|)? ?(\w+)\s*$/.exec(line)
    const place = /^\s*%% (\w+) (-?[\d.]+) (-?[\d.]+)\s*$/.exec(line)
    if (block) names.set(block[1], unescape(block[2]))
    else if (place) places.set(place[1], { x: +place[2], y: +place[3] })
    else if (arrow) {
      const [, source, label, target] = arrow
      found.push({
        id: `${source}-${target}`,
        source,
        target,
        label: label ? unescape(label) : undefined,
      })
    } else if (line.trim()) return
  }
  const isComplete =
    found.every(
      ({ source, target }) => names.has(source) && names.has(target)
    ) &&
    new Set(found.map(({ id }) => id)).size === found.length &&
    [...places.keys()].every((id) => names.has(id))
  if (!isComplete) return
  return {
    blocks: [...names].map(([id, name], index) => ({
      id,
      name,
      position: places.get(id) ?? { x: index * 240, y: 0 },
    })),
    lines: found,
  }
}

function formatDiagram({ blocks, lines }: Diagram) {
  if (!blocks.length) return ""
  const escape = (value: string) =>
    value.replaceAll('"', "#quot;").replace(/\s+/g, " ")
  return [
    "```mermaid",
    "flowchart LR",
    ...blocks.map(({ id, name }) => `  ${id}["${escape(name)}"]`),
    ...lines.map(
      ({ source, target, label }) =>
        `  ${source} -->${label ? `|"${escape(label)}"|` : ""} ${target}`
    ),
    ...blocks.map(
      ({ id, position: { x, y } }) =>
        `  %% ${id} ${Math.round(x)} ${Math.round(y)}`
    ),
    "```",
  ].join("\n")
}

function formatPorts(ports: DocPort[]) {
  if (!ports.length) return ""
  const cell = (value: string) =>
    value.trim().replace(/\s+/g, " ").replaceAll("|", "\\|")
  const row = (cells: string[]) => `| ${cells.join(" | ")} |`
  return [
    row(columns),
    row(columns.map(() => "---")),
    ...ports.map(({ name, direction, width, description }) =>
      row([`\`${cell(name)}\``, direction, cell(width), cell(description)])
    ),
  ].join("\n")
}

// Undefined for a Markdown file that isn't the documentation of a module.
export function parseDoc(content: string): Doc | undefined {
  const texts: Partial<Record<Field, string[]>> = {}
  let title = ""
  let current: Field = "intro"
  let part: (typeof layout)[number] | undefined
  const parts = new Set<string>()
  const seen = new Set<Field>()
  const { lines } = linesOf(
    content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")
  )
  for (const { line, isCode } of lines) {
    const heading = isCode ? null : /^(#{1,3}) +(.+?)(?: +#+)? *$/.exec(line)
    if (heading?.[1] === "#" && !title && !part) {
      title = heading[2]
      continue
    }
    if (heading?.[1] === "##" && !parts.has(heading[2])) {
      const next = layout.find(({ part }) => part === heading[2])
      if (next) {
        part = next
        parts.add(next.part)
        current = next.fields[0][0]
        continue
      }
    }
    if (heading?.[1] === "###") {
      const field = part?.fields.find(([, name]) => name === heading[2])?.[0]
      if (field && !seen.has(field)) {
        seen.add(field)
        current = field
        continue
      }
    }
    ;(texts[current] ??= []).push(line)
  }
  if (parts.size < layout.length) return

  const textOf = (field: Field) => (texts[field] ?? []).join("\n").trim()
  const diagramText = textOf("diagram")
  const diagram = parseDiagram(diagramText)
  return {
    ...newDoc(title),
    ...parsePorts(textOf("ports")),
    ...(diagram ? { diagram } : { diagramText }),
    intro: textOf("intro"),
    problem: textOf("problem"),
    limits: textOf("limits"),
    idea: textOf("idea"),
    code: textOf("code"),
    what: textOf("what"),
    how: textOf("how"),
    result: textOf("result"),
  }
}

// A heading in a text must not end the field, and neither must code that isn't
// closed yet take the rest of the file with it.
function safeText(text: string) {
  const { lines, openFence } = linesOf(text.replace(/\r\n?/g, "\n").trim())
  const safe = lines.map(({ line, isCode }) =>
    isCode ? line : line.replace(/^#{1,3}(?= )/, "####")
  )
  return [...safe, ...(openFence ? [openFence] : [])].join("\n")
}

export function formatDoc(doc: Doc) {
  const textOf = (field: Field) => {
    if (field === "ports") {
      return [formatPorts(doc.ports), safeText(doc.portsText)]
        .filter(Boolean)
        .join("\n\n")
    }
    if (field === "diagram") {
      return safeText(doc.diagramText) || formatDiagram(doc.diagram)
    }
    return safeText(doc[field])
  }
  const blocks = [`# ${doc.title}`, safeText(doc.intro)]
  for (const { part, fields } of layout) {
    blocks.push(`## ${part}`)
    for (const [field, name] of fields) {
      const text = textOf(field)
      if (text) blocks.push(name && `### ${name}`, text)
    }
  }
  return blocks.filter(Boolean).join("\n\n") + "\n"
}
