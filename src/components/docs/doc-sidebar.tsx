import * as React from "react"
import { useParams } from "@tanstack/react-router"
import {
  ArrowLeftIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  FolderIcon,
  LinkIcon,
  PlusIcon,
} from "lucide-react"

import { NavLink } from "@/components/common/nav-link"
import {
  AddDocDialog,
  DocFolderDialog,
  DocProjectDialog,
} from "@/components/docs/doc-dialogs"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar"
import { missingParts } from "@/lib/docs/doc"
import { useDocs } from "@/lib/docs/doc-store"
import { entryPath, type Entry } from "@/lib/project/entries"

const detailClass = "truncate px-3 pb-1 pl-9 text-xs text-sidebar-foreground/70"
const emptyClass = "px-3 py-1 text-sm text-sidebar-foreground/70"

// Where the documentation is kept, and its modules.
export function DocSidebar({ entry }: { entry: Entry }) {
  const { rootFolder: root, project } = entry
  const { module: open } = useParams({ strict: false })
  const state = useDocs()
  const [dialog, setDialog] = React.useState<"folder" | "project" | "add">()
  const files = state.root === root ? state.files : undefined
  const path = entryPath("docs", entry.id)
  const dialogProps = (name: typeof dialog) => ({
    entry,
    open: dialog === name,
    onOpenChange: (isOpen: boolean) => setDialog(isOpen ? name : undefined),
  })

  return (
    <Sidebar>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton render={<NavLink url="/" />}>
              <ArrowLeftIcon />
              <span>Back to Home</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Options</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton onClick={() => setDialog("folder")}>
                  <FolderIcon />
                  <span>Set Folder</span>
                </SidebarMenuButton>
                {root && (
                  <p title={root} className={detailClass}>
                    {root}
                  </p>
                )}
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton onClick={() => setDialog("project")}>
                  <LinkIcon />
                  <span>Link to Project</span>
                </SidebarMenuButton>
                {project && (
                  <p title={project} className={detailClass}>
                    {project}
                  </p>
                )}
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Modules</SidebarGroupLabel>
          {files && (
            <SidebarGroupAction
              title="Add Module"
              onClick={() => setDialog("add")}
            >
              <PlusIcon />
              <span className="sr-only">Add Module</span>
            </SidebarGroupAction>
          )}
          <SidebarGroupContent>
            {files?.length ? (
              <SidebarMenu>
                {files.map(({ name, doc }) => {
                  const missing = missingParts(doc)
                  const text = missing.length
                    ? `Not written yet: ${missing.join(", ")}`
                    : "Complete"
                  return (
                    <SidebarMenuItem key={name}>
                      <SidebarMenuButton
                        title={`${name}. ${text}`}
                        isActive={name === open}
                        render={<NavLink url={`${path}/module/${name}`} />}
                      >
                        {missing.length ? (
                          <CircleDashedIcon className="text-muted-foreground" />
                        ) : (
                          <CircleCheckIcon className="text-green-600" />
                        )}
                        <span>{name}</span>
                        <span className="sr-only">{text}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )
                })}
              </SidebarMenu>
            ) : (
              <p className={emptyClass}>
                {!root
                  ? "Set a folder first"
                  : files
                    ? "No modules yet"
                    : state.error
                      ? "Couldn't be read"
                      : "Loading…"}
              </p>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarRail />
      <DocFolderDialog {...dialogProps("folder")} />
      <DocProjectDialog {...dialogProps("project")} />
      {root && <AddDocDialog {...dialogProps("add")} root={root} />}
    </Sidebar>
  )
}
