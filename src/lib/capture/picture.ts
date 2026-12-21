// Pictures for documents, drawn as SVG. They don't depend on the theme: dark lines
// that are readable on white paper.

export type Picture = { svg: string; width: number; height: number }

export const ink = {
  line: "#171717",
  text: "#171717",
  muted: "#666666",
  border: "#a3a3a3",
  grid: "#e5e5e5",
  fill: "#f5f5f5",
  unknown: "#dc2626",
  open: "#d97706",
}

// Fonts that are on every computer, because a picture can't bring its own.
export const MONO =
  "ui-monospace, Menlo, Consolas, 'DejaVu Sans Mono', monospace"
export const SANS = "Arial, Helvetica, 'Liberation Sans', sans-serif"

const context = document.createElement("canvas").getContext("2d")!
export function widthOf(
  text: string,
  font: string,
  size: number,
  weight = 400
) {
  context.font = `${weight} ${size}px ${font}`
  return context.measureText(text).width
}

export const escape = (text: string) =>
  text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`)

// Attributes of an element. Numbers get at most 2 decimals.
export const attributes = (values: Record<string, string | number>) =>
  Object.entries(values)
    .map(([name, value]) => {
      const text = typeof value === "number" ? +value.toFixed(2) : value
      return ` ${name}="${escape(String(text))}"`
    })
    .join("")

export const textElement = (
  text: string,
  x: number,
  y: number, // of the middle
  values: Record<string, string | number>
) =>
  // Not dominant-baseline: many programs that open an SVG ignore it.
  `<text${attributes({ x, y: y + Number(values["font-size"]) * 0.35, ...values })}>${escape(text)}</text>`

export function pictureOf(
  content: string[],
  width: number,
  height: number,
  background?: string
): Picture {
  const size = { width: Math.ceil(width), height: Math.ceil(height) }
  const start = `<svg xmlns="http://www.w3.org/2000/svg"${attributes({
    ...size,
    viewBox: `0 0 ${size.width} ${size.height}`,
  })}>`
  const back = background
    ? `<rect width="100%" height="100%"${attributes({ fill: background })}/>`
    : ""
  return { svg: [start + back, ...content, "</svg>"].join("\n"), ...size }
}

export const urlOf = ({ svg }: Picture) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

// What browsers can still draw.
const MAX_SIDE = 16_000
const MAX_AREA = 200_000_000

// The pixels of a PNG, smaller than asked when it would get too large.
export function pixelsOf({ width, height }: Picture, scale: number) {
  const fits = Math.min(
    scale,
    MAX_SIDE / Math.max(width, height),
    Math.sqrt(MAX_AREA / (width * height))
  )
  return { width: Math.floor(width * fits), height: Math.floor(height * fits) }
}

export async function pngOf(picture: Picture, scale: number) {
  const image = new Image()
  image.src = urlOf(picture)
  await image.decode()
  const canvas = document.createElement("canvas")
  Object.assign(canvas, pixelsOf(picture, scale))
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) =>
      blob ? resolve(blob) : reject(new Error("Couldn't make the PNG."))
    )
  )
}
