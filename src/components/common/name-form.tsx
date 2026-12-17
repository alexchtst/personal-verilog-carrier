import * as React from "react"

import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"

// Single "name" field with live validation, for use inside a dialog.
export function NameForm({
  placeholder,
  getError,
  getHint,
  submitError,
  disabled = false,
  initialName = "",
  submitLabel = "Add",
  onSubmit,
  onCancel,
}: {
  placeholder: string
  getError?: (name: string) => string | undefined
  getHint?: (name: string) => string
  submitError?: string
  disabled?: boolean
  initialName?: string
  submitLabel?: string
  onSubmit: (name: string) => void
  onCancel: () => void
}) {
  const id = React.useId()
  const [value, setValue] = React.useState(initialName)

  const name = value.trim()
  const invalid = name ? getError?.(name) : undefined
  const error = invalid || submitError

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (name && !invalid) onSubmit(name)
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-6">
      <div className="grid gap-2">
        <label htmlFor={id}>Name</label>
        <Input
          id={id}
          name="name"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          aria-invalid={!!error}
          aria-describedby={`${id}-hint`}
          required
        />
        <p
          id={`${id}-hint`}
          aria-live="polite"
          className={
            error
              ? "text-xs text-destructive"
              : "text-xs wrap-anywhere text-muted-foreground"
          }
        >
          {error || getHint?.(name)}
        </p>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={disabled || !!invalid}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}
