import * as React from "react"

import { errorMessage } from "@/lib/project/files-api"

// Something from the file server, read again when `load` is another function.
// Both are undefined while it's loading.
export function useLoaded<T>(load: () => Promise<T>) {
  const [state, setState] = React.useState<{
    load: () => Promise<T>
    value?: T
    error?: string
  }>()
  React.useEffect(() => {
    let isCurrent = true
    load().then(
      (value) => isCurrent && setState({ load, value }),
      (reason) => isCurrent && setState({ load, error: errorMessage(reason) })
    )
    return () => {
      isCurrent = false
    }
  }, [load])
  return state?.load === load
    ? { value: state.value, error: state.error }
    : { value: undefined, error: undefined }
}
