// The Verilog of an output that gets words one after the other: a counter, a list,
// random words or a .mem file, with the valid and done that belong to it.

import { withRange } from "../flow/flow-design.ts"
import {
  parseValue,
  readList,
  readPauses,
  type StreamStimulus,
} from "./behavior.ts"

// How many words there are before it would start over, undefined without an end.
function wordsIn(drive: StreamStimulus, width = 1024) {
  if (drive.kind === "list") return readList(drive.values, width).values.length
  if (drive.kind === "memory") return drive.size
}

// The words of one start, and whether it goes on with the first after the last.
function lengthOf(drive: StreamStimulus) {
  const count = Number(drive.count ?? "") || undefined
  const size = wordsIn(drive)
  const again = !!drive.after?.again
  const wraps = size !== undefined && (!!drive.loop || (again && !count))
  const perStart =
    size === undefined || (wraps && count)
      ? count
      : wraps && !again
        ? undefined
        : Math.min(count ?? size, size)
  return { size, wraps, perStart }
}

// Without an end there is no moment for done.
export const hasEnd = (drive: StreamStimulus) =>
  !drive.after?.again && lengthOf(drive).perStart !== undefined

export function streamVerilog({
  name,
  width,
  drive,
  clock,
  valid,
  done,
  start,
  cycle,
  free,
}: {
  name: string
  width: number
  drive: StreamStimulus
  clock: string
  valid: string[] // outputs that are 1 together with a new word
  done: string[]
  start: { from: number; isEvent: boolean; about: string; next: () => string }
  cycle: () => string // the name of the wire that counts all cycles
  free: (name: string) => string
}) {
  const every = Number(drive.every || 1)
  const { ready } = drive
  const { pauses } = readPauses(drive.pauses)
  const { size, wraps, perStart } = lengthOf(drive)

  if (
    drive.kind === "counter" &&
    !start.isEvent &&
    every === 1 &&
    !perStart &&
    !ready &&
    !pauses.length &&
    !valid.length
  ) {
    const { from } = start
    const when = from ? `if (${start.next()} > ${from}) ` : ""
    return `    // ${name}: counts${from ? ` from cycle ${from} on` : ""}
    initial ${name} = ${parseValue(drive.start, width)};
    always @(posedge ${clock}) ${when}${name} <= ${name} + ${parseValue(drive.step, width)};`
  }

  const part = (text: string) => free(`${name}_${text}`)
  const index = part("index")
  const lines: string[] = [`reg [31:0] ${index} = 0;  // of the next word`]
  const at = wraps ? `${index} % ${size}` : index

  // --- The words ---

  let word: string
  let kindText: string
  if (drive.kind === "counter") {
    word = `${parseValue(drive.start, width)} + ${index} * ${parseValue(drive.step, width)}`
    kindText = "counts"
  } else if (drive.kind === "list") {
    const list = part("word")
    const { values } = readList(drive.values, width)
    const last = values.at(-1)
    lines.push(
      `function ${withRange(width, list)}(input [31:0] at);`,
      "    case (at)",
      ...values
        .slice(0, -1)
        .map((value, number) => `        ${number}: ${list} = ${value};`),
      `        default: ${list} = ${last};`,
      "    endcase",
      "endfunction"
    )
    word = `${list}(${at})`
    kindText = `${values.length} value${values.length > 1 ? "s" : ""}`
  } else if (drive.kind === "random") {
    const seed = part("seed")
    lines.push(`integer ${seed} = ${Number(drive.seed)};`)
    const calls = Array<string>(Math.ceil(width / 32)).fill(`$random(${seed})`)
    word = calls.length > 1 ? `{${calls.join(", ")}}` : calls[0]
    kindText = "random words"
  } else {
    const memory = part("memory")
    lines.push(
      `reg ${withRange(width, memory)} [0:${drive.size - 1}];`,
      `initial $readmem${drive.radix === "hex" ? "h" : "b"}("${drive.file}", ${memory});`
    )
    word = `${memory}[${at}]`
    kindText = `the words of ${drive.file}`
  }

  // --- When there is a next one ---

  const conditions: string[] = []
  if (start.isEvent) {
    const go = part("go")
    lines.push(`wire ${go} = ${start.next()} == ${start.from};`)
    if (perStart === undefined) {
      conditions.push(`${start.next()} >= ${start.from}`)
    } else {
      const [limit, end] = [part("limit"), part("end")]
      lines.push(
        `reg [31:0] ${limit} = 0;  // it stops before this word`,
        `wire [31:0] ${end} = ${go} ? ${index} + ${perStart} : ${limit};`,
        `always @(posedge ${clock}) ${limit} <= ${end};`
      )
      conditions.push(`${index} < ${end}`)
    }
    if (size !== undefined && !wraps) conditions.push(`${index} < ${size}`)
  } else {
    if (start.from) conditions.push(`${start.next()} >= ${start.from}`)
    if (perStart !== undefined) conditions.push(`${index} < ${perStart}`)
  }

  const afterWords = pauses.filter((pause) => "word" in pause)
  const gap = every > 1 || afterWords.length ? part("gap") : ""
  if (gap) {
    lines.push(`reg [31:0] ${gap} = 0;  // cycles until the next word`)
    conditions.push(`${gap} == 0`)
  }
  for (const pause of pauses) {
    if (!("from" in pause)) continue
    const stops = `${cycle()} >= ${pause.from}`
    conditions.push(
      pause.to === undefined
        ? `!(${stops})`
        : `!(${stops} && ${cycle()} <= ${pause.to})`
    )
  }
  // The word that is there waits until it's taken.
  const shown = valid[0] ?? (ready ? part("shown") : "")
  if (ready && !valid.length) lines.push(`reg ${shown} = 0;`)
  const hold = ready ? part("hold") : ""
  if (hold) {
    lines.push(`wire ${hold} = ${shown} && ${ready} !== 1'b1;`)
    conditions.push(`!${hold}`)
  }

  // --- Putting it all on the outputs ---

  const marks = valid.length ? valid : shown ? [shown] : []
  const wait = afterWords.reduceRight(
    (rest, pause) => {
      const cycles =
        pause.wait === undefined ? "32'hffff_ffff" : pause.wait + every - 1
      return `${index} == ${pause.word} ? ${cycles} : ${rest}`
    },
    String(every - 1)
  )
  const send = [
    `${name} <= ${word};`,
    `${index} <= ${index} + 1;`,
    ...(gap ? [`${gap} <= ${wait};`] : []),
    ...marks.map((mark) => `${mark} <= 1;`),
  ]
  const rest = [
    ...(gap ? [`if (${gap} != 0) ${gap} <= ${gap} - 1;`] : []),
    ...(marks.length && hold
      ? marks.map((mark) => `if (!${hold}) ${mark} <= 0;`)
      : marks.map((mark) => `${mark} <= 0;`)),
  ]
  const first =
    drive.kind === "counter"
      ? parseValue(drive.start, width)
      : parseValue("0", width)
  const about = [
    kindText,
    ...(perStart ? [`${perStart} word${perStart > 1 ? "s" : ""}`] : []),
    ...(every > 1 ? [`one every ${every} cycles`] : []),
    start.about,
    ...(ready ? [`each stays until ${ready} is 1`] : []),
    ...(pauses.length ? [`pauses ${drive.pauses!.trim()}`] : []),
  ]
  const marked = [...valid, ...done]
  return [
    `// ${name}${marked.length ? ` with ${marked.join(" and ")}` : ""}: ${about.join(", ")}`,
    ...lines,
    "initial begin",
    ...[`${name} = ${first};`, ...marked.map((mark) => `${mark} = 0;`)].map(
      (line) => `    ${line}`
    ),
    "end",
    `always @(posedge ${clock}) begin`,
    `    if (${conditions.join(" && ") || "1"}) begin`,
    ...send.map((line) => `        ${line}`),
    ...(rest.length
      ? ["    end else begin", ...rest.map((line) => `        ${line}`)]
      : []),
    "    end",
    ...done.map(
      (mark) =>
        `    if (${index} >= ${perStart}${hold ? ` && !${hold}` : ""}) ${mark} <= 1;`
    ),
    "end",
  ]
    .map((line) => `    ${line}`)
    .join("\n")
}
