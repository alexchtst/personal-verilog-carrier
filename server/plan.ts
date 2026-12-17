import { promises as fs } from "node:fs"
import path from "node:path"

import {
  completePlan,
  fromOldPlan,
  type OldPlan,
  type Plan,
} from "../src/lib/scheduling/plan.ts"
import { UserError, regularFile, resolveInRoot } from "./shared.ts"

// The plan of a project: its workflow with the calendar, in plan/plan.json.

export const PLAN = "plan"
const FILE = `${PLAN}/plan.json`

function isPlan(value: unknown): value is Plan {
  const plan = value as Partial<Plan> | null | undefined
  return Array.isArray(plan?.steps) && Array.isArray(plan.flows)
}

export async function loadPlan(root: string): Promise<{ plan?: Plan }> {
  const { target, relative } = await resolveInRoot(root, FILE)
  if (!(await regularFile(target, relative))) return {}
  let plan: Partial<Plan & OldPlan> | undefined
  try {
    plan = JSON.parse(await fs.readFile(target, "utf8"))
  } catch {
    // Not valid, see below.
  }
  // Never an empty plan instead: that would be saved over this file.
  if (isPlan(plan)) return { plan: completePlan(plan) }
  // The file itself stays the same until something is changed.
  if (Array.isArray(plan?.blocks) && Array.isArray(plan.edges)) {
    return { plan: fromOldPlan(plan as OldPlan) }
  }
  throw new UserError(`${relative} can't be read. Was it changed by hand?`)
}

export async function savePlan(root: string, plan: unknown) {
  if (!isPlan(plan)) throw new UserError("Missing plan.")
  const { target, relative } = await resolveInRoot(root, FILE)
  await regularFile(target, relative)
  await fs.mkdir(path.dirname(target), { recursive: true })
  // Written next to it first, so that a crash can't leave half a plan.
  const unfinished = `${target}.unfinished`
  await fs.writeFile(unfinished, JSON.stringify(plan, null, 2) + "\n")
  await fs.rename(unfinished, target)
  return {}
}
