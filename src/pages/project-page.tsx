import { FileEditor } from "@/components/project/file-editor"
import { useCurrentEntry } from "@/hooks/use-current-entry"
import { NotFoundPage } from "@/pages/not-found-page"

export function ProjectPage() {
  const current = useCurrentEntry()
  if (!current?.entry) return <NotFoundPage />

  const { id, rootFolder } = current.entry
  return <FileEditor key={`${id}:${rootFolder}`} root={rootFolder} />
}
