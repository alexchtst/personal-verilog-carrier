import * as React from "react"

import { CaptureFrame, Check } from "@/components/capture/capture-frame"
import { SelectField } from "@/components/common/select-field"
import { useLoaded } from "@/hooks/use-loaded"
import {
  depthOf,
  hierarchyPicture,
  partsOf,
} from "@/lib/capture/hierarchy-picture"
import { filesApi } from "@/lib/project/files-api"

const MAX_PARTS = 400 // boxes

// The modules inside a module.
export function CaptureHierarchy({
  root,
  module,
}: {
  root: string
  module: string
}) {
  const { value, error } = useLoaded(
    React.useCallback(
      () => filesApi.flowInternals(root, module, {}),
      [root, module]
    )
  )
  const [isGrouped, setIsGrouped] = React.useState(true)
  const [chosen, setChosen] = React.useState<string>()
  const scopes = value?.scopes
  const tree = React.useMemo(
    () => (scopes?.length ? partsOf(scopes, isGrouped) : undefined),
    [scopes, isGrouped]
  )
  const depth = tree ? depthOf(tree) : 0
  const levels = Math.min(Number(chosen ?? depth), depth)
  const isTooLarge =
    !isGrouped &&
    (scopes?.filter((scope) => scope.module).length ?? 0) > MAX_PARTS
  const draw = React.useMemo(
    () =>
      tree && !isTooLarge
        ? (background?: string) =>
            hierarchyPicture(tree, { levels, background })
        : undefined,
    [tree, levels, isTooLarge]
  )
  return (
    <CaptureFrame
      name={`${module}_hierarchy`}
      draw={draw}
      message={
        error ??
        (isTooLarge
          ? `More than ${MAX_PARTS} modules. Show the same ones together.`
          : value
            ? (value.error ?? "This module couldn't be read.")
            : "Loading…")
      }
    >
      {depth > 0 && (
        <SelectField
          label="Levels"
          value={String(levels)}
          options={Array.from({ length: depth }, (_, index) => [
            String(index + 1),
            index + 1 === depth ? `All (${depth})` : String(index + 1),
          ])}
          onChange={setChosen}
        />
      )}
      <Check
        label="The same modules together"
        checked={isGrouped}
        onChange={setIsGrouped}
      />
      {draw && value?.error && (
        <p
          role="alert"
          className="text-xs whitespace-pre-wrap text-destructive wrap-anywhere"
        >
          The picture can be incomplete: {value.error}
        </p>
      )}
    </CaptureFrame>
  )
}
