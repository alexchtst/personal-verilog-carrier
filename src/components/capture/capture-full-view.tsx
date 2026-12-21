import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { MinusIcon, PlusIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { urlOf, type Picture } from "@/lib/capture/picture"

const MIN_ZOOM = 0.05
const MAX_ZOOM = 8
const MAX_FIT = 3 // a small picture doesn't fill the whole screen
const STEP = 1.25
const PADDING = 32 // px around the picture
const DRAG = 4 // px before a press is a drag

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), high)

// The picture over the whole window, to zoom into and move around.
export function CaptureFullView({
  open,
  onOpenChange,
  context,
  title,
  name,
  picture,
  save,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  context: string
  title: string
  name: string
  picture: Picture
  save: React.ReactNode // the ways to save it
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/60 duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup className="fixed inset-0 z-50 flex flex-col bg-background text-foreground outline-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0">
          <Viewer
            context={context}
            title={title}
            name={name}
            picture={picture}
            save={save}
            onClose={() => onOpenChange(false)}
          />
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function Viewer({
  context,
  title,
  name,
  picture,
  save,
  onClose,
}: {
  context: string
  title: string
  name: string
  picture: Picture
  save: React.ReactNode
  onClose: () => void
}) {
  const boxRef = React.useRef<HTMLDivElement>(null)
  const imageRef = React.useRef<HTMLImageElement>(null)
  const [room, setRoom] = React.useState<{ width: number; height: number }>()
  const [zoom, setZoom] = React.useState<number | "fit">("fit")
  // Where the pointer was in the picture, to keep it there after a zoom.
  const anchorRef = React.useRef<{
    clientX: number
    clientY: number
    x: number
    y: number
  }>(undefined)
  const scaleRef = React.useRef(1)
  const dragRef = React.useRef<{
    x: number
    y: number
    left: number
    top: number
    isMoved: boolean
    isOnPicture: boolean
  }>(undefined)

  React.useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const observer = new ResizeObserver(() =>
      setRoom({
        width: box.clientWidth - 2 * PADDING,
        height: box.clientHeight - 2 * PADDING,
      })
    )
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  const fit = room
    ? clamp(
        Math.min(room.width / picture.width, room.height / picture.height),
        MIN_ZOOM,
        MAX_FIT
      )
    : 1
  const scale = zoom === "fit" ? fit : zoom

  React.useLayoutEffect(() => {
    scaleRef.current = scale
    const anchor = anchorRef.current
    const box = boxRef.current
    const image = imageRef.current
    if (!anchor || !box || !image) return
    anchorRef.current = undefined
    const rect = image.getBoundingClientRect()
    box.scrollLeft += rect.left + anchor.x * scale - anchor.clientX
    box.scrollTop += rect.top + anchor.y * scale - anchor.clientY
  }, [scale])

  const zoomAt = React.useCallback(
    (clientX: number, clientY: number, factor: number) => {
      const image = imageRef.current
      if (!image) return
      const rect = image.getBoundingClientRect()
      const current = scaleRef.current
      anchorRef.current = {
        clientX,
        clientY,
        x: (clientX - rect.left) / current,
        y: (clientY - rect.top) / current,
      }
      setZoom(clamp(current * factor, MIN_ZOOM, MAX_ZOOM))
    },
    []
  )
  const zoomInMiddle = (factor: number) => {
    const rect = boxRef.current?.getBoundingClientRect()
    if (rect) {
      zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor)
    }
  }

  // Ctrl + scroll zooms, plain scrolling moves. Not with onWheel: React's
  // listener can't stop the browser from zooming the page.
  React.useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * 0.002))
    }
    box.addEventListener("wheel", onWheel, { passive: false })
    return () => box.removeEventListener("wheel", onWheel)
  }, [zoomAt])

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return
        if (event.key === "+" || event.key === "=") zoomInMiddle(STEP)
        if (event.key === "-") zoomInMiddle(1 / STEP)
        if (event.key === "0") setZoom("fit")
      }}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3">
        <div className="mr-auto grid min-w-0 gap-0.5">
          <p className="truncate text-xs text-muted-foreground">{context}</p>
          <DialogPrimitive.Title className="truncate text-base font-medium">
            {title}
          </DialogPrimitive.Title>
        </div>
        <div role="group" aria-label="Zoom" className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Zoom out"
            title="Zoom out (-)"
            disabled={scale <= MIN_ZOOM}
            onClick={() => zoomInMiddle(1 / STEP)}
          >
            <MinusIcon />
          </Button>
          <span
            aria-live="polite"
            className="w-14 text-center text-xs text-muted-foreground tabular-nums"
          >
            {Math.round(scale * 100)}%
          </span>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Zoom in"
            title="Zoom in (+)"
            disabled={scale >= MAX_ZOOM}
            onClick={() => zoomInMiddle(STEP)}
          >
            <PlusIcon />
          </Button>
          <Button
            variant={zoom === "fit" ? "secondary" : "ghost"}
            size="sm"
            title="The whole picture (0)"
            aria-pressed={zoom === "fit"}
            onClick={() => setZoom("fit")}
          >
            Fit
          </Button>
          <Button
            variant={zoom === 1 ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={zoom === 1}
            onClick={() => zoomInMiddle(1 / scaleRef.current)}
          >
            100%
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">{save}</div>
        <DialogPrimitive.Close
          render={<Button variant="ghost" size="icon-sm" aria-label="Close" />}
        >
          <XIcon />
        </DialogPrimitive.Close>
      </div>

      <div
        ref={boxRef}
        className="flex min-h-0 flex-1 cursor-grab overflow-auto bg-muted/40 select-none active:cursor-grabbing"
        style={{ padding: PADDING }}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          const box = event.currentTarget
          box.setPointerCapture(event.pointerId)
          dragRef.current = {
            x: event.clientX,
            y: event.clientY,
            left: box.scrollLeft,
            top: box.scrollTop,
            isMoved: false,
            isOnPicture: event.target !== box,
          }
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current
          if (!drag) return
          const dx = event.clientX - drag.x
          const dy = event.clientY - drag.y
          if (Math.abs(dx) + Math.abs(dy) > DRAG) drag.isMoved = true
          event.currentTarget.scrollLeft = drag.left - dx
          event.currentTarget.scrollTop = drag.top - dy
        }}
        onPointerUp={() => {
          const drag = dragRef.current
          dragRef.current = undefined
          // A click beside the picture closes it.
          if (drag && !drag.isMoved && !drag.isOnPicture) {
            onClose()
          }
        }}
        onPointerCancel={() => {
          dragRef.current = undefined
        }}
      >
        {/* White like the paper, also without a background. The margin
            centers it, and keeps all of it scrollable when it's larger. */}
        <img
          ref={imageRef}
          src={urlOf(picture)}
          alt={`${name}, at ${Math.round(scale * 100)}%`}
          draggable={false}
          className="m-auto block max-w-none shrink-0 bg-white shadow-lg"
          style={{
            width: picture.width * scale,
            height: picture.height * scale,
          }}
        />
      </div>
      <p className="hidden border-t px-4 py-1.5 text-xs text-muted-foreground sm:block">
        Ctrl + scroll to zoom, drag to move. Esc or a click beside the picture
        closes it.
      </p>
    </div>
  )
}
