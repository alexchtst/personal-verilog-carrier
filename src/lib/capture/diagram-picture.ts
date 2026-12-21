import {
  MONO,
  SANS,
  attributes,
  ink,
  pictureOf,
  textElement,
  widthOf,
} from "@/lib/capture/picture"
import {
  hasConnection,
  rangeOf,
  type Design,
  type FlowNode,
  type ModuleNode,
  type Port,
} from "@/lib/flow/flow-design"
import { toGrid } from "@/lib/flow/flow-layout"
import {
  pathThrough,
  pinPosition,
  pointsOf,
  routeWires,
} from "@/lib/flow/flow-wires"

// The canvas of a design, with the same places for the blocks. The sizes are those
// of flow-nodes.tsx, because the lines rely on them.

const MARGIN = 24
const HEADER = 53
const PIN = 24
const FONT = 12
const PIN_RADIUS = 5 // from the edge of a block to the start of a line

const pinText = ({ name, width }: Pick<Port, "name" | "width">) =>
  [name, rangeOf(width)].filter(Boolean).join(" ")
const mono = (text: string) => widthOf(text, MONO, FONT)

const sidesOf = ({ data }: ModuleNode) => ({
  left: data.ports.filter(({ direction }) => direction !== "output"),
  right: data.ports.filter(({ direction }) => direction === "output"),
})

// The size of a block on the canvas.
export function sizeOf(node: FlowNode) {
  if (node.type === "port") {
    return { width: Math.ceil(mono(pinText(node.data)) + 34), height: 32 }
  }
  const { left, right } = sidesOf(node)
  const widest = (ports: Port[]) =>
    Math.max(0, ...ports.map((port) => mono(pinText(port)) + 24))
  const width = Math.max(
    176,
    widthOf(node.data.name, SANS, 14, 700) + 26,
    widthOf(node.data.module, SANS, FONT) + 26,
    widest(left) + widest(right) + 26
  )
  const rows = Math.max(left.length, right.length)
  return { width: Math.ceil(width), height: HEADER + 18 + rows * PIN }
}

export function diagramPicture(
  { nodes: saved, edges }: Design,
  {
    isConnectedOnly,
    background,
  }: { isConnectedOnly: boolean; background?: string }
) {
  const nodes = saved.map((node): FlowNode => {
    if (node.type === "port") return { ...node, measured: sizeOf(node) }
    const ports = isConnectedOnly
      ? node.data.ports.filter(({ name }) =>
          hasConnection(edges, node.id, name)
        )
      : node.data.ports
    const shown: ModuleNode = { ...node, data: { ...node.data, ports } }
    return { ...shown, measured: sizeOf(shown) }
  })
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const routes = routeWires(nodes, edges)

  const lines = edges.flatMap((edge) => {
    const source = byId.get(edge.source)
    const from = pinPosition(source, edge.sourceHandle, "right")
    const to = pinPosition(byId.get(edge.target), edge.targetHandle, "left")
    const route = routes.get(edge.id)
    if (!source || !from || !to || !route) return []
    const width =
      source.type === "port"
        ? source.data.width
        : source.data.ports.find(({ name }) => name === edge.sourceHandle)
            ?.width
    return [
      {
        points: pointsOf(
          { x: from.x - PIN_RADIUS, y: from.y },
          { x: to.x + PIN_RADIUS, y: to.y },
          route
        ),
        isBus: (width ?? 1) > 1,
      },
    ]
  })

  // Lines can go around the blocks.
  const places = [
    ...nodes.flatMap(({ position: { x, y }, measured }) => [
      { x, y },
      { x: x + measured!.width!, y: y + measured!.height! },
    ]),
    ...lines.flatMap(({ points }) => points),
  ]
  const xs = places.map(({ x }) => x)
  const ys = places.map(({ y }) => y)
  const [left, top] = [Math.min(...xs) - MARGIN, Math.min(...ys) - MARGIN]

  const content = [
    `<g${attributes({ transform: `translate(${-left} ${-top})` })}>`,
    // A bus is thicker than a single bit.
    ...lines.map(
      ({ points, isBus }) =>
        `<path${attributes({
          d: pathThrough(points),
          stroke: ink.line,
          "stroke-width": isBus ? 2 : 1,
          fill: "none",
        })}/>`
    ),
    ...nodes.flatMap((node) =>
      node.type === "port" ? portElements(node) : blockElements(node)
    ),
    "</g>",
  ]
  return pictureOf(
    content,
    Math.max(...xs) + MARGIN - left,
    Math.max(...ys) + MARGIN - top,
    background
  )
}

const pinElement = (cx: number, cy: number) =>
  `<circle${attributes({ cx, cy, r: 3, fill: ink.line })}/>`

function blockElements(node: ModuleNode) {
  const { x, y } = node.position
  const { width = 0, height = 0 } = node.measured!
  const { left, right } = sidesOf(node)
  const pins = (ports: Port[], isRight: boolean) =>
    ports.flatMap((port, index) => {
      const middle = y + HEADER + 9 + PIN * (index + 0.5) - 0.5
      const edge = isRight ? x + width : x
      return [
        pinElement(edge, middle),
        textElement(pinText(port), edge + (isRight ? -13 : 13), middle, {
          "font-family": MONO,
          "font-size": FONT,
          "text-anchor": isRight ? "end" : "start",
          fill: ink.text,
        }),
      ]
    })
  return [
    `<rect${attributes({ x, y, width, height, rx: 6, fill: "#ffffff", stroke: ink.line })}/>`,
    `<path${attributes({ d: `M${x} ${y + HEADER}h${width}`, stroke: ink.border })}/>`,
    textElement(node.data.name, x + 13, y + 19, {
      "font-family": SANS,
      "font-size": 14,
      "font-weight": 700,
      fill: ink.text,
    }),
    textElement(node.data.module, x + 13, y + 37, {
      "font-family": SANS,
      "font-size": FONT,
      fill: ink.muted,
    }),
    ...pins(left, false),
    ...pins(right, true),
  ]
}

function portElements({
  position: { x, y },
  measured,
  data,
}: Extract<FlowNode, { type: "port" }>) {
  const { width = 0, height = 0 } = measured!
  const isOutput = data.direction === "output"
  return [
    `<rect${attributes({ x, y, width, height, rx: height / 2, fill: ink.fill, stroke: ink.line })}/>`,
    pinElement(isOutput ? x : x + width, y + height / 2),
    textElement(pinText(data), x + width / 2, y + height / 2, {
      "font-family": MONO,
      "font-size": FONT,
      "text-anchor": "middle",
      fill: ink.text,
    }),
  ]
}

// A design from its file, as far as the picture needs it.
export function readDesign(content: string): Design {
  const design = JSON.parse(content) as Design
  if (!Array.isArray(design.nodes) || !Array.isArray(design.edges)) {
    throw new Error("This isn't a design.")
  }
  return {
    ...design,
    nodes: design.nodes.map((node) => ({
      ...node,
      position: toGrid(node.position),
    })),
  }
}
