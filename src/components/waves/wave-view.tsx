import * as React from "react"
import { MaximizeIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react"
import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { useTheme } from "@/lib/theme"
import {
  formatValue,
  indexAt,
  splitLabel,
  textAt,
  valueColor,
  type Radix,
  type Vcd,
  type Wave,
} from "@/lib/waves/vcd"

const ROW = 28
const RULER = 32
const TEXT_FONT = "11px ui-monospace, monospace"

export type View = { from: number; to: number }

// The waves of a simulation. The first two are clk and cycle of the primary
// clock.
export function WaveView({
  vcd,
  radix,
  cursor,
  setCursor,
  view,
  setView,
  toolbar,
}: {
  vcd: Vcd
  radix: Radix
  cursor: number
  setCursor: (time: number) => void
  view: View
  setView: React.Dispatch<React.SetStateAction<View>>
  toolbar: (buttons: React.ReactNode) => React.ReactNode
}) {
  const { waves, end } = vcd
  const cycles = waves[1]
  const ruler = React.useRef<HTMLCanvasElement>(null)
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const area = React.useRef<HTMLDivElement>(null)
  const theme = useTheme()
  const [width, setWidth] = React.useState(0)
  const height = waves.length * ROW

  const limit = React.useCallback(
    ({ from, to }: View): View => {
      const span = Math.min(Math.max(to - from, 10), Math.max(end, 10))
      const start = Math.min(Math.max(from, 0), Math.max(end, 10) - span)
      return { from: start, to: start + span }
    },
    [end]
  )
  // Keeps the time at `at` (0 to 1 of the width) in place.
  const zoom = React.useCallback(
    (factor: number, at = 0.5) =>
      setView(({ from, to }) => {
        const middle = from + (to - from) * at
        return limit({
          from: middle - (middle - from) * factor,
          to: middle + (to - middle) * factor,
        })
      }),
    [limit, setView]
  )

  React.useEffect(() => {
    const element = area.current!
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry.contentRect.width))
    )
    observer.observe(element)
    // React's own wheel listener can't stop the page from zooming.
    function handleWheel(event: WheelEvent) {
      const box = element.getBoundingClientRect()
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const at = (event.clientX - box.left) / box.width
        zoom(Math.exp(event.deltaY * 0.002), at)
        return
      }
      const isSideways = Math.abs(event.deltaX) > Math.abs(event.deltaY)
      if (!isSideways && !event.shiftKey) return
      event.preventDefault()
      const delta = isSideways ? event.deltaX : event.deltaY
      setView(({ from, to }) => {
        const step = (delta / box.width) * (to - from)
        return limit({ from: from + step, to: to + step })
      })
    }
    element.addEventListener("wheel", handleWheel, { passive: false })
    return () => {
      observer.disconnect()
      element.removeEventListener("wheel", handleWheel)
    }
  }, [limit, zoom, setView])

  React.useEffect(() => {
    if (!width) return
    drawRuler(
      prepare(ruler.current!, width, RULER),
      width,
      cycles,
      view,
      cursor
    )
    drawWaves(
      prepare(canvas.current!, width, height),
      width,
      waves,
      view,
      cursor,
      radix
    )
    // The theme changes the colors.
  }, [waves, cycles, view, cursor, radix, width, height, theme])

  // Click sets the cursor, dragging moves the view.
  function handlePointerDown(event: React.PointerEvent<HTMLElement>) {
    if (event.button !== 0) return
    const element = event.currentTarget
    const startX = event.clientX
    const start = view
    const timeAt = (clientX: number) => {
      const box = element.getBoundingClientRect()
      const part = (clientX - box.left) / box.width
      return start.from + part * (start.to - start.from)
    }
    let isDragging = false
    element.setPointerCapture(event.pointerId)
    element.onpointermove = (move) => {
      const distance = move.clientX - startX
      if (Math.abs(distance) > 3) isDragging = true
      if (!isDragging) return
      const step = (distance / width) * (start.to - start.from)
      setView(limit({ from: start.from - step, to: start.to - step }))
    }
    element.onpointerup = (up) => {
      element.onpointermove = element.onpointerup = null
      if (isDragging) return
      setCursor(Math.min(Math.max(timeAt(up.clientX), 0), Math.max(end - 1, 0)))
    }
  }

  // To the start of another cycle, and scrolls along when it isn't visible.
  function stepCycle(direction: 1 | -1) {
    const index = indexAt(cycles.times, cursor) + direction
    const next =
      cycles.times[Math.min(Math.max(index, 0), cycles.times.length - 1)]
    setCursor(next)
    if (next < view.from || next > view.to) {
      const span = view.to - view.from
      setView(limit({ from: next - span / 2, to: next + span / 2 }))
    }
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === "ArrowRight") stepCycle(1)
    else if (event.key === "ArrowLeft") stepCycle(-1)
    else if (event.key === "+" || event.key === "=") zoom(0.5)
    else if (event.key === "-") zoom(2)
    else return
    event.preventDefault()
  }

  const span = view.to - view.from
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {toolbar(
        <>
          <Button
            variant="ghost"
            size="icon-xs"
            title="Zoom In (Ctrl + wheel)"
            aria-label="Zoom In"
            onClick={() => zoom(0.5)}
          >
            <ZoomInIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            title="Zoom Out (Ctrl + wheel)"
            aria-label="Zoom Out"
            onClick={() => zoom(2)}
          >
            <ZoomOutIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            title="Show Everything"
            aria-label="Show Everything"
            onClick={() => setView(limit({ from: 0, to: end }))}
          >
            <MaximizeIcon />
          </Button>
        </>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid grid-cols-[minmax(6rem,14rem)_minmax(4rem,9rem)_minmax(0,1fr)]">
          <div
            className="sticky top-0 z-10 col-span-2 flex items-center border-r border-b bg-background px-3 text-xs text-muted-foreground"
            style={{ height: RULER }}
          >
            {splitLabel(cycles.label).block.slice(0, -1)} cycle
          </div>
          <div className="sticky top-0 z-10 border-b bg-background">
            <canvas
              ref={ruler}
              className="block cursor-crosshair touch-none"
              onPointerDown={handlePointerDown}
            />
          </div>
          <div className="min-w-0 font-mono text-xs">
            {waves.map(({ label }) => (
              <div
                key={label}
                title={label}
                // The end of a long name says the most.
                className="truncate border-b px-3 text-left [direction:rtl] hover:bg-muted/50"
                style={{ height: ROW, lineHeight: `${ROW - 1}px` }}
              >
                <bdi>
                  <span className="text-muted-foreground">
                    {splitLabel(label).block}
                  </span>
                  {splitLabel(label).name}
                </bdi>
              </div>
            ))}
          </div>
          <div className="min-w-0 border-r font-mono text-xs">
            {waves.map((wave) => {
              const text = textAt(wave, cursor, radix)
              return (
                <div
                  key={wave.label}
                  title={text}
                  className={cn(
                    "truncate border-b px-2 text-right",
                    valueColor(text)
                  )}
                  style={{ height: ROW, lineHeight: `${ROW - 1}px` }}
                >
                  {text}
                </div>
              )
            })}
          </div>
          <div ref={area} className="min-w-0">
            <canvas
              ref={canvas}
              tabIndex={0}
              role="slider"
              aria-label="Waves, the arrow keys move the cursor by one cycle"
              aria-valuemin={0}
              aria-valuemax={cycles.times.length - 1}
              aria-valuenow={indexAt(cycles.times, cursor)}
              className="block cursor-crosshair touch-pan-y outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              onPointerDown={handlePointerDown}
              onKeyDown={handleKeyDown}
            />
          </div>
        </div>
      </div>
      <Scrollbar
        view={view}
        end={end}
        onChange={(from) => setView(limit({ from, to: from + span }))}
      />
    </div>
  )
}

// Which part of the simulation is visible. The waves themselves can be moved with
// the keyboard.
function Scrollbar({
  view: { from, to },
  end,
  onChange,
}: {
  view: View
  end: number
  onChange: (from: number) => void
}) {
  const span = to - from
  if (span >= end) return null
  const size = Math.max((span / end) * 100, 3)
  const left = (from / (end - span)) * (100 - size)

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    const track = event.currentTarget
    const box = track.getBoundingClientRect()
    const free = box.width * (1 - size / 100)
    const thumb = box.left + (box.width * left) / 100
    const thumbWidth = (box.width * size) / 100
    const isOnThumb =
      event.clientX >= thumb && event.clientX <= thumb + thumbWidth
    // Next to the thumb, its middle jumps to the pointer.
    const grip = isOnThumb ? event.clientX - thumb : thumbWidth / 2
    const move = (clientX: number) =>
      onChange(((clientX - grip - box.left) / free) * (end - span))
    move(event.clientX)
    track.setPointerCapture(event.pointerId)
    track.onpointermove = (next) => move(next.clientX)
    track.onpointerup = track.onpointercancel = () => {
      track.onpointermove = null
    }
  }

  return (
    <div
      aria-hidden
      className="group relative h-3 shrink-0 touch-none border-t bg-muted/30"
      onPointerDown={handlePointerDown}
    >
      <div
        className="absolute inset-y-0.5 rounded-full bg-muted-foreground/40 group-hover:bg-muted-foreground/60 group-active:bg-muted-foreground"
        style={{ left: `${left}%`, width: `${size}%` }}
      />
    </div>
  )
}

// Sharp on every screen, with the page's own colors.
function prepare(canvas: HTMLCanvasElement, width: number, height: number) {
  const scale = window.devicePixelRatio || 1
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`
  const context = canvas.getContext("2d")!
  context.scale(scale, scale)
  context.font = TEXT_FONT
  context.textBaseline = "middle"
  const style = getComputedStyle(canvas)
  const color = (name: string) => style.getPropertyValue(name).trim()
  return {
    context,
    colors: {
      // Brainrot Mode has its own color for the lines.
      text: color("--wave") || color("--foreground"),
      muted: color("--muted-foreground"),
      border: color("--border"),
      unknown: color("--destructive"),
      open: "#d97706",
      cursor: "#0ea5e9",
    },
    // How much the lines glow, see --glow in index.css.
    glow: parseFloat(color("--glow")) || 0,
  }
}
type Drawing = ReturnType<typeof prepare>

function drawCursor(
  { context, colors }: Drawing,
  width: number,
  { from, to }: View,
  cursor: number,
  height: number
) {
  const x = Math.round(((cursor - from) / (to - from)) * width)
  if (x < 0 || x > width) return
  context.fillStyle = colors.cursor
  context.fillRect(x - 1, 0, 2, height)
}

// The cycle numbers, as many as fit.
function drawRuler(
  drawing: Drawing,
  width: number,
  { times }: Wave,
  view: View,
  cursor: number
) {
  const { context, colors } = drawing
  const { from, to } = view
  const perCycle =
    times.length > 1
      ? (times[times.length - 1] - times[0]) / (times.length - 1)
      : to
  const wanted = 56 / ((perCycle / (to - from)) * width)
  const base = 10 ** Math.max(Math.floor(Math.log10(wanted)), 0)
  const step = [1, 2, 5, 10].map((n) => n * base).find((n) => n >= wanted)!

  const first = Math.max(indexAt(times, from), 0)
  for (
    let cycle = Math.floor(first / step) * step;
    cycle < times.length && times[cycle] <= to;
    cycle += step
  ) {
    const x = Math.round(((times[cycle] - from) / (to - from)) * width)
    context.fillStyle = colors.border
    context.fillRect(x, RULER - 8, 1, 8)
    context.fillStyle = colors.muted
    context.fillText(String(cycle), x + 3, RULER / 2)
  }
  drawCursor(drawing, width, view, cursor, RULER)
}

function drawWaves(
  drawing: Drawing,
  width: number,
  waves: Wave[],
  view: View,
  cursor: number,
  radix: Radix
) {
  const { context, colors, glow } = drawing
  const { from, to } = view
  const scale = width / (to - from)

  waves.forEach(({ times, values, width: bits, isCycle }, row) => {
    const top = row * ROW + 6
    const bottom = (row + 1) * ROW - 7
    const middle = (top + bottom) / 2
    context.shadowBlur = 0
    context.fillStyle = colors.border
    context.fillRect(0, (row + 1) * ROW - 1, width, 1)

    let index = Math.max(indexAt(times, from), 0)
    let before: number | undefined // the height of the line so far
    while (index < times.length && times[index] < to) {
      const start = Math.max((times[index] - from) * scale, 0)
      const next = index + 1 < times.length ? times[index + 1] : to
      const stop = Math.min((next - from) * scale, width)

      if (stop - start < 1.5 && next < to) {
        // Too many changes to tell apart: one block, then on to the next pixel.
        const pixel = Math.floor(start)
        context.shadowBlur = 0
        context.fillStyle = colors.muted
        context.fillRect(pixel, top, 2, bottom - top)
        const after = indexAt(times, from + (pixel + 2) / scale)
        index = Math.max(after, index + 1)
        before = undefined
        continue
      }

      const value = values[index]
      const isUnknown = value.includes("x")
      const isOpen = /^z+$/.test(value)
      const color = isUnknown
        ? colors.unknown
        : isOpen
          ? colors.open
          : colors.text
      context.strokeStyle = color
      context.fillStyle = color
      context.shadowColor = color
      context.shadowBlur = 6 * glow
      context.lineWidth = 1
      context.beginPath()

      if (isOpen) {
        context.moveTo(start, middle + 0.5)
        context.lineTo(stop, middle + 0.5)
        context.stroke()
        before = middle
      } else if (bits === 1 && !isUnknown) {
        const level = value === "1" ? top : bottom
        if (before !== undefined && before !== level) {
          context.moveTo(Math.round(start) + 0.5, before + 0.5)
        }
        context.lineTo(Math.round(start) + 0.5, level + 0.5)
        context.lineTo(Math.round(stop) + 0.5, level + 0.5)
        context.stroke()
        before = level
      } else {
        const slope = Math.min(3, (stop - start) / 2)
        context.moveTo(start, middle)
        context.lineTo(start + slope, top + 0.5)
        context.lineTo(stop - slope, top + 0.5)
        context.lineTo(stop, middle)
        context.lineTo(stop - slope, bottom + 0.5)
        context.lineTo(start + slope, bottom + 0.5)
        context.closePath()
        if (isUnknown) {
          context.globalAlpha = 0.2
          context.fill()
          context.globalAlpha = 1
        }
        context.stroke()
        // Values stay sharp, only the lines glow.
        context.shadowBlur = 0
        const text = formatValue(value, bits, isCycle ? "Unsigned" : radix)
        // 6.7 pixels is a little more than one character.
        const room = Math.floor((stop - start - 10) / 6.7)
        if (room >= text.length) context.fillText(text, start + 6, middle + 1)
        else if (room >= 3) {
          context.fillText(`${text.slice(0, room - 1)}…`, start + 6, middle + 1)
        }
        before = middle
      }
      index++
    }
  })
  drawCursor(drawing, width, view, cursor, waves.length * ROW)
}
