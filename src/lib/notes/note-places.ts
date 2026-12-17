// Shared by the app and the local file server. Where a line note belongs in a
// file, also after the file was changed by something else.

export const noteKinds = ["info", "note", "warning", "important"] as const
export type NoteKind = (typeof noteKinds)[number]

export const kindNames: Record<NoteKind, string> = {
  info: "Info",
  note: "Note",
  warning: "Warning",
  important: "Important",
}

// Notes had a color before they had a kind. Yellow was what every note started
// with, so it doesn't say more than that it's a note.
export const kindOfColor: Record<string, NoteKind | undefined> = {
  yellow: "note",
  green: "note",
  blue: "info",
  pink: "important",
}

// The lines a note is about, and what they contain. Empty lines are left out and
// spaces don't count, so that formatting a file doesn't lose its notes.
export type NotePlace = {
  from: number // the first line is 1
  to: number
  code: string[]
  before: string // the line above, "" at the start of the file
  after: string
}

export type LineNote = NotePlace & {
  id: string
  text: string
  kind: NoteKind
  createdAt: string
  updatedAt: string
}

// The lines of a file that aren't empty.
export type FilledLine = { number: number; text: string }

export function filledLines(lines: string[]): FilledLine[] {
  return lines.flatMap((line, index) => {
    const text = line.trim().replace(/\s+/g, " ")
    return text ? [{ number: index + 1, text }] : []
  })
}

// Without any code on the given lines, the note goes to the code below them.
export function placeOf(
  filled: FilledLine[],
  from: number,
  to: number
): NotePlace | undefined {
  let start = filled.findIndex(({ number }) => number >= from)
  if (start === -1) start = filled.length - 1
  if (start === -1) return
  let end = start
  while (filled[end + 1]?.number <= to) end++
  return {
    from: filled[start].number,
    to: filled[end].number,
    code: filled.slice(start, end + 1).map(({ text }) => text),
    before: filled[start - 1]?.text ?? "",
    after: filled[end + 1]?.text ?? "",
  }
}

// Finds the lines of a note again. `exactOnly` refuses lines that changed.
export function findPlace(
  { from, code, before, after }: NotePlace,
  filled: FilledLine[],
  exactOnly = false
): { from: number; to: number } | undefined {
  const count = code.length
  // How many of the two lines around it are still the same.
  const around = (start: number, end: number) =>
    Number((filled[start - 1]?.text ?? "") === before) +
    Number((filled[end + 1]?.text ?? "") === after)
  const lines = (start: number, end: number) => ({
    from: filled[start].number,
    to: filled[end].number,
  })
  const nearest = <T extends { start: number; score: number }>(found: T[]) =>
    found.sort(
      (a, b) =>
        b.score - a.score ||
        Math.abs(filled[a.start].number - from) -
          Math.abs(filled[b.start].number - from)
    )[0]

  const same: { start: number; score: number }[] = []
  for (let start = 0; start + count <= filled.length; start++) {
    if (code.every((text, index) => filled[start + index].text === text)) {
      same.push({ start, score: around(start, start + count - 1) })
    }
  }
  const best = nearest(same)
  if (best) {
    // An "end" somewhere else is most likely another one.
    const isClear = same.length === 1 && /(\w\W*){6}/.test(code.join(""))
    if (best.score || isClear || filled[best.start].number === from) {
      return lines(best.start, best.start + count - 1)
    }
  }
  if (exactOnly) return

  // The code itself changed, but not the lines around it.
  const between: number[] = []
  for (let start = 0; start + count <= filled.length; start++) {
    if (around(start, start + count - 1) === 2) between.push(start)
  }
  if (between.length === 1) return lines(between[0], between[0] + count - 1)

  // Something in the middle of it changed.
  if (count === 1) return
  const blocks: { start: number; end: number; score: number }[] = []
  for (let start = 0; start < filled.length; start++) {
    if (filled[start].text !== code[0]) continue
    const last = Math.min(start + 2 * count + 10, filled.length - 1)
    for (let end = start + 1; end <= last; end++) {
      if (filled[end].text !== code[count - 1]) continue
      const score = around(start, end)
      if (score) blocks.push({ start, end, score })
    }
  }
  const block = nearest(blocks)
  return block && lines(block.start, block.end)
}
