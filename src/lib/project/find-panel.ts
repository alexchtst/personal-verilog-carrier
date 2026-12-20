import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  search,
  searchPanelOpen,
  selectMatches,
  setSearchQuery,
} from "@codemirror/search"
import {
  EditorSelection,
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
} from "@codemirror/state"
import {
  Decoration,
  EditorView,
  keymap,
  runScopeHandlers,
  type Panel,
  type ViewUpdate,
} from "@codemirror/view"
import { cn } from "cn"

// Find and replace as in VS Code: a small window in the corner of the editor that
// jumps to the first match while you type.

// Counting more takes too long in a large file.
const MAX_MATCHES = 10_000

type Range = { from: number; to: number }

const setReplacing = StateEffect.define<boolean>()
const setScope = StateEffect.define<Range | undefined>()
const setLines = StateEffect.define<Range | undefined>()

const scopeMark = Decoration.mark({ class: "cm-find-scope" })

const findState = StateField.define<{
  replacing: boolean
  scope?: Range // only finds in here
  // What was selected when it was opened, for a scope later on. Finding the first
  // match replaces the selection.
  lines?: Range
}>({
  create: () => ({ replacing: false }),
  update(value, transaction) {
    let { replacing, scope, lines } = value
    if (transaction.docChanged) {
      const { changes } = transaction
      const follow = (range?: Range) =>
        range && {
          from: changes.mapPos(range.from, -1),
          to: changes.mapPos(range.to, 1),
        }
      scope = follow(scope)
      lines = follow(lines)
    }
    for (const effect of transaction.effects) {
      if (effect.is(setReplacing)) replacing = effect.value
      if (effect.is(setScope)) scope = effect.value
      if (effect.is(setLines)) lines = effect.value
    }
    const isSame =
      replacing === value.replacing &&
      scope === value.scope &&
      lines === value.lines
    return isSame ? value : { replacing, scope, lines }
  },
  provide: (field) =>
    EditorView.decorations.from(field, ({ scope }) =>
      scope && scope.to > scope.from
        ? Decoration.set(scopeMark.range(scope.from, scope.to))
        : Decoration.none
    ),
})

const inScope = (_: string, state: EditorState, from: number, to: number) => {
  const { scope } = state.field(findState)
  return !scope || (from >= scope.from && to <= scope.to)
}

type Query = Pick<
  SearchQuery,
  "search" | "replace" | "caseSensitive" | "wholeWord" | "regexp"
>
const queryOf = (state: EditorState, changes: Partial<Query> = {}) => {
  const { search, replace, caseSensitive, wholeWord, regexp } =
    getSearchQuery(state)
  const query = { search, replace, caseSensitive, wholeWord, regexp }
  return new SearchQuery({
    ...query,
    ...changes,
    literal: true,
    test: inScope,
  })
}

function matchesOf(state: EditorState) {
  const query = getSearchQuery(state)
  const matches: Range[] = []
  if (!query.valid) return matches
  const cursor = query.getCursor(state)
  for (
    let next = cursor.next();
    !next.done && matches.length < MAX_MATCHES;
    next = cursor.next()
  ) {
    const { from, to } = next.value
    // "a*" also fits between every two letters.
    if (to > from) matches.push({ from, to })
  }
  return matches
}

// The selection, when it's more than one line.
function selectedLines({ doc, selection: { main } }: EditorState) {
  const isLong = doc.lineAt(main.from).to < main.to
  return isLong ? { from: main.from, to: main.to } : undefined
}

// Where a scope would be now.
const nextScope = (state: EditorState) =>
  selectedLines(state) ??
  state.field(findState).lines ??
  (state.selection.main.empty ? undefined : state.selection.main)

// What is selected, or the word at the cursor.
function seedOf(state: EditorState) {
  const { main } = state.selection
  const range = main.empty ? state.wordAt(main.head) : main
  if (!range) return ""
  const text = state.sliceDoc(range.from, range.to)
  return text.includes("\n") || text.length > 200 ? "" : text
}

const fieldIn = (view: EditorView, name: "find" | "replace") =>
  view.dom.querySelector<HTMLInputElement>(`.cm-find input[name=${name}]`)

function focusOn(view: EditorView, name: "find" | "replace") {
  const field = fieldIn(view, name)
  field?.focus()
  field?.select()
}

// Opens it, or goes back to it.
export function openFind(view: EditorView, replacing = false) {
  const { state } = view
  const isInside = !!view.dom
    .querySelector(".cm-find")
    ?.contains(document.activeElement)
  const seed = isInside ? "" : seedOf(state)
  const isOpen = searchPanelOpen(state)
  if (!isOpen) openSearchPanel(view)
  const lines = selectedLines(state)
  const query = { ...(seed && { search: seed }) }
  // The selected text itself, not what it would mean as a pattern.
  if (seed && getSearchQuery(state).regexp) {
    query.search = seed.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")
  }
  view.dispatch({
    effects: [
      setSearchQuery.of(queryOf(state, query)),
      ...(isOpen ? [] : [setReplacing.of(false), setScope.of(undefined)]),
      ...(!isOpen || lines ? [setLines.of(lines)] : []),
      ...(replacing && !state.readOnly ? [setReplacing.of(true)] : []),
    ],
  })
  focusOn(
    view,
    replacing && !state.readOnly && getSearchQuery(view.state).search
      ? "replace"
      : "find"
  )
  return true
}

function closeFind(view: EditorView) {
  if (!searchPanelOpen(view.state)) return false
  // Otherwise F3 still only looks in the part that was selected.
  view.dispatch({
    effects: [setScope.of(undefined), setSearchQuery.of(queryOf(view.state))],
  })
  return closeSearchPanel(view)
}

// --- The window ---

// From lucide.
const icons = {
  previous: ["m5 12 7-7 7 7", "M12 19V5"],
  next: ["M12 5v14", "m19 12-7 7-7-7"],
  close: ["M18 6 6 18", "m6 6 12 12"],
  expand: ["m9 18 6-6-6-6"],
  scope: ["M4 6h16", "M4 18h16", "M8 10h12v4H8z"],
  replace: [
    "M14 4a1 1 0 0 1 1-1",
    "M15 10a1 1 0 0 1-1-1",
    "M21 4a1 1 0 0 0-1-1",
    "M21 9a1 1 0 0 1-1 1",
    "m3 7 3 3 3-3",
    "M6 10V5a2 2 0 0 1 2-2h2",
    "M4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z",
  ],
}
const replaceAllIcon = [
  ...icons.replace,
  "M14 14a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1",
  "M19 14a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1",
]

function iconOf(paths: string[]) {
  const namespace = "http://www.w3.org/2000/svg"
  const svg = document.createElementNS(namespace, "svg")
  const attributes = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    class: "size-3.5",
  }
  for (const [name, value] of Object.entries(attributes)) {
    svg.setAttribute(name, value)
  }
  for (const d of paths) {
    const path = document.createElementNS(namespace, "path")
    path.setAttribute("d", d)
    svg.append(path)
  }
  return svg
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: (Node | string)[]
) {
  const dom = document.createElement(tag)
  dom.className = className
  dom.append(...children)
  return dom
}

const buttonClass =
  "flex h-5.5 min-w-5.5 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-transparent px-0.5 text-muted-foreground outline-hidden hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 aria-pressed:border-primary/50 aria-pressed:bg-primary/15 aria-pressed:text-foreground"

function button(title: string, content: Node | string, onClick: () => void) {
  const dom = element("button", buttonClass, content)
  dom.type = "button"
  dom.title = title
  dom.setAttribute("aria-label", title.replace(/ \(.*/, ""))
  // Stays in the field that is being typed in.
  dom.onmousedown = (event) => event.preventDefault()
  dom.onclick = onClick
  return dom
}

function field(name: "find" | "replace", label: string) {
  const input = element(
    "input",
    "h-full min-w-0 flex-1 bg-transparent px-2 outline-hidden placeholder:text-muted-foreground"
  )
  input.name = name
  input.placeholder = label
  input.spellcheck = false
  input.autocomplete = "off"
  input.setAttribute("aria-label", label)
  return input
}

const boxClass =
  "flex h-6.5 min-w-0 flex-1 items-center gap-0.5 rounded-md border border-input bg-background pr-0.5 focus-within:border-ring"

function createPanel(view: EditorView): Panel {
  const canReplace = !view.state.readOnly
  let matches: Range[] = []
  let shown = "" // what the fields were last set to

  const find = field("find", "Find")
  find.setAttribute("main-field", "true")
  const replace = field("replace", "Replace")

  // The first match from the start of the selection on, so that it stays there
  // while the word gets longer.
  function search(
    changes: Partial<Query>,
    effects: StateEffect<unknown>[] = []
  ) {
    view.dispatch({
      effects: [...effects, setSearchQuery.of(queryOf(view.state, changes))],
    })
    const { from } = view.state.selection.main
    const match = matches.find((item) => item.from >= from) ?? matches.at(0)
    if (!match) return
    const selection = EditorSelection.single(match.from, match.to)
    view.dispatch({
      selection,
      effects: EditorView.scrollIntoView(selection.main, {
        y: "nearest",
        yMargin: 60,
      }),
      userEvent: "select.search",
    })
  }
  const toggle = (key: "caseSensitive" | "wholeWord" | "regexp") => () =>
    search({ [key]: !getSearchQuery(view.state)[key] })
  function toggleScope() {
    const { scope } = view.state.field(findState)
    const next = scope ? undefined : nextScope(view.state)
    if (!scope && !next) return
    search({}, [setScope.of(next && { from: next.from, to: next.to })])
  }
  function toggleReplace() {
    const { replacing } = view.state.field(findState)
    view.dispatch({ effects: setReplacing.of(!replacing) })
    focusOn(view, replacing ? "find" : "replace")
  }

  const whole = element("span", "border-b border-current leading-3", "ab")
  const caseButton = button("Match Case (Alt+C)", "Aa", toggle("caseSensitive"))
  const wordButton = button(
    "Match Whole Word (Alt+W)",
    whole,
    toggle("wholeWord")
  )
  const regexpButton = button(
    "Use Regular Expression (Alt+R)",
    ".*",
    toggle("regexp")
  )
  const count = element(
    "span",
    "w-20 shrink-0 truncate text-muted-foreground data-[empty=true]:text-destructive"
  )
  count.setAttribute("role", "status")
  const previousButton = button(
    "Previous Match (Shift+Enter)",
    iconOf(icons.previous),
    () => findPrevious(view)
  )
  const nextButton = button("Next Match (Enter)", iconOf(icons.next), () =>
    findNext(view)
  )
  const scopeButton = button(
    "Find in Selection (Alt+L)",
    iconOf(icons.scope),
    toggleScope
  )
  const closeButton = button("Close (Escape)", iconOf(icons.close), () => {
    closeFind(view)
    view.focus()
  })
  const replaceButton = button("Replace (Enter)", iconOf(icons.replace), () =>
    replaceNext(view)
  )
  const replaceAllButton = button(
    "Replace All (Ctrl+Alt+Enter)",
    iconOf(replaceAllIcon),
    () => replaceAll(view)
  )
  const expandButton = button(
    "Toggle Replace (Ctrl+H)",
    iconOf(icons.expand),
    toggleReplace
  )
  expandButton.className = cn(
    buttonClass,
    "h-auto min-w-4 [&>svg]:transition-transform aria-expanded:[&>svg]:rotate-90"
  )

  const findBox = element(
    "div",
    cn(boxClass, "data-[empty=true]:border-destructive"),
    find,
    caseButton,
    wordButton,
    regexpButton
  )
  const replaceRow = element(
    "div",
    "flex items-center gap-1",
    element("div", boxClass, replace),
    replaceButton,
    replaceAllButton,
    // As wide as what is next to the field above.
    element("span", "w-[8.25rem] shrink-0")
  )
  const dom = element(
    "div",
    "cm-find flex gap-1 rounded-b-lg border border-t-0 bg-popover p-1.5 font-sans text-xs text-popover-foreground shadow-lg",
    ...(canReplace ? [expandButton] : []),
    element(
      "div",
      "grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-1",
      element(
        "div",
        "flex items-center gap-1",
        findBox,
        count,
        previousButton,
        nextButton,
        scopeButton,
        closeButton
      ),
      replaceRow
    )
  )
  dom.setAttribute("role", "search")

  find.oninput = () => search({ search: find.value })
  replace.oninput = () =>
    view.dispatch({
      effects: setSearchQuery.of(
        queryOf(view.state, { replace: replace.value })
      ),
    })

  const shortcuts: Record<string, () => void> = {
    KeyC: toggle("caseSensitive"),
    KeyW: toggle("wholeWord"),
    KeyR: toggle("regexp"),
    KeyL: toggleScope,
    Enter: () => {
      if (selectMatches(view)) view.focus()
    },
  }
  function handleKey(event: KeyboardEvent) {
    const isControl = event.ctrlKey || event.metaKey
    if (event.key === "Enter" && isControl && event.altKey) {
      return canReplace && replaceAll(view)
    }
    if (event.altKey && !isControl && Object.hasOwn(shortcuts, event.code)) {
      shortcuts[event.code]()
      return true
    }
    if (event.key === "Enter" && event.target === find) {
      return event.shiftKey ? findPrevious(view) : findNext(view)
    }
    if (event.key === "Enter" && event.target === replace) {
      return replaceNext(view)
    }
    return runScopeHandlers(view, event, "search-panel")
  }
  dom.onkeydown = (event) => {
    const isEnter =
      event.key === "Enter" && event.target instanceof HTMLInputElement
    if (event.isComposing || !(handleKey(event) || isEnter)) return
    event.preventDefault()
    // A dialog around the editor would close too.
    event.stopPropagation()
  }

  function show() {
    const { state } = view
    const query = getSearchQuery(state)
    const { replacing, scope } = state.field(findState)
    // Not while typing in them, that would move the cursor.
    if (find.value !== query.search) find.value = query.search
    if (replace.value !== query.replace) replace.value = query.replace
    const { main } = state.selection
    const index = matches.findIndex(
      ({ from, to }) => from === main.from && to === main.to
    )
    const total =
      matches.length === MAX_MATCHES ? `${MAX_MATCHES}+` : matches.length
    const isEmpty = !!query.search && !matches.length
    const text = !matches.length
      ? query.search && !query.valid
        ? "Bad pattern"
        : "No results"
      : `${index === -1 ? "?" : index + 1} of ${total}`
    const canScope = !!scope || !!nextScope(state)
    const key = [text, isEmpty, replacing, canScope].join()
    const pressed = [
      query.caseSensitive,
      query.wholeWord,
      query.regexp,
      !!scope,
    ]
    if (shown === key + pressed.join()) return
    shown = key + pressed.join()

    count.textContent = text
    count.dataset.empty = String(isEmpty)
    findBox.dataset.empty = String(isEmpty)
    ;[caseButton, wordButton, regexpButton, scopeButton].forEach(
      (item, position) =>
        item.setAttribute("aria-pressed", String(pressed[position]))
    )
    scopeButton.disabled = !canScope
    for (const item of [
      previousButton,
      nextButton,
      replaceButton,
      replaceAllButton,
    ]) {
      item.disabled = !matches.length
    }
    expandButton.setAttribute("aria-expanded", String(replacing))
    replaceRow.hidden = !canReplace || !replacing
    replaceRow.classList.toggle("flex", !replaceRow.hidden)
  }

  matches = matchesOf(view.state)
  show()
  return {
    dom,
    top: true,
    mount: () => {
      find.focus()
      find.select()
    },
    update(update: ViewUpdate) {
      const isNewQuery = update.transactions.some(({ effects }) =>
        effects.some((effect) => effect.is(setSearchQuery))
      )
      if (update.docChanged || isNewQuery) matches = matchesOf(update.state)
      show()
    },
  }
}

const theme = EditorView.theme({
  // Over the code, instead of pushing it down.
  ".cm-panels.cm-panels-top": {
    position: "absolute",
    left: "auto",
    right: "1.25rem",
    width: "30rem",
    maxWidth: "calc(100% - 2.5rem)",
    border: "none",
    backgroundColor: "transparent",
  },
  ".cm-find-scope": {
    backgroundColor:
      "color-mix(in oklab, var(--color-blue-500) 12%, transparent)",
  },
  ".cm-searchMatch": {
    backgroundColor:
      "color-mix(in oklab, var(--color-amber-500) 30%, transparent)",
    borderRadius: "2px",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor:
      "color-mix(in oklab, var(--color-orange-500) 60%, transparent)",
    outline: "1px solid var(--color-orange-500)",
  },
  // The same text as the selection, which is now a match itself.
  "&:has(.cm-find) .cm-selectionMatch": { backgroundColor: "transparent" },
})

export const findPanel: Extension = [
  search({ top: true, literal: true, createPanel }),
  // Around the matches, so that those keep their color.
  Prec.highest(findState),
  theme,
  Prec.high(
    keymap.of([
      {
        key: "Mod-f",
        run: (view) => openFind(view),
        scope: "editor search-panel",
        preventDefault: true,
      },
      {
        key: "Mod-h",
        run: (view) => openFind(view, true),
        scope: "editor search-panel",
        preventDefault: true,
      },
      { key: "Escape", run: closeFind, scope: "editor search-panel" },
    ])
  ),
]
