import * as React from "react"

import { CaptureFrame } from "@/components/capture/capture-frame"
import { SelectField } from "@/components/common/select-field"
import type { FoundMachine } from "@/lib/capture/capture-items"
import {
  machinePicture,
  type ConditionStyle,
} from "@/lib/capture/machine-picture"

// The states of a machine and what makes it go from one to another.
export function CaptureMachine({ machine }: { machine: FoundMachine }) {
  const [style, setStyle] = React.useState<ConditionStyle>("full")
  const draw = React.useMemo(
    () => (background?: string) =>
      machinePicture(machine, { style, background }),
    [machine, style]
  )
  return (
    <CaptureFrame
      name={`${machine.module}_${machine.signal}`}
      draw={draw}
      message=""
    >
      <SelectField
        label="Conditions"
        value={style}
        options={[
          ["full", "Complete"],
          ["short", "Short"],
          ["none", "None"],
        ]}
        onChange={setStyle}
      />
      <p className="text-xs text-muted-foreground">
        {style === "short"
          ? "Without what has to be false before an else. "
          : ""}
        From {machine.file}. An arrow without a condition is always taken.
      </p>
      {machine.unclear.length > 0 && (
        <p role="status" className="text-xs text-destructive">
          Not in the picture: line {machine.unclear.join(", ")}, where{" "}
          {machine.signal} gets something that isn't the name of a state.
        </p>
      )}
    </CaptureFrame>
  )
}
