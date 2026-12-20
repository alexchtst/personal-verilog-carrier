import { NoteList } from "@/components/notes/note-list"
import { useCurrentEntry } from "@/hooks/use-current-entry"

// The line notes of one project.
export function NotesPage() {
  const project = useCurrentEntry()?.entry
  if (!project?.rootFolder) {
    return (
      <p className="text-sm text-muted-foreground">
        {project
          ? "Choose a folder for this project first."
          : "This project doesn't exist."}
      </p>
    )
  }
  return (
    <NoteList
      key={project.id}
      projectId={project.id}
      root={project.rootFolder}
    />
  )
}
