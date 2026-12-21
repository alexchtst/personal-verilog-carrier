import * as React from "react"
import { CheckIcon, CopyIcon, DownloadIcon, Maximize2Icon } from "lucide-react"
import { cn } from "cn"

import { CaptureFullView } from "@/components/capture/capture-full-view"
import { Button } from "@/components/ui/button"
import { CaptureHeading } from "@/lib/capture/capture-heading"
import { pixelsOf, pngOf, urlOf, type Picture } from "@/lib/capture/picture"
import { download } from "@/lib/download"
import { errorMessage } from "@/lib/project/files-api"

const scales = ["1", "2", "3", "4"] as const
type Scale = (typeof scales)[number]

// Half and half like the Memory Generator: the settings and the ways to save
// on the left, the preview on the right. A workspace, where the picture is
// arranged, is above both.
export function CaptureFrame({
  name,
  draw,
  message,
  workspace,
  children,
}: {
  name: string // of the file
  draw?: (background?: string) => Picture
  message: string // when there is nothing to draw
  workspace?: React.ReactNode
  children: React.ReactNode
}) {
  const { context, title, detail } = React.useContext(CaptureHeading)
  const [isTransparent, setIsTransparent] = React.useState(false)
  const [isFull, setIsFull] = React.useState(false)
  const [isOpen, setIsOpen] = React.useState(false)
  const [scale, setScale] = React.useState<Scale>("2")
  const picture = React.useMemo(
    () => draw?.(isTransparent ? undefined : "#ffffff"),
    [draw, isTransparent]
  )

  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      {workspace && <div className="min-w-0 xl:col-span-2">{workspace}</div>}
      <section
        aria-label="Settings"
        className="grid min-w-0 gap-6 rounded-xl border p-6"
      >
        <div className="grid min-w-0 gap-1">
          {context && (
            <p className="text-xs text-muted-foreground">{context}</p>
          )}
          <h1 className="text-lg font-medium wrap-anywhere">{title}</h1>
          {detail && (
            <p className="text-sm wrap-anywhere text-muted-foreground">
              {detail}
            </p>
          )}
        </div>
        {React.Children.count(children) > 0 && (
          <Group title="Picture">{children}</Group>
        )}
        {picture && (
          <Group title="Save as">
            <Check
              label="No background"
              checked={isTransparent}
              onChange={setIsTransparent}
            />
            <PngSize picture={picture} scale={scale} onChange={setScale} />
            <SaveButtons name={name} picture={picture} scale={scale} />
          </Group>
        )}
      </section>

      <section
        aria-label="Preview"
        className="grid min-w-0 gap-4 rounded-xl border p-6 xl:sticky xl:top-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-medium">Preview</h2>
          {picture && (
            <div className="flex flex-wrap items-center gap-3">
              <Check
                label="Actual size"
                checked={isFull}
                onChange={setIsFull}
              />
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Full view"
                title="Full view"
                onClick={() => setIsOpen(true)}
              >
                <Maximize2Icon />
              </Button>
            </div>
          )}
        </div>
        {picture ? (
          // White like the paper, in every theme. The margin centers it, and
          // keeps all of it scrollable when it's larger than the box.
          <div className="flex max-h-[calc(100svh-12rem)] min-h-48 overflow-auto rounded-lg border bg-white p-4">
            <img
              src={urlOf(picture)}
              alt={`Preview of ${name}`}
              title="Click for the full view"
              className={cn(
                "m-auto block cursor-zoom-in",
                isFull ? "max-w-none" : "max-w-full"
              )}
              onClick={() => setIsOpen(true)}
            />
          </div>
        ) : (
          <p className="flex min-h-48 items-center justify-center rounded-lg border border-dashed p-4 text-center text-sm whitespace-pre-wrap text-muted-foreground wrap-anywhere">
            {message}
          </p>
        )}
      </section>
      {picture && (
        <CaptureFullView
          open={isOpen}
          onOpenChange={setIsOpen}
          context={context}
          title={title}
          name={name}
          picture={picture}
          save={
            <SaveButtons name={name} picture={picture} scale={scale} isSmall />
          }
        />
      )}
    </div>
  )
}

function Group({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <fieldset className="grid min-w-0 gap-4">
      <legend className="mb-3 text-sm font-medium text-muted-foreground">
        {title}
      </legend>
      {children}
    </fieldset>
  )
}

function PngSize({
  picture,
  scale,
  onChange,
}: {
  picture: Picture
  scale: Scale
  onChange: (scale: Scale) => void
}) {
  const pixels = pixelsOf(picture, Number(scale))
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm">
      PNG size
      <select
        value={scale}
        className="h-8 rounded-lg border bg-background px-2 text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        onChange={(event) => onChange(event.target.value as Scale)}
      >
        {scales.map((item) => (
          <option key={item} value={item}>
            {item}x
          </option>
        ))}
      </select>
      <span className="text-xs text-muted-foreground">
        {pixels.width} × {pixels.height} pixels
      </span>
    </label>
  )
}

// Small in the bar of the full view, which says the PNG size on its button.
function SaveButtons({
  name,
  picture,
  scale,
  isSmall = false,
}: {
  name: string
  picture: Picture
  scale: Scale
  isSmall?: boolean
}) {
  const [copied, setCopied] = React.useState<Picture>()
  const [error, setError] = React.useState("")
  const isCopied = copied === picture
  const size = isSmall ? "sm" : "default"

  async function attempt(action: () => Promise<void>) {
    setError("")
    try {
      await action()
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }
  const savePng = () =>
    attempt(async () =>
      download(`${name}.png`, await pngOf(picture, Number(scale)))
    )
  const copyPng = () =>
    attempt(async () => {
      // Given as a promise, or Safari forgets that it was a click.
      const png = pngOf(picture, Number(scale))
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })])
      setCopied(picture)
    })
  const saveSvg = () =>
    download(`${name}.svg`, new Blob([picture.svg], { type: "image/svg+xml" }))

  return (
    <>
      <div
        className={
          isSmall ? "flex flex-wrap gap-2" : "grid gap-2 sm:grid-cols-3"
        }
      >
        <Button size={size} onClick={savePng}>
          <DownloadIcon />
          {isSmall ? `PNG ${scale}x` : "PNG"}
        </Button>
        <Button
          variant="outline"
          size={size}
          title="Stays sharp at every size"
          onClick={saveSvg}
        >
          <DownloadIcon />
          SVG
        </Button>
        <Button variant="outline" size={size} onClick={copyPng}>
          {isCopied ? <CheckIcon /> : <CopyIcon />}
          {isCopied ? "Copied" : "Copy PNG"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  )
}

export function Check({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        className="size-4 shrink-0 accent-foreground"
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  )
}
