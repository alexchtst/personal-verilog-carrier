import { execFile } from "node:child_process"
import { promises as fs } from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"

import {
  filledLines,
  findPlace,
  kindNames,
  type LineNote,
  type NoteKind,
} from "../src/lib/notes/note-places.ts"
import { listNotes } from "./notes.ts"
import { UserError, regularFile, resolveInRoot, timeName } from "./shared.ts"

// The line notes as something to read without the app: NOTES/README.md, and the same
// as a PDF. Both are made again from the notes every time.

const FOLDER = "NOTES"
const MARK = "<!-- Made from the line notes. It's replaced every time. -->"
const MAX_LINES = 30 // of code under a note

type Item = {
  note: LineNote
  lines?: { from: number; to: number } // not when the code is gone
  code: string[]
}
type Section = { file: string; title: string; items: Item[] }

// "    if (a)" and "        b;" as "if (a)" and "    b;".
function withoutIndent(lines: string[]) {
  const indents = lines
    .filter((line) => line.trim())
    .map((line) => line.search(/\S/))
  return lines.map((line) => line.slice(Math.min(...indents)).trimEnd())
}

async function readSections(root: string) {
  const { files, unreadable } = await listNotes(root)
  if (unreadable.length) {
    throw new UserError(`Couldn't read the notes in ${unreadable.join(", ")}.`)
  }
  const sections: Section[] = []
  for (const file of Object.keys(files).sort()) {
    if (!files[file].length) continue
    const text = await fs
      .readFile(path.join(root, file), "utf8")
      .catch(() => undefined)
    const lines = text?.split(/\r?\n/) ?? []
    const filled = filledLines(lines)
    const items = files[file].map((note): Item => {
      const place = findPlace(note, filled)
      const code = place
        ? withoutIndent(lines.slice(place.from - 1, place.to))
        : note.code
      return { note, lines: place, code }
    })
    items.sort((a, b) => (a.lines?.from ?? 0) - (b.lines?.from ?? 0))
    const title = path.posix.basename(file).replace(/\.s?vh?$/i, "")
    sections.push({ file, title, items })
  }
  return sections
}

const linesText = ({ lines }: Item) =>
  !lines
    ? "not in the code anymore"
    : lines.from === lines.to
      ? `line ${lines.from}`
      : `lines ${lines.from}–${lines.to}`

function shortCode({ code }: Item) {
  if (code.length <= MAX_LINES) return code.join("\n")
  const rest = code.length - MAX_LINES
  return [...code.slice(0, MAX_LINES), `// and ${rest} more lines`].join("\n")
}

const isUrgent = ({ note: { kind } }: Item) =>
  kind === "warning" || kind === "important"

function introOf(sections: Section[]) {
  const count = sections.reduce((sum, { items }) => sum + items.length, 0)
  const many = (number: number, word: string) =>
    `${number} ${word}${number === 1 ? "" : "s"}`
  return `${many(count, "note")} in ${many(sections.length, "file")}, ${timeName(new Date()).slice(0, 10)}.`
}

// Important ones first, then the warnings.
const urgentIn = (sections: Section[]) =>
  sections
    .flatMap((section) =>
      section.items.filter(isUrgent).map((item) => ({ section, item }))
    )
    .sort(
      (a, b) =>
        Number(b.item.note.kind === "important") -
        Number(a.item.note.kind === "important")
    )

// --- Markdown ---

function markdownOf(name: string, sections: Section[]) {
  // Two files can have the same name.
  const titles = sections.map(({ title }) => title)
  const anchors = titles.map((title, index) => {
    const before = titles.slice(0, index).filter((other) => other === title)
    const base = title.toLowerCase()
    return before.length ? `${base}-${before.length}` : base
  })
  const linkTo = (section: Section, item: Item) => {
    const { lines } = item
    if (!lines) return linesText(item)
    const anchor =
      lines.from === lines.to
        ? `#L${lines.from}`
        : `#L${lines.from}-L${lines.to}`
    return `[${linesText(item)}](../${encodeURI(section.file)}${anchor})`
  }
  // Only what would change the layout: a note is text, not Markdown.
  const escape = (text: string) =>
    text
      .replace(/[\\`*<[\]]|(?<!\w)_|_(?!\w)/g, "\\$&")
      .replace(/^(\s*)([#>+-]|\d+[.)])(?=\s)/gm, "$1\\$2")
      .replace(/\n/g, "  \n")
  const urgent = urgentIn(sections)
  const parts = [
    MARK,
    `# ${name}: notes`,
    introOf(sections),
    ...(urgent.length
      ? [
          "## Read first",
          urgent
            .map(
              ({ section, item }) =>
                `- **${kindNames[item.note.kind]}**, ${section.title}: ${escape(item.note.text).replace(/\s*\n/g, " ")} (${linkTo(section, item)})`
            )
            .join("\n"),
        ]
      : []),
    "## Files",
    sections
      .map(
        ({ title, items }, index) =>
          `- [${title}](#${anchors[index]}) (${items.length})`
      )
      .join("\n"),
  ]
  for (const section of sections) {
    parts.push(`## ${section.title}`, `\`${section.file}\``)
    for (const item of section.items) {
      // Code can have ``` in a comment.
      const fence = item.code.some((line) => line.includes("```"))
        ? "~~~"
        : "```"
      parts.push(
        `**${kindNames[item.note.kind]}**, ${linkTo(section, item)}`,
        escape(item.note.text),
        `${fence}verilog\n${shortCode(item)}\n${fence}`
      )
    }
  }
  return parts.join("\n\n") + "\n"
}

// --- PDF ---

const colors: Record<NoteKind, string> = {
  info: "#0369a1",
  note: "#525252",
  warning: "#b45309",
  important: "#b91c1c",
}

function htmlOf(name: string, sections: Section[]) {
  const escape = (text: string) =>
    text
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;")
  const label = ({ note }: Item) =>
    `<b style="color:${colors[note.kind]}">${kindNames[note.kind]}</b>`
  const urgent = urgentIn(sections)
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${escape(name)}: notes</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  body { font: 10pt/1.5 system-ui, sans-serif; color: #171717; margin: 0; }
  h1 { font-size: 20pt; margin: 0 0 2mm; }
  h2 { font-size: 13pt; margin: 9mm 0 0; break-after: avoid; }
  p { margin: 0; }
  a { color: inherit; text-decoration: none; }
  ul { margin: 2mm 0 0; padding-left: 5mm; }
  li { margin-bottom: 1mm; }
  .files { columns: 2; }
  .muted { color: #737373; }
  .path { font: 8.5pt ui-monospace, monospace; color: #737373; break-after: avoid; }
  .note { margin-top: 4mm; padding-left: 3mm; border-left: 2px solid; break-inside: avoid; }
  .text { color: #171717; white-space: pre-wrap; overflow-wrap: anywhere; }
  pre { margin: 1.5mm 0 0; padding: 2mm 3mm; background: #f5f5f5; color: #171717;
    font: 8pt/1.45 ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
</head>
<body>
<h1>${escape(name)}: notes</h1>
<p class="muted">${introOf(sections)}</p>
${
  urgent.length
    ? `<h2>Read first</h2>
<ul>
${urgent
  .map(
    ({ section, item }) =>
      `<li>${label(item)}, <a href="#s${sections.indexOf(section)}">${escape(section.title)}</a> ${linesText(item)}: ${escape(item.note.text)}</li>`
  )
  .join("\n")}
</ul>`
    : ""
}
<h2>Files</h2>
<ul class="files">
${sections
  .map(
    ({ title, items }, index) =>
      `<li><a href="#s${index}">${escape(title)}</a> <span class="muted">${items.length}</span></li>`
  )
  .join("\n")}
</ul>
${sections
  .map(
    ({ title, file, items }, index) => `<h2 id="s${index}">${escape(title)}</h2>
<p class="path">${escape(file)}</p>
${items
  .map(
    (item) => `<div class="note" style="border-color:${colors[item.note.kind]}">
<p>${label(item)} <span class="muted">${linesText(item)}</span></p>
<p class="text">${escape(item.note.text)}</p>
<pre>${escape(shortCode(item))}</pre>
</div>`
  )
  .join("\n")}`
  )
  .join("\n")}
</body>
</html>
`
}

const browsers = [
  "google-chrome",
  "google-chrome-stable",
  "chromium",
  "chromium-browser",
  "microsoft-edge",
]

// Chrome prints the page. False when there is no such browser.
async function printPdf(html: string, target: string) {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "notes-"))
  const page = path.join(temporary, "notes.html")
  const result = path.join(temporary, "notes.pdf")
  try {
    await fs.writeFile(page, html)
    for (const browser of browsers) {
      const args = [
        "--headless",
        "--disable-gpu",
        "--no-first-run",
        // Doesn't touch the browser that is open.
        `--user-data-dir=${path.join(temporary, "profile")}`,
        "--no-pdf-header-footer",
        `--print-to-pdf=${result}`,
        pathToFileURL(page).href,
      ]
      const isInstalled = await new Promise((resolve) =>
        execFile(browser, args, { timeout: 60_000 }, (error) =>
          resolve(error?.code !== "ENOENT")
        )
      )
      if (!isInstalled) continue
      if (!(await fs.stat(result).catch(() => null))) {
        throw new UserError(`${browser} couldn't make the PDF.`)
      }
      await fs.copyFile(result, target)
      return true
    }
    return false
  } finally {
    await fs.rm(temporary, { recursive: true, force: true, maxRetries: 5 })
  }
}

export async function exportNotes(root: string) {
  const sections = await readSections(root)
  if (!sections.length) throw new UserError("There are no notes yet.")
  const readme = await resolveInRoot(root, `${FOLDER}/README.md`)
  const pdf = await resolveInRoot(root, `${FOLDER}/NOTES.pdf`)
  await regularFile(pdf.target, pdf.relative)
  if (await regularFile(readme.target, readme.relative)) {
    const current = await fs.readFile(readme.target, "utf8")
    if (!current.startsWith(MARK)) {
      throw new UserError(
        `${readme.relative} isn't made here. Give it another name first.`
      )
    }
  }
  const name = path.basename(root)
  await fs.mkdir(path.dirname(readme.target), { recursive: true })
  await fs.writeFile(readme.target, markdownOf(name, sections))
  const hasPdf = await printPdf(htmlOf(name, sections), pdf.target)
  return { folder: path.dirname(readme.target), hasPdf }
}
