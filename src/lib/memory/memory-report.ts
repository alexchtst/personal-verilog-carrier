import type { Memory, Pattern } from "@/lib/memory/memory-patterns"

const MAX_ROWS = 1024

function codeBlock(language: string, text: string) {
  return ["```" + language, text, "```"].join("\n")
}

function row(cells: (string | number | bigint)[]) {
  return `| ${cells.join(" | ")} |`
}

// The .md file next to a .mem file, to compare a simulation with.
export function createReport(
  memPath: string,
  pattern: Pattern,
  values: Record<string, string>,
  memory: Memory
) {
  const { width, depth, radix, note } = memory
  const words = memory.words()
  let lowest = words[0]
  let highest = words[0]
  for (const word of words) {
    if (word < lowest) lowest = word
    if (word > highest) highest = word
  }
  const hexDigits = Math.ceil(width / 4)
  const hex = (word: bigint) =>
    word.toString(16).toUpperCase().padStart(hexDigits, "0")

  const settings = pattern.fields.map(({ key, label, options }) => {
    const value = values[key].trim()
    const chosen = options?.find((option) => option.value === value)
    if (chosen) return `- ${label}: ${chosen.label}`
    return value.includes("\n")
      ? `- ${label}:\n\n${codeBlock("text", value)}\n`
      : `- ${label}: \`${value}\``
  })

  const header = ["Address", "Hex"]
  if (radix === "binary") header.push("Binary")
  header.push("Decimal")
  if (note) header.push("Meaning")
  const rows = words.slice(0, MAX_ROWS).map((word, address) => {
    const cells: (string | number | bigint)[] = [address, hex(word)]
    if (radix === "binary") cells.push(memory.format(word))
    cells.push(word)
    if (note) cells.push(note(address))
    return row(cells)
  })

  return `# ${memPath}

${pattern.name}: ${pattern.description}

Report made on ${new Date().toLocaleString("sv-SE")}.

## Settings

${settings.join("\n")}
- Width: ${width} bits
- Depth: ${depth} words
- Written as: ${radix === "hex" ? "hexadecimal" : "binary"}

## Summary

- Lowest value: ${hex(lowest)} (${lowest})
- Highest value: ${hex(highest)} (${highest})
- Different values: ${new Set(words).size}

## Use it in Verilog

${codeBlock("verilog", memory.usage(memPath))}

## Contents

${depth > MAX_ROWS ? `The first ${MAX_ROWS} of ${depth} words. The summary covers all of them.\n\n` : ""}${row(header)}
${row(header.map(() => "---"))}
${rows.join("\n")}
`
}
