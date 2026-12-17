import { useCurrentEntry } from "@/hooks/use-current-entry"
import { NotFoundPage } from "@/pages/not-found-page"

export function DocPage() {
  const current = useCurrentEntry()

  // The doc's content will go here.
  return current?.entry ? null : <NotFoundPage />
}
