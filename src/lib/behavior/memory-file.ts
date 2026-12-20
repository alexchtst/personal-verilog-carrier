// What is in a .mem file: every word with its address. Shared by the app and
// server/behavior.ts.

import type { Output } from "./trigger.ts"

export function readMemory(text: string) {
  const words: string[] = []
  let address = 0
  const code = text.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, " ")
  for (const item of code.split(/\s+/)) {
    if (!item) continue
    if (item.startsWith("@")) {
      address = parseInt(item.slice(1), 16)
      // Far more than any memory of the app.
      if (!(address < 1 << 20)) throw new Error(`${item} isn't an address.`)
      continue
    }
    const word = item.replaceAll("_", "").toLowerCase()
    if (!/^[0-9a-fxz]+$/.test(word)) {
      throw new Error(`"${item.slice(0, 40)}" isn't a word of a .mem file.`)
    }
    words[address++] = word
  }
  if (!words.length) throw new Error("There are no words in this file.")
  const longest = words.reduce((most, word) => Math.max(most, word.length), 0)
  const canBeBinary = words.every((word) => /^[01xz]+$/.test(word))
  return {
    words,
    canBeBinary,
    // "00" and "01" can be both, then it's a short hexadecimal word.
    radix: canBeBinary && longest > 2 ? "binary" : "hex",
  } as const
}
export type MemoryFile = ReturnType<typeof readMemory>

// The widest word, in bits.
export function bitsOf({ words }: MemoryFile, radix: "hex" | "binary") {
  let most = 1
  for (const word of words) {
    const digits = word?.replace(/^0+(?=.)/, "")
    if (!digits) continue
    const first = /[xz]/.test(digits[0])
      ? 1
      : parseInt(digits[0], 16).toString(2).length
    const bits =
      radix === "binary" ? digits.length : (digits.length - 1) * 4 + first
    most = Math.max(most, bits)
  }
  return most
}

// What a stimulus keeps of a file.
export function memoryFacts(text: string, radix?: "hex" | "binary") {
  const found = readMemory(text)
  const used = radix === "binary" && !found.canBeBinary ? "hex" : radix
  return {
    radix: used ?? found.radix,
    size: found.words.length,
    bits: bitsOf(found, used ?? found.radix),
  }
}

// The files can have other words by now than when they were chosen.
export async function readMemories(
  outputs: Output[],
  read: (file: string) => Promise<string>
): Promise<Output[]> {
  return Promise.all(
    outputs.map(async (output) => {
      const { drive } = output
      if (drive.kind !== "memory" || !drive.file) return output
      try {
        const facts = memoryFacts(await read(drive.file), drive.radix)
        return { ...output, drive: { ...drive, ...facts } }
      } catch {
        return { ...output, drive: { ...drive, size: 0 } }
      }
    })
  )
}
