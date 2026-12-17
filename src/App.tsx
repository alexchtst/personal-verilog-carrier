import { RouterProvider } from "@tanstack/react-router"

import { TooltipProvider } from "@/components/ui/tooltip"
import { router } from "@/router"

const App = () => {
  return (
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>
  )
}

export default App
