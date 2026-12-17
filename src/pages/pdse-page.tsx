import { Link } from "@tanstack/react-router"

import { entryPath, useEntries } from "@/lib/project/entries"

export function PdsePage() {
  const done = useEntries("projects").filter((project) => project.done)

  return (
    <div className="grid gap-3">
      <h1 className="text-2xl font-semibold">
        Project Done and Status Evaluation
      </h1>
      {done.length === 0 ? (
        <p className="text-muted-foreground">No finished projects yet</p>
      ) : (
        <ul className="grid gap-2">
          {done.map(({ id, name }) => (
            <li key={id} className="min-w-0">
              <Link
                to={entryPath("projects", id)}
                title={name}
                className="block truncate rounded-xl border px-4 py-3 text-sm hover:bg-muted"
              >
                {name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
