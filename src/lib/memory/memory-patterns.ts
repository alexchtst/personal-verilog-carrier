import { ListOrderedIcon, VariableIcon, type LucideIcon } from "lucide-react"

import { compileFormula, toWhole } from "@/lib/memory/formula"
import { errorMessage } from "@/lib/project/files-api"

// The memory generator's patterns. To add one, add it to a category below: the
// sidebar, the form, the preview and the .mem file all follow from it.

export type MemorySize = { width: number; depth: number }
type Values = Record<string, string>
type Field = {
  key: string
  label: string
  default: string
  hint?: string
  options?: { value: string; label: string }[] // a select instead of an input
  multiline?: boolean
}
export type Pattern = {
  id: string // also the URL and the default file name
  name: string
  description: string
  fields: Field[]
  // Reads the form. Both this and `word` can throw an Error meant for the user.
  create: (
    values: Values,
    size: MemorySize & { mask: bigint }
  ) => {
    word: (address: number) => bigint // must fit in the width
    note?: (address: number) => string // explains the word in the preview
  }
}
type Category = {
  id: string
  name: string
  icon: LucideIcon
  patterns: Pattern[]
}

const MAX_WIDTH = 128
const MAX_DEPTH = 65536
const MAX_VALUE_WIDTH = 1024

function parseNumber(label: string, text: string) {
  const value = text.trim().replaceAll("_", "")
  if (!/^(\d+|0x[0-9a-f]+|0b[01]+)$/i.test(value)) {
    throw new Error(`${label} must be a number, e.g. 10, 0xFF or 0b1010.`)
  }
  return BigInt(value)
}

function parseWord(label: string, text: string, size: MemorySize) {
  const value = parseNumber(label, text)
  if (value >> BigInt(size.width)) {
    throw new Error(
      `${label}: ${text.trim()} doesn't fit in ${size.width} bits.`
    )
  }
  return value
}

function parseSize(label: string, text: string, max: number) {
  const value = /^\d+$/.test(text.trim()) ? Number(text) : 0
  if (value < 1 || value > max) {
    throw new Error(`${label} must be a whole number from 1 to ${max}.`)
  }
  return value
}

// A well mixed 64-bit number for every input (the splitmix64 generator).
function mix64(input: bigint) {
  let x = BigInt.asUintN(64, input + 0x9e3779b97f4a7c15n)
  x = BigInt.asUintN(64, (x ^ (x >> 30n)) * 0xbf58476d1ce4e5b9n)
  x = BigInt.asUintN(64, (x ^ (x >> 27n)) * 0x94d049bb133111ebn)
  return x ^ (x >> 31n)
}

// Items separated by commas or new lines.
function parseItems(label: string, text: string) {
  const items = text
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
  if (!items.length) throw new Error(`${label} can't be empty.`)
  return items
}

const enumPattern: Pattern = {
  id: "enum",
  name: "Pattern Enum",
  description:
    "Give values a name, then fill the memory with a pattern of names.",
  fields: [
    {
      key: "members",
      label: "Enum",
      default: "IDLE = 0\nLOAD = 1\nRUN = 2\nDONE = 3",
      multiline: true,
      hint: "One name per line. Without a value it gets the next number.",
    },
    {
      key: "order",
      label: "Pattern",
      default: "IDLE, LOAD, RUN*2, DONE",
      multiline: true,
      hint: "Repeated until the memory is full. RUN*2 is the same as RUN, RUN.",
    },
  ],
  create: (values, size) => {
    const members = new Map<string, bigint>()
    let next = 0n
    for (const item of parseItems("Enum", values.members)) {
      const match = /^([a-z_]\w*)\s*(?:=\s*(.+))?$/i.exec(item)
      if (!match)
        throw new Error(`Enum: can't read "${item}". Use NAME = value.`)
      const [, name, text] = match
      if (members.has(name)) throw new Error(`Enum: ${name} is there twice.`)
      const value = parseWord(`Enum ${name}`, text ?? String(next), size)
      members.set(name, value)
      next = value + 1n
    }

    const order: string[] = []
    for (const item of parseItems("Pattern", values.order)) {
      const match = /^(\w+)\s*(?:\*\s*(\d+))?$/.exec(item)
      if (!match) {
        throw new Error(`Pattern: can't read "${item}". Use NAME or NAME*3.`)
      }
      const [, name, count = "1"] = match
      if (!members.has(name))
        throw new Error(`Pattern: ${name} isn't in the enum.`)
      // More than the depth is never reached.
      const times = Math.min(Number(count), size.depth)
      for (let n = 0; n < times; n++) order.push(name)
    }
    if (!order.length) throw new Error("Pattern can't be empty.")

    const nameAt = (address: number) => order[address % order.length]
    return { word: (address) => members.get(nameAt(address))!, note: nameAt }
  },
}

const fixedValuePattern: Pattern = {
  id: "fixed_value",
  name: "Fixed Value at Position",
  description: "Put values at the addresses you choose.",
  fields: [
    {
      key: "positions",
      label: "Values",
      default: "0 = 0x12\n5 = 0xAB\n16-19 = 0xFF",
      multiline: true,
      hint: "One address = value per line. Addresses start at 0, and 16-19 is a range. A later line wins.",
    },
    { key: "fill", label: "Everywhere else", default: "0" },
  ],
  create: (values, size) => {
    const fill = parseWord("Everywhere else", values.fill, size)
    const words = new Map<number, bigint>()
    for (const item of parseItems("Values", values.positions)) {
      const match = /^(\w+)\s*(?:-\s*(\w+))?\s*=\s*(.+)$/.exec(item)
      if (!match) {
        throw new Error(`Values: can't read "${item}". Use address = value.`)
      }
      const first = parseNumber("Values: the address", match[1])
      const last = match[2]
        ? parseNumber("Values: the address", match[2])
        : first
      if (last < first) throw new Error(`Values: "${item}" goes backwards.`)
      if (last >= BigInt(size.depth)) {
        throw new Error(
          `Values: address ${last} doesn't exist, the last one is ${size.depth - 1}.`
        )
      }
      const value = parseWord("Values", match[3], size)
      for (let address = Number(first); address <= Number(last); address++) {
        words.set(address, value)
      }
    }
    return {
      word: (address) => words.get(address) ?? fill,
      note: (address) => (words.has(address) ? "placed" : ""),
    }
  },
}

const counterPattern: Pattern = {
  id: "counter",
  name: "Counter Value",
  description:
    "Counts up from a start value. With 0 and 1 every word holds its own address.",
  fields: [
    { key: "start", label: "Start", default: "0" },
    {
      key: "step",
      label: "Step",
      default: "1",
      hint: "Starts over when the value no longer fits.",
    },
  ],
  create: (values, { mask }) => {
    const start = parseNumber("Start", values.start)
    const step = parseNumber("Step", values.step)
    return { word: (address) => (start + step * BigInt(address)) & mask }
  },
}

const functionalPattern: Pattern = {
  id: "functional",
  name: "Functional",
  description: "Calculate every word from its address with a formula.",
  fields: [
    {
      key: "formula",
      label: "Formula, with i as the address",
      default: "round((2 ** (width - 1) - 1) * sin(2 * pi * i / depth))",
      multiline: true,
      hint: "You can use i, width, depth, pi, + - * / % ** & | ^ ~ << >>, comparisons with ? : and sin, cos, sqrt, abs, min, max, floor, round. Decimals are rounded down, negative numbers become two's complement, and bits that don't fit are cut off.",
    },
  ],
  create: (values, { width, depth, mask }) => {
    if (!values.formula.trim()) throw new Error("Formula can't be empty.")
    let formula: ReturnType<typeof compileFormula>
    try {
      formula = compileFormula(values.formula, ["i", "width", "depth"])
    } catch (reason) {
      throw new Error(`Formula: ${errorMessage(reason)}.`, { cause: reason })
    }
    const size = { width: BigInt(width), depth: BigInt(depth) }
    return {
      word: (address) => {
        try {
          return toWhole(formula({ ...size, i: BigInt(address) })) & mask
        } catch (reason) {
          throw new Error(
            `Formula: ${errorMessage(reason)} at address ${address}.`,
            { cause: reason }
          )
        }
      },
    }
  },
}

const partialPattern: Pattern = {
  id: "partial",
  name: "Partial",
  description:
    "Split wide values over several words, e.g. 32-bit values in a 16-bit memory.",
  fields: [
    {
      key: "valueWidth",
      label: "Value width (bits)",
      default: "32",
      hint: "Each value takes as many words as it needs at the memory's width.",
    },
    {
      key: "values",
      label: "Values",
      default: "0x12345678\n0xDEADBEEF",
      multiline: true,
      hint: "Separate them with commas or new lines.",
    },
    {
      key: "order",
      label: "Order",
      default: "low",
      options: [
        { value: "low", label: "Lowest bits first" },
        { value: "high", label: "Highest bits first" },
      ],
    },
    {
      key: "rest",
      label: "After the last value",
      default: "zero",
      options: [
        { value: "zero", label: "Fill with 0" },
        { value: "repeat", label: "Start over with the first value" },
      ],
    },
  ],
  create: (values, { width, depth, mask }) => {
    const valueWidth = parseSize(
      "Value width",
      values.valueWidth,
      MAX_VALUE_WIDTH
    )
    const items = parseItems("Values", values.values).map((item) =>
      parseWord("Values", item, { width: valueWidth, depth })
    )
    const parts = Math.ceil(valueWidth / width)
    const needed = items.length * parts
    if (needed > depth) {
      throw new Error(
        `The values need ${needed} words, but the depth is ${depth}.`
      )
    }

    // Which value an address belongs to, and the lowest bit of its part.
    function locate(address: number) {
      if (address >= needed && values.rest === "zero") return
      const index = Math.floor(address / parts) % items.length
      const part = address % parts
      const low = (values.order === "low" ? part : parts - 1 - part) * width
      return { index, low }
    }
    return {
      word: (address) => {
        const place = locate(address)
        return place ? (items[place.index] >> BigInt(place.low)) & mask : 0n
      },
      note: (address) => {
        const place = locate(address)
        if (!place) return ""
        const high = Math.min(place.low + width, valueWidth) - 1
        return `value ${place.index} [${high}:${place.low}]`
      },
    }
  },
}

const randomPattern: Pattern = {
  id: "random",
  name: "Random",
  description: "Random words. The same seed always gives the same file.",
  fields: [{ key: "seed", label: "Seed", default: "1" }],
  create: (values, { mask }) => {
    const base = mix64(parseNumber("Seed", values.seed))
    return {
      word: (address) => {
        const input = base + 2n * BigInt(address)
        return ((mix64(input + 1n) << 64n) | mix64(input)) & mask
      },
    }
  },
}

export const categories: Category[] = [
  {
    id: "basic",
    name: "Basic",
    icon: ListOrderedIcon,
    patterns: [enumPattern, fixedValuePattern, counterPattern],
  },
  {
    id: "value",
    name: "Value",
    icon: VariableIcon,
    patterns: [functionalPattern, partialPattern, randomPattern],
  },
]

export const defaultPattern = categories[0].patterns[0]

export function findPattern(id?: string) {
  for (const category of categories) {
    const pattern = category.patterns.find((item) => item.id === id)
    if (pattern) return { category, pattern }
  }
}

export function defaultValues(pattern: Pattern): Values {
  return Object.fromEntries(
    pattern.fields.map((field) => [field.key, field.default])
  )
}

export type Radix = "hex" | "binary"

// Everything the page needs for a filled in form. Throws an Error for the user.
export function createMemory(
  pattern: Pattern,
  values: Values,
  widthText: string,
  depthText: string,
  radix: Radix
) {
  const width = parseSize("Width", widthText, MAX_WIDTH)
  const depth = parseSize("Depth", depthText, MAX_DEPTH)
  const mask = (1n << BigInt(width)) - 1n
  const { word, note } = pattern.create(values, { width, depth, mask })
  const digits = radix === "hex" ? Math.ceil(width / 4) : width

  // The first `count` words.
  const words = (count = depth) =>
    Array.from({ length: Math.min(count, depth) }, (_, address) =>
      word(address)
    )
  // A word as it appears in the .mem file.
  const format = (value: bigint) =>
    value
      .toString(radix === "hex" ? 16 : 2)
      .toUpperCase()
      .padStart(digits, "0")
  const usage = (path: string) =>
    `reg [${width - 1}:0] mem [0:${depth - 1}];\n` +
    `initial $readmem${radix === "hex" ? "h" : "b"}("${path}", mem);`

  return { width, depth, radix, words, format, usage, note }
}
export type Memory = ReturnType<typeof createMemory>
