import {
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router"

import { AppLayout } from "@/layouts/app-layout"
import { BehaviorPage } from "@/pages/behavior-page"
import { SnapshotPage } from "@/pages/documentation-project-page"
import { FlowGeneratorPage } from "@/pages/flow-generator-page"
import { HomePage } from "@/pages/home-page"
import { ImportantNotesPage } from "@/pages/important-notes-page"
import { MemoryGeneratorPage } from "@/pages/memory-generator-page"
import { NotFoundPage } from "@/pages/not-found-page"
import { NotesPage } from "@/pages/notes-page"
import { ProjectPage } from "@/pages/project-page"

const rootRoute = createRootRoute({
  component: AppLayout,
  notFoundComponent: NotFoundPage,
})

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: HomePage,
})

// Matches /project/riscv-core, etc.
const projectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/project/$id",
  component: ProjectPage,
})

// Matches /project/riscv-core/memory-generator and .../memory-generator/counter.
const memoryGeneratorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/project/$id/memory-generator/{-$pattern}",
  component: MemoryGeneratorPage,
})

// Matches /project/riscv-core/flow-generator and .../flow-generator/top.
const flowGeneratorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/project/$id/flow-generator/{-$design}",
  component: FlowGeneratorPage,
})

// The inside of a block: /project/riscv-core/flow-generator/top/sidb/u_alu.
const flowInternalsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/project/$id/flow-generator/$design/sidb/$block",
  component: FlowGeneratorPage,
})

// The result of a simulation, as waves or as a table:
// .../flow-generator/top/run/top_2026-12-16_14-30-05/table.
const flowRunRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/project/$id/flow-generator/$design/run/$run/{-$view}",
  component: FlowGeneratorPage,
})

// One module by itself: .../behavior/fifo/signals.
const behaviorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/project/$id/behavior/{-$module}/{-$view}",
  component: BehaviorPage,
})

// The line notes of a project: /project/riscv-core/notes.
const notesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/project/$id/notes",
  component: NotesPage,
})

const importantNotesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/important-notes",
  component: ImportantNotesPage,
})

// Pictures of a project: /snapshot/riscv-core/machine/fetch.state.
const snapshotRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/snapshot/{-$project}/{-$kind}/{-$item}",
  component: SnapshotPage,
})

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    homeRoute,
    projectRoute,
    memoryGeneratorRoute,
    flowGeneratorRoute,
    flowInternalsRoute,
    flowRunRoute,
    behaviorRoute,
    notesRoute,
    importantNotesRoute,
    snapshotRoute,
  ]),
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}
