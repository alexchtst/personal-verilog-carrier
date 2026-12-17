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
  BookOpenIcon,
  StickyNoteIcon,
  ClipboardCheckIcon,
  ListChecksIcon,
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
      title: "Technical Documentation",
      url: "#",
      icon: <BookOpenIcon />,
      isActive: true,
    },
  ],
  pinned: [
    {
      name: "Important Notes",
      url: "/important-notes",
      icon: <StickyNoteIcon />,
    },
    {
      name: "Done Evaluation",
      url: "/done-evaluation",
      icon: <ClipboardCheckIcon />,
    },
    {
      name: "PDSE",
      url: "/pdse",
      icon: <ListChecksIcon />,
    },
  ],
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  // Finished projects move to the PDSE page.
  const projects = useEntries("projects")
    .filter((project) => !project.done)
    .map((project) => ({
      title: project.name,
      url: entryPath("projects", project.id),
      priority: project.priority,
      icon: <TerminalSquareIcon />,
    }))
  const docs = useEntries("docs").map((doc) => ({
    title: doc.name,
    url: entryPath("docs", doc.id),
    priority: doc.priority,
    icon: <BookOpenIcon />,
  }))
  const all = [...projects, ...docs]

  const [projectsMenu, prioritiesMenu, docsMenu] = data.navMain
  const navMain = [
    {
      ...projectsMenu,
      emptyText: "No projects yet",
      items: projects.map(({ title, url }) => ({ title, url })),
    },
    {
      ...prioritiesMenu,
      emptyText: "No priorities yet",
      items: all.filter((entry) => entry.priority),
    },
    {
      ...docsMenu,
      emptyText: "No documentation yet",
      items: docs.map(({ title, url }) => ({ title, url })),
    },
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
