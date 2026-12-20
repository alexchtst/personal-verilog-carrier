import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
} from "@codemirror/state"
import { matchBrackets } from "@codemirror/language"
import { showBanner, type Tone } from "@/lib/banner"
import { CLOSERS, openerOf } from "@/lib/project/block-pairs"
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view"

// What typing looks like in Brainrot Mode (the class "glow"):
// - every new letter flashes with light and fades, the cursor leaves a trail,
// - the text of a line that is finished with ";" glows more and more until it
//   booms, then goes back,
// - a range such as [7:0] or [0:255] shows its size in the middle of the editor,
//   and so do the kinds of always blocks and procedural assignments,
// - deleted lines glitch away,
// - a combo counts the letters typed without a pause,
// - an end lights up the way to its begin; when nothing opens it, or a bracket
//   doesn't close anything, the line glitches red.
// The looks are in index.css, which only shows them in Brainrot Mode.

// ms, as long as the animations in index.css
const FLASH = 450
const CHARGE = 1000
const ERROR = 600

const isOn = (name: string) =>
  document.documentElement.classList.contains(name) &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches

type Lit = {
  kind: "letters" | "line" | "error"
  from: number
  to: number
  time: number
}

const clear = StateEffect.define<null>()
// A line with a mistake, by its position.
const markError = StateEffect.define<number>()

const DURATIONS = { letters: FLASH, line: CHARGE, error: ERROR }
const CLASSES = { letters: "cm-typed", line: "cm-charged", error: "cm-error" }

// The text of a line, from its first letter.
function textOf(state: EditorState, position: number) {
  const line = state.doc.lineAt(position)
  const from = line.from + (/^\s*/.exec(line.text)?.[0].length ?? 0)
  return { from, to: line.to }
}

// The text in front of the cursor.
function before(state: EditorState, head: number) {
  const line = state.doc.lineAt(head)
  return state.sliceDoc(line.from, head)
}

// What just lit up. Each keeps its age in the animation, also when its line is
// drawn again because of the next letter.
const lit = StateField.define<Lit[]>({
  create: () => [],
  update(items, transaction) {
    const now = performance.now()
    const { changes } = transaction
    let next = items
      .filter(({ kind, time }) => now - time < DURATIONS[kind])
      .map((item) => ({
        ...item,
        from: changes.mapPos(item.from, 1),
        to: changes.mapPos(item.to, -1),
      }))
      .filter(({ from, to }) => to > from)
    if (transaction.isUserEvent("input.type")) {
      changes.iterChangedRanges((_, __, from, to) => {
        if (to > from)
          next = [...next, { kind: "letters", from, to, time: now }]
      })
      const { state } = transaction
      const head = state.selection.main.head
      const typed = before(state, head)
      if (changes.length && typed.endsWith(";")) {
        const { from, to } = textOf(state, head)
        next = [
          ...next.filter((item) => item.kind !== "line" || item.from !== from),
          { kind: "line", from, to, time: now },
        ]
      }
      // A bracket that doesn't close anything.
      if (changes.length && /[)\]}]$/.test(typed)) {
        const match = matchBrackets(state, head, -1)
        if (!match?.matched) {
          next = [...next, { kind: "error", ...textOf(state, head), time: now }]
        }
      }
    }
    for (const effect of transaction.effects) {
      if (effect.is(markError)) {
        const at = Math.min(effect.value, transaction.state.doc.length)
        next = [
          ...next,
          { kind: "error", ...textOf(transaction.state, at), time: now },
        ]
      }
    }
    return next.length || items.length ? next : items
  },
  provide: (field) =>
    EditorView.decorations.compute([field], (state) => {
      const now = performance.now()
      const ranges = state.field(field).map(({ kind, from, to, time }) => {
        const attributes = {
          style: `animation-delay: -${Math.round(now - time)}ms`,
        }
        return Decoration.mark({ class: CLASSES[kind], attributes }).range(
          from,
          to
        )
      })
      return Decoration.set(ranges, true)
    }),
})

const integer = (text: string) =>
  /^\d+$/.test(text) ? Number(text) : undefined

// "8 bit" for [7:0], "256 data" for [0:255], "WIDTH bit" for [WIDTH-1:0].
export function sizeOf(range: string) {
  const match = /\[\s*([^[\]:]+?)\s*:\s*([^[\]:]+?)\s*\]$/.exec(range)
  if (!match) return
  const [, left, right] = match
  const [high, low] = [integer(left), integer(right)]
  if (high !== undefined && low !== undefined) {
    const size = Math.abs(high - low) + 1
    return `${size} ${high >= low ? "bit" : "data"}`
  }
  // The other side is a parameter.
  const count = (side: string) =>
    /^(.+?)\s*-\s*1$/.exec(side)?.[1] ?? `${side}+1`
  const size =
    low === 0
      ? `${count(left)} bit`
      : high === 0
        ? `${count(right)} data`
        : undefined
  return size && size.length <= 28 ? size : undefined
}

type Banner = { title: string; detail: string; tone: Tone }

// What the text in front of the cursor shows in the middle of the editor.
export function bannerOf(text: string): Banner | undefined {
  if (text.endsWith("]")) {
    const size = sizeOf(text)
    const range = /\[[^[\]]*\]$/.exec(text)?.[0]
    if (size && range) return { title: size, detail: range, tone: "blue" }
  }
  if (/\balways\s*@\s*\(?\s*\*$/.test(text)) {
    return {
      title: "Combinational Block",
      detail: "always @(*)",
      tone: "cyan",
    }
  }
  const edge = /\balways\s*@\s*\(.*\b(posedge|negedge)$/.exec(text)
  if (edge) {
    return {
      title: "Procedural Block",
      detail: `always @(${edge[1]} …)`,
      tone: "magenta",
    }
  }
  // A register gets its value at the clock edge: reg <= value;
  const assignment =
    /^\s*([A-Za-z_][\w.]*(?:\s*\[[^\]]*\])*)\s*<=\s*[^;]+;$/.exec(text)
  if (assignment) {
    return {
      title: "Procedural Assignment",
      detail: `${assignment[1]} <= …`,
      tone: "yellow",
    }
  }
}

// The lines that a deletion removed entirely, with where the first one starts.
type Deleted = { at: number; text: string }

function deletedLines(update: ViewUpdate) {
  const found: Deleted[] = []
  for (const transaction of update.transactions) {
    if (!transaction.isUserEvent("delete")) continue
    const { doc } = transaction.startState
    transaction.changes.iterChanges((fromA, toA, fromB) => {
      const text = doc.sliceString(fromA, toA)
      const line = doc.lineAt(fromA)
      const isWhole = fromA === line.from && toA === line.to
      if ((text.includes("\n") || isWhole) && /\S/.test(text)) {
        found.push({ at: fromB, text })
      }
    })
  }
  return found
}

const MAX_DELETED = 30 // lines that glitch away at once
// ms without typing before the size of a range shows, when its "]" was already
// there: closing brackets put it in together with the "[".
const RANGE_WAIT = 350
// ms without typing before an end lights up the way to its begin, so that
// endcase and endmodule aren't taken for an end on the way.
const END_WAIT = 350
const COMBO_BREAK = 2000 // ms without typing that end a combo
// From each of these on, the combo has its own name and color.
const MILESTONES: Record<number, string> = {
  10: "NICE",
  30: "SIGMA RTL",
  60: "OHIO VERILOG",
  100: "SKIBIDI SILICON",
}
const LEVELS = [10, 30, 60, 100]
// From SIGMA RTL on, the editor quakes with every letter, by this many pixels.
const QUAKE = [0, 0, 2, 3.5, 5]
const closer = new RegExp(`(?<![\\w$])(${CLOSERS.join("|")})$`)

// Something that lights up shortly in the editor, then goes.
function spawn(
  view: EditorView,
  className: string,
  style: Record<string, string>,
  text?: string
) {
  const element = document.createElement("div")
  element.className = className
  element.setAttribute("aria-hidden", "true")
  if (text) element.textContent = text
  // Also for custom properties, which Object.assign can't set.
  for (const [name, value] of Object.entries(style)) {
    element.style.setProperty(name, value)
  }
  element.addEventListener("animationend", (event) => {
    if (event.target === element) element.remove()
  })
  view.dom.appendChild(element)
  return element
}

const effects = ViewPlugin.fromClass(
  class {
    view: EditorView
    timer: ReturnType<typeof setTimeout> | undefined
    rangeTimer: ReturnType<typeof setTimeout> | undefined
    endTimer: ReturnType<typeof setTimeout> | undefined
    // The end word that is waiting, where it ends.
    pendingEnd: { at: number; word: string } | undefined
    combo = 0
    comboTimer: ReturnType<typeof setTimeout> | undefined
    comboElement: HTMLElement | undefined
    // The size that was shown last, so that typing the "]" after it doesn't show
    // it again.
    shownRange = { key: "", time: 0 }

    constructor(view: EditorView) {
      this.view = view
    }

    update(update: ViewUpdate) {
      const isTyped = update.transactions.some((transaction) =>
        transaction.isUserEvent("input.type")
      )
      // They fade by themselves; this only takes them away afterwards.
      if (isTyped) {
        clearTimeout(this.timer)
        this.timer = setTimeout(
          () => this.view.dispatch({ effects: clear.of(null) }),
          CHARGE + 30
        )
      }
      if (!isOn("glow")) return
      if (update.docChanged || update.selectionSet) {
        clearTimeout(this.rangeTimer)
      }
      if (this.pendingEnd && update.docChanged) {
        this.pendingEnd.at = update.changes.mapPos(this.pendingEnd.at, -1)
      }
      if (isTyped) this.countCombo()
      const deleted = deletedLines(update)
      if (deleted.length) this.glitch(deleted)
      if (!update.selectionSet) return
      const old = update.changes.mapPos(update.startState.selection.main.head)
      const head = update.state.selection.main.head
      if (old === head) return
      const isInput = update.transactions.some((transaction) =>
        transaction.isUserEvent("input")
      )
      const text = isInput ? before(update.state, head) : ""
      const isFinished = update.docChanged && text.endsWith(";")
      const found = update.docChanged || isTyped ? bannerOf(text) : undefined
      const { from: lineFrom } = update.state.doc.lineAt(head)
      const banner =
        found?.tone === "blue" && !this.isNewRange(lineFrom, found.detail)
          ? undefined
          : found
      // An end, a moment later: then it's sure that it isn't endmodule.
      const end = isInput && update.docChanged ? closer.exec(text) : null
      const after = update.state.sliceDoc(head, head + 1)
      if (end && !/[\w$]/.test(after)) {
        clearTimeout(this.endTimer)
        this.pendingEnd = { at: head, word: end[1] }
        this.endTimer = setTimeout(() => this.linkEnd(), END_WAIT)
      }
      // In front of a "]" that was already there.
      const next = update.state.sliceDoc(head, head + 1)
      if (isInput && update.docChanged && !found && next === "]") {
        const waiting = bannerOf(`${text}]`)
        if (waiting?.tone === "blue") {
          this.rangeTimer = setTimeout(() => {
            if (!this.isNewRange(lineFrom, waiting.detail)) return
            const { title, detail, tone } = waiting
            showBanner(this.view.dom, title, detail, { tone })
          }, RANGE_WAIT)
        }
      }

      update.view.requestMeasure({
        read: (view) => ({
          box: view.dom.getBoundingClientRect(),
          trail: view.coordsAtPos(old),
          cursor: view.coordsAtPos(head),
          // The color of the letter before the cursor, for its flash. Plain text
          // gives yellow, see index.css.
          color: (() => {
            const { node } = view.domAtPos(Math.max(head - 1, 0))
            const element = node instanceof Element ? node : node.parentElement
            const isPlain =
              !element ||
              element.classList.contains("cm-line") ||
              element.classList.contains("cm-typed")
            return !isPlain ? getComputedStyle(element).color : ""
          })(),
        }),
        write: ({ box, trail, cursor, color }, view) => {
          if (trail) {
            spawn(view, "cm-cursor-trail", {
              left: `${trail.left - box.left}px`,
              top: `${trail.top - box.top}px`,
              height: `${trail.bottom - trail.top}px`,
            })
          }
          if (banner) {
            const { title, detail, tone } = banner
            // A range is only shown, the others shake too.
            showBanner(view.dom, title, detail, {
              tone,
              shake: tone !== "blue",
            })
          }
          if (!cursor) return
          const at = {
            x: cursor.left - box.left,
            y: (cursor.top + cursor.bottom) / 2 - box.top,
          }
          const place = { left: `${at.x}px`, top: `${at.y}px` }
          if (isTyped)
            spawn(view, "cm-flash", { ...place, ...(color && { color }) })
          if (isFinished) spawn(view, "cm-boom", place)
        },
      })
    }

    // One more letter in a row. The count grows and lights up more, and breaks
    // after a pause.
    countCombo() {
      clearTimeout(this.comboTimer)
      this.combo++
      let element = this.comboElement
      if (!element || !element.isConnected) {
        element = document.createElement("div")
        element.className = "cm-combo"
        element.setAttribute("aria-hidden", "true")
        element.append(
          document.createElement("b"),
          document.createElement("small")
        )
        this.view.dom.appendChild(element)
        this.comboElement = element
      }
      const { combo } = this
      const level = LEVELS.filter((from) => combo >= from).length
      element.dataset.level = String(level)
      element.style.setProperty("--heat", String(Math.min(combo / 100, 1)))
      element.firstElementChild!.textContent = `x${combo}`
      const milestone = MILESTONES[combo]
      const label = element.lastElementChild as HTMLElement
      if (milestone) {
        label.textContent = milestone
        label.animate(
          [
            { transform: "scale(1.8)", opacity: 0 },
            { transform: "scale(1)", opacity: 1 },
          ],
          { duration: 260, easing: "ease-out" }
        )
      } else if (combo < 10) {
        label.textContent = "COMBO"
      }
      element.animate(
        [{ transform: "scale(1.25)" }, { transform: "scale(1)" }],
        { duration: 120, easing: "ease-out" }
      )
      const quake = QUAKE[level]
      if (quake) {
        const side = Math.random() < 0.5 ? -1 : 1
        const at = (x: number, y: number) => ({
          transform: `translate(${x * quake * side}px, ${y * quake}px)`,
        })
        this.view.dom.animate(
          [at(1, -0.5), at(-0.8, 0.6), at(0.5, -0.4), at(-0.2, 0.2), at(0, 0)],
          { duration: 120, easing: "ease-out" }
        )
      }
      this.comboTimer = setTimeout(() => this.breakCombo(), COMBO_BREAK)
    }

    breakCombo() {
      this.combo = 0
      const element = this.comboElement
      this.comboElement = undefined
      if (!element) return
      element.classList.add("cm-combo-break")
      element.addEventListener("animationend", () => element.remove())
    }

    // The way from an end to its begin lights up. Without a begin, the line
    // glitches.
    linkEnd() {
      const pending = this.pendingEnd
      this.pendingEnd = undefined
      if (!pending || !isOn("glow")) return
      const { at, word } = pending
      const { state } = this.view
      const start = at - word.length
      // Still the same word.
      if (
        start < 0 ||
        state.sliceDoc(start, at) !== word ||
        /[\w$]/.test(state.sliceDoc(at, at + 1)) ||
        /[\w$]/.test(state.sliceDoc(start - 1, start))
      ) {
        return
      }
      const opener = openerOf(state.sliceDoc(0, at), at, word)
      if (opener === undefined) return
      if (opener === false) {
        this.view.dispatch({ effects: markError.of(start) })
        return
      }
      this.view.requestMeasure({
        read: (view) => {
          const box = view.dom.getBoundingClientRect()
          const content = view.contentDOM.getBoundingClientRect()
          const width = view.defaultCharacterWidth
          // Also for a begin that is above what is shown.
          const placeOf = (from: number, length: number) => {
            const line = view.state.doc.lineAt(from)
            const block = view.lineBlockAt(from)
            const top = block.top + view.documentTop - box.top
            const left =
              (view.coordsAtPos(line.from)?.left ?? content.left + 6) -
              box.left +
              (from - line.from) * width
            return { left, top, width: length * width, height: block.height }
          }
          return {
            size: { width: box.width, height: box.height },
            begin: placeOf(opener.from, opener.to - opener.from),
            end: placeOf(start, word.length),
          }
        },
        write: ({ size, begin, end }, view) => {
          const inside = (y: number) => Math.min(Math.max(y, 0), size.height)
          const x = Math.max(Math.min(begin.left, end.left) - 10, 2)
          const y1 = inside(end.top + end.height / 2)
          const y2 = inside(begin.top + begin.height / 2)
          const svg = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "svg"
          )
          svg.setAttribute("class", "cm-link")
          svg.setAttribute("aria-hidden", "true")
          const path = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "path"
          )
          path.setAttribute("pathLength", "1")
          path.setAttribute(
            "d",
            `M ${end.left} ${y1} H ${x} V ${y2} H ${begin.left}`
          )
          svg.appendChild(path)
          svg.addEventListener("animationend", () => svg.remove())
          view.dom.appendChild(svg)
          for (const word of [begin, end]) {
            if (word.top + word.height < 0 || word.top > size.height) continue
            spawn(view, "cm-pair", {
              left: `${word.left - 2}px`,
              top: `${word.top}px`,
              width: `${word.width + 4}px`,
              height: `${word.height}px`,
            })
          }
        },
      })
    }

    // Whether this range wasn't just shown, and remembers it.
    isNewRange(lineFrom: number, range: string) {
      const key = `${lineFrom}:${range}`
      const now = performance.now()
      const isNew =
        key !== this.shownRange.key || now - this.shownRange.time > 3000
      this.shownRange = { key, time: now }
      return isNew
    }

    // The deleted text flickers where it was, then is gone.
    glitch(deleted: Deleted[]) {
      this.view.requestMeasure({
        read: (view) => {
          const box = view.dom.getBoundingClientRect()
          return deleted.map(({ at, text }) => {
            const line = view.state.doc.lineAt(
              Math.min(at, view.state.doc.length)
            )
            return {
              text,
              start: view.coordsAtPos(at),
              lineStart: view.coordsAtPos(line.from),
              box,
            }
          })
        },
        write: (places, view) => {
          const height = view.defaultLineHeight
          for (const { text, start, lineStart, box } of places) {
            if (!start || !lineStart) continue
            const ghost = spawn(view, "cm-deleted", {
              left: `${lineStart.left - box.left}px`,
              top: `${lineStart.top - box.top}px`,
              "line-height": `${height}px`,
            })
            text
              .split("\n")
              .slice(0, MAX_DELETED)
              .forEach((part, index) => {
                const row = document.createElement("div")
                row.textContent = part || " "
                if (index === 0) {
                  row.style.marginLeft = `${start.left - lineStart.left}px`
                }
                ghost.appendChild(row)
              })
          }
        },
      })
    }

    destroy() {
      clearTimeout(this.timer)
      clearTimeout(this.rangeTimer)
      clearTimeout(this.endTimer)
      clearTimeout(this.comboTimer)
      this.comboElement?.remove()
    }
  }
)

export const typingEffects: Extension = [lit, effects]
