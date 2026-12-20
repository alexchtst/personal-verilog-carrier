// A stimulus for a testbench, as a module in tb. It drives inputs the way the triggers
// of the Behavior Inspector do. Its settings are kept in the file itself, so that it
// can be changed again later.

import { isClockName, isResetName, newStimulus } from "../behavior/behavior.ts"
import {
  clockNames,
  completeBench,
  newTrigger,
  triggerErrors,
  triggerVerilog,
  type Output,
  type Trigger,
} from "../behavior/trigger.ts"
import type { Port } from "../flow/flow-design.ts"
import { moduleNameError } from "../project/verilog.ts"

export type Streamer = {
  kind: "trigger"
  name: string // without sim_trig_
  module: string
  clocks: string[] // inputs, when it doesn't make its own
  outputs: Output[]
}

const PREFIX = "sim_trig_"
export const simModule = (name: string) => PREFIX + name
export const isSimModule = (name: string) => name.startsWith(PREFIX)

// After the reset of clk_rst_gen, which takes 10 cycles.
export const START = "12"

export const newStreamer = (): Streamer => ({
  kind: "trigger",
  name: "",
  module: "",
  clocks: ["clk"],
  outputs: [],
})

// --- The settings in a file ---

const SETTINGS = "// Settings: "

export function readSettings(code: string): Streamer | undefined {
  const line = code.split(/\r?\n/, 5).find((item) => item.startsWith(SETTINGS))
  if (!line) return
  try {
    const found = JSON.parse(line.slice(SETTINGS.length)) as Streamer
    if (found.kind === "trigger") return { ...newStreamer(), ...found }
  } catch {
    // Changed by hand.
  }
}

// --- For a module ---

const inputsOf = (ports: Port[]) =>
  ports.filter(({ direction }) => direction === "input")
const clocksOf = (ports: Port[]) =>
  inputsOf(ports).filter(({ name, width }) => width === 1 && isClockName(name))

// Every input except the clocks and resets, those come from clk_rst_gen.
export function streamerFor(
  settings: Streamer,
  module: string,
  ports: Port[]
): Streamer {
  const inputs = inputsOf(ports)
  const clocks = clocksOf(ports).map(({ name }) => name)
  const { outputs } = newTrigger(inputs, completeBench(), () => false)
  return {
    ...settings,
    module,
    name: module,
    clocks: clocks.length ? clocks : ["clk"],
    outputs: outputs
      .filter(({ name, drive }) => drive.kind !== "clock" && !isResetName(name))
      .map((output) => ({
        ...output,
        drive:
          "from" in output.drive && output.drive.from !== "0"
            ? { ...output.drive, from: START }
            : output.drive,
      })),
  }
}

export const newOutput = (name: string, width: number): Output => ({
  name,
  width,
  drive: newStimulus("constant", name),
})

// --- Mistakes ---

const asTrigger = (streamer: Streamer): Trigger => ({
  id: "",
  name: simModule(streamer.name),
  position: { x: 0, y: 0 },
  outputs: streamer.outputs,
})

// Its own clocks, or else the ones that it gets.
export function streamerClocks(streamer: Streamer) {
  const own = clockNames([asTrigger(streamer)])
  return own.length ? own : streamer.clocks
}

export function streamerErrors(streamer: Streamer) {
  const errors = triggerErrors(
    asTrigger(streamer),
    streamerClocks(streamer),
    []
  )
  delete errors.name // about the whole name of the module
  const error = streamer.name
    ? moduleNameError(simModule(streamer.name))
    : "Choose a module or enter a name."
  if (error) errors.name = error
  if (!streamer.outputs.length)
    errors.outputs = "It doesn't drive anything yet."
  return errors
}

// Only for settings without errors.
export function simVerilog(streamer: Streamer) {
  const names = streamer.outputs.map(({ name }) => name).join(", ")
  const code = triggerVerilog(asTrigger(streamer), streamerClocks(streamer))
  return `${SETTINGS}${JSON.stringify(streamer)}\n// Drives ${names}.\n${code}`
}
