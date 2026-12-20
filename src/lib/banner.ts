// A big glowing word that shows shortly in the middle of an editor or of the
// page, only in Brainrot Mode (the class "glow"). The looks are in index.css.

export type Tone = "blue" | "red" | "yellow" | "magenta" | "cyan"

type Options = {
  tone?: Tone
  // It shakes, and so does what it's in.
  shake?: boolean
  lang?: string // of the title, for its font
}

export const isBrainrot = () =>
  document.documentElement.classList.contains("glow") &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches

const SHAKE: Keyframe[] = [
  { transform: "translate(0, 0)" },
  { transform: "translate(-6px, 2px) rotate(-0.4deg)" },
  { transform: "translate(5px, -3px) rotate(0.4deg)" },
  { transform: "translate(-4px, -2px)" },
  { transform: "translate(3px, 3px) rotate(0.2deg)" },
  { transform: "translate(-2px, 1px)" },
  { transform: "translate(0, 0)" },
]

// `place` is an element with its own position, such as an editor, or the page.
export function showBanner(
  place: HTMLElement | "page",
  title: string,
  detail?: string,
  { tone = "blue", shake = false, lang }: Options = {}
) {
  if (!isBrainrot()) return
  const isPage = place === "page"
  const parent = isPage ? document.body : place
  // One at a time.
  parent.querySelector(":scope > .fx-banner")?.remove()

  const banner = document.createElement("div")
  banner.className = isPage ? "fx-banner fx-banner-page" : "fx-banner"
  banner.dataset.tone = tone
  banner.setAttribute("aria-hidden", "true")
  const text = document.createElement("span")
  text.className = shake ? "fx-banner-title fx-shake" : "fx-banner-title"
  text.textContent = title
  if (lang) text.lang = lang
  banner.appendChild(text)
  if (detail) {
    const small = document.createElement("small")
    small.textContent = detail
    banner.appendChild(small)
  }
  banner.addEventListener("animationend", (event) => {
    if (event.target === banner) banner.remove()
  })
  parent.appendChild(banner)

  if (shake) {
    const target = isPage ? document.getElementById("root") : place
    target?.animate(SHAKE, { duration: 380, easing: "ease-out" })
  }
}
