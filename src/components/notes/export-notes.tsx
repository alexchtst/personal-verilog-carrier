import * as React from "react"
import { FileTextIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { errorMessage, filesApi } from "@/lib/project/files-api"

// Writes all notes to NOTES/README.md and NOTES/NOTES.pdf.
export function ExportNotes({ root }: { root: string }) {
  const [working, setWorking] = React.useState(false)
  const [saved, setSaved] = React.useState<{
    folder: string
    hasPdf: boolean
  }>()
  const [error, setError] = React.useState("")

  async function handleExport() {
    setWorking(true)
    setSaved(undefined)
    setError("")
    try {
      const result = await filesApi.notesExport(root)
      setSaved(result)
      if (!result.hasPdf) {
        setError("For the PDF, Chrome, Chromium or Edge has to be installed.")
      }
    } catch (reason) {
      setError(errorMessage(reason))
    }
    setWorking(false)
  }

  return (
    <div className="grid justify-items-start gap-2 text-sm sm:justify-items-end">
      <Button
        variant="outline"
        size="sm"
        title="Writes every note with its code to the folder NOTES"
        disabled={working}
        onClick={handleExport}
      >
        <FileTextIcon />
        {working ? "Making…" : "Make README and PDF"}
      </Button>
      {saved && (
        <p
          role="status"
          className="max-w-md text-xs text-muted-foreground sm:text-right"
        >
          Saved README.md{saved.hasPdf && " and NOTES.pdf"} in{" "}
          <code className="select-all wrap-anywhere">{saved.folder}</code>
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
