// Finds the word that opens a block, such as the begin of an end. Comments and
// strings don't count.

const OPENERS: Record<string, string[]> = {
  end: ["begin"],
  endcase: ["case", "casex", "casez"],
  endmodule: ["module", "macromodule"],
  endfunction: ["function"],
  endtask: ["task"],
  endgenerate: ["generate"],
  join: ["fork"],
}

export const CLOSERS = Object.keys(OPENERS)

// The same text with comments and strings as spaces, so the places stay.
export function codeOf(text: string) {
  return text.replace(
    /\/\/[^\n]*|\/\*[\s\S]*?(\*\/|$)|"(?:\\.|[^"\\\n])*"?/g,
    (part) => part.replace(/[^\n]/g, " ")
  )
}

// Where the word that ends at `end` is opened. Nothing when it isn't code, and
// `false` when nothing opens it.
export function openerOf(text: string, end: number, word: string) {
  const openers = OPENERS[word]
  const start = end - word.length
  const code = codeOf(text.slice(0, end))
  if (!openers || code.slice(start, end) !== word) return
  const pattern = new RegExp(
    `(?<![\\w$])(${[...openers, word].join("|")})(?![\\w$])`,
    "g"
  )
  const found = [...code.slice(0, start).matchAll(pattern)]
  let depth = 0
  for (let index = found.length - 1; index >= 0; index--) {
    const { 0: match, index: at } = found[index]
    if (match === word) depth++
    else if (depth === 0) return { from: at, to: at + match.length }
    else depth--
  }
  return false
}
