import { BrainIcon, MoonIcon, SunIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { setTheme, themes, useTheme } from "@/lib/theme"

const options = {
  light: { label: "Light Mode", icon: SunIcon },
  dark: { label: "Dark Mode", icon: MoonIcon },
  // Glow colors and typing effects, see index.css and typing-effects.ts.
  glow: { label: "Brainrot Mode", icon: BrainIcon },
}

export function ThemeMenu() {
  const theme = useTheme()
  const CurrentIcon = options[theme].icon

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        title="Theme"
        render={<Button variant="ghost" size="icon-sm" />}
      >
        <CurrentIcon />
        <span className="sr-only">Theme</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-fit" align="end">
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          {themes.map((value) => {
            const { label, icon: Icon } = options[value]
            return (
              <DropdownMenuRadioItem key={value} value={value} closeOnClick>
                <Icon />
                {label}
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
