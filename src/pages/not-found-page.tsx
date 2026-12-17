import { Link } from "@tanstack/react-router"

export function NotFoundPage() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <Link to="/" className="text-muted-foreground underline">
        Back to home
      </Link>
    </div>
  )
}
