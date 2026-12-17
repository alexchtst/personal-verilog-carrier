import * as React from "react"

import { Button } from "@/components/ui/button"

const SHOWN = 8

// The page around the lists, with what couldn't be read.
export function OverviewPage({
  title,
  description,
  errors,
  action,
  children,
}: {
  title: string
  description?: string
  errors: string[]
  action?: React.ReactNode // next to the title
  children: React.ReactNode
}) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6 pt-4">
      <div className="flex items-start gap-4">
        <div className="mr-auto grid min-w-0 gap-1">
          <h1 className="text-lg font-medium wrap-anywhere">{title}</h1>
          {description && (
            <p className="text-sm text-muted-foreground">{description}</p>
          )}
        </div>
        {action}
      </div>
      {errors.map((error) => (
        <p key={error} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ))}
      {children}
    </div>
  )
}

// Shows nothing when it's empty, and the rest of a long list only when asked.
export function OverviewList({
  title,
  children,
}: {
  title: string
  children: React.ReactElement[]
}) {
  const [isLong, setIsLong] = React.useState(false)
  if (!children.length) return null
  return (
    <section aria-label={title} className="grid gap-2">
      <h2 className="text-sm text-muted-foreground">
        {title} ({children.length})
      </h2>
      <ul className="divide-y overflow-hidden rounded-xl border">
        {isLong ? children : children.slice(0, SHOWN)}
      </ul>
      {children.length > SHOWN && (
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start"
          onClick={() => setIsLong(!isLong)}
        >
          {isLong ? "Show Less" : `Show All ${children.length}`}
        </Button>
      )}
    </section>
  )
}

export function EmptyText({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>
}
