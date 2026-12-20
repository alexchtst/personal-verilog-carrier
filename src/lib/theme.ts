import { useSyncExternalStore } from "react"

import { showBanner } from "@/lib/banner"

export const themes = ["light", "dark", "glow"] as const
export type Theme = (typeof themes)[number]

const STORAGE_KEY = "theme"

function load(): Theme {
  const saved = localStorage.getItem(STORAGE_KEY)
  // Glow used to be called neon.
  if (saved === "neon") return "glow"
  return themes.find((theme) => theme === saved) ?? "light"
}

// The title bar of the installed app, the same as --background in index.css.
const barColors: Record<Theme, string> = {
  light: "#ffffff",
  dark: "#0a0a0a",
  glow: "#06041a",
}

// Glow builds on dark, so it also gets the "dark:" styles. Colors: index.css.
function apply() {
  const { classList } = document.documentElement
  classList.toggle("dark", theme !== "light")
  classList.toggle("glow", theme === "glow")
  // What was still showing goes along, see index.css.
  if (theme !== "glow") {
    document
      .querySelectorAll(
        ".fx-banner, .cm-flash, .cm-boom, .cm-deleted, .cm-cursor-trail, .cm-combo, .cm-link, .cm-pair"
      )
      .forEach((element) => element.remove())
  }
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
  const before = theme
  localStorage.setItem(STORAGE_KEY, next)
  change(next)
  // From another mode into Brainrot Mode.
  if (next === "glow" && before !== "glow") {
    showBanner("page", "IZIN SERIUS BANGET INIMAH", "BRAINROT MODE", {
      tone: "red",
      shake: true,
    })
  }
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
