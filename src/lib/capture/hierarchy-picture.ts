import {
  MONO,
  SANS,
  attributes,
  ink,
  pictureOf,
  textElement,
  widthOf,
} from "@/lib/capture/picture"
import type { Scope } from "@/lib/flow/flow-design"
import { pathThrough } from "@/lib/flow/flow-wires"

const insideText = (count: number) =>
  count === 0
    ? "No modules inside"
    : `${count} ${count === 1 ? "module" : "modules"} inside`

// The modules inside a module, from left to right.

const MARGIN = 20
const HEIGHT = 38
const GAP = { x: 44, y: 10 }
const NAME = 13
const DETAIL = 11

export type Part = {
  module: string
  instances: string[]
  parts: Part[]
}

// From the compiled design, where generate loops are already written out.
export function partsOf(scopes: Scope[], isGrouped: boolean) {
  const root: Part = {
    module: scopes[0]?.module ?? "",
    instances: [],
    parts: [],
  }
  // The modules around the current scope. Other scopes, such as generate blocks,
  // belong to the module that they are in.
  const around: { depth: number; part: Part }[] = [{ depth: 0, part: root }]
  for (const { depth, module, path } of scopes.slice(1)) {
    while (around.at(-1)!.depth >= depth) around.pop()
    if (!module) continue
    const part: Part = { module, instances: [path], parts: [] }
    around.at(-1)!.part.parts.push(part)
    around.push({ depth, part })
  }
  return isGrouped ? group(root) : root
}

const shapeOf = ({ module, instances, parts }: Part): string =>
  `${module}*${instances.length}(${parts.map(shapeOf).join()})`

// The same modules next to each other, with the same inside, as one.
function group(part: Part): Part {
  const found = new Map<string, Part>()
  for (const item of part.parts.map(group)) {
    const shape = shapeOf(item)
    const same = found.get(shape)
    if (same) same.instances.push(...item.instances)
    else found.set(shape, { ...item, instances: [...item.instances] })
  }
  return { ...part, parts: [...found.values()] }
}

export const depthOf = ({ parts }: Part): number =>
  parts.length ? 1 + Math.max(...parts.map(depthOf)) : 0
const countOf = ({ parts }: Part): number =>
  parts.reduce(
    (sum, part) => sum + part.instances.length * (1 + countOf(part)),
    0
  )

type Placed = {
  name: string
  detail: string
  level: number
  middle: number // its y
  children: Placed[]
}

export function hierarchyPicture(
  root: Part,
  { levels, background }: { levels: number; background?: string }
) {
  const placed: Placed[] = []
  let next = MARGIN
  function place(part: Part, level: number): Placed {
    const isCut = level === levels && part.parts.length > 0
    const children = isCut
      ? []
      : part.parts.map((item) => place(item, level + 1))
    let middle = next + HEIGHT / 2
    if (children.length) {
      middle = (children[0].middle + children.at(-1)!.middle) / 2
    } else next += HEIGHT + GAP.y
    const { instances } = part
    const [name] = instances.map((path) => path.split(".").at(-1))
    const item: Placed = {
      name: part.module,
      detail: [
        level === 0
          ? insideText(countOf(part))
          : instances.length > 1
            ? `× ${instances.length}`
            : name,
        isCut && level > 0 && `+ ${countOf(part)} inside`,
      ]
        .filter(Boolean)
        .join("  "),
      level,
      middle,
      children,
    }
    placed.push(item)
    return item
  }
  place(root, 0)

  const widths: number[] = []
  for (const { level, name, detail } of placed) {
    widths[level] = Math.max(
      widths[level] ?? 0,
      Math.ceil(
        Math.max(
          widthOf(name, SANS, NAME, 700),
          widthOf(detail, MONO, DETAIL)
        ) + 24
      )
    )
  }
  const lefts = widths.map((_, level) =>
    widths.slice(0, level).reduce((sum, width) => sum + width + GAP.x, MARGIN)
  )

  const content = placed.flatMap(
    ({ level, middle, children, name, detail }) => {
      const x = lefts[level]
      const right = x + widths[level]
      return [
        ...children.map((child) => {
          const turn = right + GAP.x / 2
          const points = [
            { x: right, y: middle },
            { x: turn, y: middle },
            { x: turn, y: child.middle },
            { x: lefts[level + 1], y: child.middle },
          ]
          return `<path${attributes({ d: pathThrough(points), stroke: ink.border, fill: "none" })}/>`
        }),
        `<rect${attributes({
          x,
          y: middle - HEIGHT / 2,
          width: widths[level],
          height: HEIGHT,
          rx: 6,
          fill: level ? "#ffffff" : ink.fill,
          stroke: ink.line,
        })}/>`,
        textElement(name, x + 12, middle - 7, {
          "font-family": SANS,
          "font-size": NAME,
          "font-weight": 700,
          fill: ink.text,
        }),
        textElement(detail, x + 12, middle + 9, {
          "font-family": MONO,
          "font-size": DETAIL,
          fill: ink.muted,
        }),
      ]
    }
  )
  return pictureOf(
    content,
    lefts.at(-1)! + widths.at(-1)! + MARGIN,
    next - GAP.y + MARGIN,
    background
  )
}
