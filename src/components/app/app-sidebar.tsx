"use client"

import * as React from "react"

import { NavMain } from "@/components/app/nav-main"
import { NavProjects } from "@/components/app/nav-projects"
import { TeamSwitcher } from "@/components/app/team-switcher"
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarRail,
} from "@/components/ui/sidebar"
import { entryPath, useEntries } from "@/lib/project/entries"
import {
  GalleryVerticalEndIcon,
  TerminalSquareIcon,
  FlagIcon,
  CameraIcon,
  StickyNoteIcon,
  CircleCheckIcon,
} from "lucide-react"

const data = {
  team: {
    name: "PVC",
    logo: <GalleryVerticalEndIcon />,
    description: "Personal Verilog Carier",
  },
  navMain: [
    {
      title: "Projects",
      url: "#",
      icon: <TerminalSquareIcon />,
      isActive: true,
    },
    {
      title: "Priorities",
      url: "#",
      icon: <FlagIcon />,
      isActive: true,
    },
    {
      title: "Finished",
      url: "#",
      icon: <CircleCheckIcon />,
      isActive: false,
    },
  ],
  pinned: [
    {
      name: "Important Notes",
      url: "/important-notes",
      icon: <StickyNoteIcon />,
    },
    {
      name: "Snapshot",
      url: "/snapshot",
      icon: <CameraIcon />,
    },
  ],
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const entries = useEntries()
  const items = (list: typeof entries) =>
    list.map(({ id, name }) => ({ title: name, url: entryPath(id) }))
  const ongoing = entries.filter((project) => !project.done)
  const finished = entries.filter((project) => project.done)

  const [projectsMenu, prioritiesMenu, finishedMenu] = data.navMain
  const navMain = [
    {
      ...projectsMenu,
      emptyText: "No projects yet",
      items: items(ongoing),
    },
    {
      ...prioritiesMenu,
      emptyText: "No priorities yet",
      items: items(ongoing.filter((project) => project.priority)),
    },
    ...(finished.length ? [{ ...finishedMenu, items: items(finished) }] : []),
  ]

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <TeamSwitcher team={data.team} />
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={navMain} />
        <NavProjects projects={data.pinned} />
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
