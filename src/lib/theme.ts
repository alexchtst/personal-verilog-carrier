import { useSyncExternalStore } from "react"

export const themes = ["light", "dark", "neon"] as const
export type Theme = (typeof themes)[number]

const STORAGE_KEY = "theme"

function load(): Theme {
  const saved = localStorage.getItem(STORAGE_KEY)
  return themes.find((theme) => theme === saved) ?? "light"
}

// The title bar of the installed app, the same as --background in index.css.
const barColors: Record<Theme, string> = {
  light: "#ffffff",
  dark: "#0a0a0a",
  neon: "#090618",
}

// Neon builds on dark, so it also gets the "dark:" styles. Colors: index.css.
function apply() {
  const { classList } = document.documentElement
  classList.toggle("dark", theme !== "light")
  classList.toggle("neon", theme === "neon")
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", barColors[theme])
}

let theme = load()
apply()
const listeners = new Set<() => void>()

function change(next: Theme) {
  theme = next
  apply()
  listeners.forEach((listener) => listener())
}

// Keep other open tabs in sync.
window.addEventListener("storage", (event) => {
  if (event.key === STORAGE_KEY || event.key === null) change(load())
})

export function setTheme(next: Theme) {
  localStorage.setItem(STORAGE_KEY, next)
  change(next)
}

export function useTheme() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => theme
  )
}
