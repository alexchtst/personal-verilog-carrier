import * as React from "react"
import {
  ChevronRightIcon,
  FileBracesIcon,
  FileIcon,
  FilePlusIcon,
  FlaskConicalIcon,
  FolderIcon,
  FolderPlusIcon,
} from "lucide-react"

import { DeleteFolder } from "@/components/project/delete-folder"
import { FileMenu } from "@/components/project/file-menu"
import { HeaderButton } from "@/components/project/header-dialog"
import { NameForm } from "@/components/common/name-form"
import { ProjectGenerators } from "@/components/project/project-generators"
import { ProjectOptions } from "@/components/project/project-options"
import { ProjectTools } from "@/components/project/project-tools"
import { TestbenchMenu } from "@/components/testbench/testbench-menu"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import { addMarkedHeaders } from "@/lib/project/assign-headers"
import { addProjectFiles, useEntries, type Entry } from "@/lib/project/entries"
import {
  childrenOf,
  fileName,
  isEditable,
  nameError,
  newFileNameError,
  type FileNode,
} from "@/lib/project/files"
import { errorMessage, filesApi } from "@/lib/project/files-api"
import { openFile, useOpenFiles } from "@/lib/project/open-files"
import { withExtension } from "@/lib/project/verilog"

// Based on the shadcn sidebar-11 block.
export function ProjectSidebar({
  project,
  ...props
}: React.ComponentProps<typeof Sidebar> & { project: Entry }) {
  const { rootFolder: root, files = [] } = project

  return (
    <Sidebar {...props}>
      <SidebarContent>
        <Section title="Options">
          <ProjectOptions project={project} />
        </Section>
        <Section title="Resource Files">
          {root ? (
            <SidebarMenu>
              {childrenOf(files, "").map((node) => (
                <Tree
                  key={node.path}
                  node={node}
                  files={files}
                  root={root}
                  projectId={project.id}
                />
              ))}
            </SidebarMenu>
          ) : (
            <p className="px-3 py-1 text-sm text-sidebar-foreground/70">
              Set a root project first
            </p>
          )}
        </Section>
        <Section title="Generator">
          <ProjectGenerators project={project} />
        </Section>
        <Section title="Tools">
          <ProjectTools project={project} />
        </Section>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{title}</SidebarGroupLabel>
      <SidebarGroupContent>{children}</SidebarGroupContent>
    </SidebarGroup>
  )
}

type TreeProps = {
  node: FileNode
  files: FileNode[]
  root: string
  projectId: string
}

function Tree(props: TreeProps) {
  return props.node.folder ? <Folder {...props} /> : <File {...props} />
}

function File({ node, root, projectId }: TreeProps) {
  const { active } = useOpenFiles(root)
  const { setOpenMobile } = useSidebar()
  const isMarked = useEntries("projects")
    .find(({ id }) => id === projectId)
    ?.headers?.includes(node.path)
  const name = fileName(node.path)
  return (
    <SidebarMenuItem>
      <div className="group/row relative">
        <SidebarMenuButton
          title={isMarked ? `${name}, included in every module` : name}
          className="pr-9"
          isActive={node.path === active}
          onClick={() => {
            openFile(root, node.path)
            setOpenMobile(false)
          }}
        >
          {isMarked ? <FileBracesIcon /> : <FileIcon />}
          <span>{name}</span>
        </SidebarMenuButton>
        <div className={actionsClass}>
          <FileMenu
            path={node.path}
            root={root}
            projectId={projectId}
            className={actionClass}
          />
        </div>
      </div>
    </SidebarMenuItem>
  )
}

function Folder({ node, files, root, projectId }: TreeProps) {
  const name = fileName(node.path)
  const children = childrenOf(files, node.path)
  const canCreate = isEditable(node.path)
  // rtl and tb themselves always stay.
  const canDelete = canCreate && node.path.includes("/")
  const [open, setOpen] = React.useState(node.path === "rtl")

  return (
    <SidebarMenuItem>
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="group/row relative">
          <CollapsibleTrigger
            render={
              <SidebarMenuButton
                title={name}
                // Leaves room for the action icons.
                className={
                  canDelete || node.path === "tb" || node.path === "rtl"
                    ? "pr-22 md:pr-18"
                    : canCreate
                      ? "pr-14"
                      : undefined
                }
              />
            }
          >
            <ChevronRightIcon className="transition-transform [[data-panel-open]>&]:rotate-90" />
            <FolderIcon />
            <span>{name}</span>
          </CollapsibleTrigger>
          {canCreate && (
            <div className={actionsClass}>
              {node.path === "tb" && (
                <TestbenchMenu
                  root={root}
                  projectId={projectId}
                  onCreated={() => setOpen(true)}
                >
                  <DropdownMenuTrigger
                    title="Memory Reader, Data Streamer or Testbench"
                    aria-label="Make something for tb"
                    className={actionClass}
                  >
                    <FlaskConicalIcon />
                  </DropdownMenuTrigger>
                </TestbenchMenu>
              )}
              <CreateActions
                folder={node.path}
                root={root}
                projectId={projectId}
                onCreated={() => setOpen(true)}
              />
              {node.path === "rtl" && (
                <HeaderButton
                  root={root}
                  projectId={projectId}
                  className={actionClass}
                />
              )}
              {canDelete && (
                <DeleteFolder
                  folder={node.path}
                  files={files}
                  root={root}
                  projectId={projectId}
                  className={actionClass}
                />
              )}
            </div>
          )}
        </div>
        <CollapsibleContent>
          <SidebarMenuSub className="mr-0 pr-0">
            {children.map((child) => (
              <Tree
                key={child.path}
                node={child}
                files={files}
                root={root}
                projectId={projectId}
              />
            ))}
            {children.length === 0 && (
              <li className="px-3 py-1 text-sm text-sidebar-foreground/70">
                Empty
              </li>
            )}
          </SidebarMenuSub>
        </CollapsibleContent>
      </Collapsible>
    </SidebarMenuItem>
  )
}

// Shown on hover and while their menu is open, always shown on touch.
const actionsClass =
  "absolute inset-y-0 right-2 flex items-center gap-0.5 pointer-fine:opacity-0 group-has-[[aria-haspopup=menu][aria-expanded=true]]/row:opacity-100 group-has-focus-visible/row:opacity-100 group-hover/row:opacity-100"

const actionClass =
  "flex size-6 items-center justify-center rounded-sm ring-sidebar-ring outline-hidden hover:bg-foreground/10 focus-visible:ring-2 md:size-[18px] [&>svg]:size-3.5"

// New file / new folder buttons on a folder row.
function CreateActions({
  folder,
  root,
  projectId,
  onCreated,
}: {
  folder: string
  root: string
  projectId: string
  onCreated: () => void
}) {
  const [isFolder, setIsFolder] = React.useState(false)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [error, setError] = React.useState("")

  function openDialog(forFolder: boolean) {
    setIsFolder(forFolder)
    setError("")
    setDialogOpen(true)
  }

  async function handleCreate(name: string) {
    try {
      const { path } = await filesApi.create(root, folder, name, isFolder)
      addProjectFiles(projectId, [{ path, folder: isFolder }])
      if (!isFolder) await addMarkedHeaders(root, path)
      setDialogOpen(false)
      onCreated()
      if (!isFolder) openFile(root, path, true)
    } catch (reason) {
      setError(errorMessage(reason))
    }
  }

  return (
    <>
      <button
        type="button"
        title="New File"
        aria-label={`New file in ${folder}`}
        className={actionClass}
        onClick={() => openDialog(false)}
      >
        <FilePlusIcon />
      </button>
      <button
        type="button"
        title="New Folder"
        aria-label={`New folder in ${folder}`}
        className={actionClass}
        onClick={() => openDialog(true)}
      >
        <FolderPlusIcon />
      </button>
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{isFolder ? "New Folder" : "New File"}</DialogTitle>
          </DialogHeader>
          <NameForm
            placeholder={isFolder ? "e.g. alu" : "e.g. adder.v"}
            getError={isFolder ? nameError : newFileNameError}
            submitError={error}
            getHint={(name) =>
              isFolder
                ? `${folder}/${name || "folder-name"}`
                : `${folder}/${withExtension(name || "file_name")}`
            }
            onSubmit={handleCreate}
            onCancel={() => setDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}
