import * as React from "react"
import { useNavigate, useParams } from "@tanstack/react-router"
import { cn } from "cn"
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CodeIcon,
  ScanEyeIcon,
  Trash2Icon,
} from "lucide-react"

import {
  Field,
  Group,
  IconButton,
  TextArea,
} from "@/components/scheduling/plan-panel"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { usePlanPage } from "@/hooks/use-plan-page"
import { useFlow } from "@/lib/flow/flow-store"
import { openFile } from "@/lib/project/open-files"
import {
  stepsIn,
  subOf,
  type Item,
  type Plan,
  type Step,
  type Workflow,
} from "@/lib/scheduling/plan"
import {
  flushPlan,
  saveStep,
  type StepDraft,
} from "@/lib/scheduling/plan-store"

// A process step: its name, what is in its registry or that it's split up in a sub
// workflow, and which data goes in and out. Nothing changes before it's saved.
export function StepDialog({
  root,
  plan,
  workflow,
  step,
  onClose,
}: {
  root: string
  plan: Plan
  workflow: Workflow
  step?: Step // none for a new one
  // With the id when it was saved.
  onClose: (id?: string) => void
}) {
  const navigate = useNavigate()
  const { id: project = "" } = useParams({ strict: false })
  const { openStep } = usePlanPage()
  const sub = step && subOf(plan, step)
  const inside = sub ? stepsIn(plan, sub) : []
  const flows = step
    ? plan.flows.filter(
        ({ source, target }) => source === step.id || target === step.id
      )
    : []
  const [draft, setDraft] = React.useState<StepDraft>({
    name: step?.name ?? "",
    description: step?.description ?? "",
    items: step?.items ?? [],
    isSub: !!sub,
    flows: flows.map(({ id, label }) => ({ id, label })),
  })
  const [part, setPart] = React.useState("")
  const [isDirty, setDirty] = React.useState(false)
  const { name, items, isSub } = draft
  const isNamed = !!name.trim()

  function change(changes: Partial<StepDraft>) {
    setDraft({ ...draft, ...changes })
    setDirty(true)
  }

  const withPart = (): Item[] =>
    part.trim()
      ? [
          ...items,
          {
            id: crypto.randomUUID(),
            name: part.trim(),
            // The first one takes over what was chosen for the whole step.
            status: items.length ? "planned" : (step?.status ?? "planned"),
          },
        ]
      : items

  function addPart() {
    if (!part.trim()) return
    change({ items: withPart() })
    setPart("")
  }

  function save() {
    if (!isNamed) return
    return saveStep(
      workflow,
      {
        ...draft,
        name: name.trim(),
        description: draft.description.trim(),
        items: withPart().map((item) => ({
          ...item,
          name: item.name.trim() || (item.module ?? "Untitled"),
        })),
      },
      step?.id
    )
  }

  // For the buttons that go to another page.
  function leave(go: () => void) {
    if (!save()) return
    flushPlan()
    go()
  }

  return (
    <Dialog
      open
      // What was typed isn't lost by a click next to it.
      disablePointerDismissal={isDirty || !!part}
      onOpenChange={(isOpen) => !isOpen && onClose()}
    >
      <DialogContent className="nokey max-h-[calc(100svh-2rem)] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="border-b p-6 pr-16 pb-4">
          <DialogTitle className="wrap-anywhere">
            {step ? step.name : "New Step"}
          </DialogTitle>
          <DialogDescription>
            A process step, and what belongs to it.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault()
            const id = save()
            if (id) onClose(id)
          }}
        >
          <div className="grid min-h-0 flex-1 content-start gap-6 overflow-y-auto p-6">
            <div className="grid gap-4">
              <Field label="Name">
                <Input
                  value={name}
                  autoFocus
                  autoComplete="off"
                  placeholder="For example Program Core"
                  onFocus={(event) =>
                    name === "New step" && event.currentTarget.select()
                  }
                  onChange={(event) => change({ name: event.target.value })}
                />
              </Field>
              <Field label="Description">
                <TextArea
                  value={draft.description}
                  placeholder="What happens in this step"
                  onChange={(description) => change({ description })}
                />
              </Field>
            </div>

            <label className="flex items-start gap-3 rounded-lg border p-3 has-checked:border-foreground/40 has-checked:bg-muted/50">
              <input
                type="checkbox"
                checked={isSub}
                className="mt-0.5 size-4 shrink-0 accent-foreground"
                onChange={(event) => change({ isSub: event.target.checked })}
              />
              <span className="grid gap-0.5">
                <span className="font-medium">Set as sub workflow</span>
                <span className="text-xs text-muted-foreground">
                  Splits this step up in smaller steps, on a canvas of its own.
                </span>
              </span>
            </label>

            {sub && isSub ? (
              <Group title={`Steps in the sub workflow (${inside.length})`}>
                {inside.length > 0 && (
                  <p className="wrap-anywhere">
                    {inside.map((item) => item.name).join(", ")}
                  </p>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="w-fit"
                  disabled={!isNamed}
                  onClick={() => leave(() => openStep(sub.id))}
                >
                  Open Sub Workflow
                  <ArrowRightIcon />
                </Button>
              </Group>
            ) : sub ? (
              <p
                role="alert"
                className="rounded-lg border border-destructive/50 px-3 py-2 text-xs"
              >
                {inside.length > 0
                  ? "When you save, everything in the sub workflow becomes one list in the registry again. Its lines, descriptions and dates are removed."
                  : "When you save, the empty sub workflow is removed."}
              </p>
            ) : (
              <Group title="Registry">
                {isSub && (
                  <p className="text-xs text-muted-foreground">
                    Each of these becomes a step of the sub workflow.
                  </p>
                )}
                {items.length > 0 && (
                  <ul className="grid gap-2">
                    {items.map((item) => (
                      <RegistryItem
                        key={item.id}
                        item={item}
                        onChange={(changes) =>
                          change({
                            items: items.map((other) =>
                              other.id === item.id
                                ? { ...other, ...changes }
                                : other
                            ),
                          })
                        }
                        onDelete={() =>
                          change({
                            items: items.filter(({ id }) => id !== item.id),
                          })
                        }
                        onCode={(file) =>
                          leave(() => {
                            openFile(root, file)
                            navigate({
                              to: "/project/$id",
                              params: { id: project },
                            })
                          })
                        }
                        onBehavior={(module) =>
                          leave(() =>
                            navigate({
                              to: "/project/$id/behavior/{-$module}/{-$view}",
                              params: { id: project, module },
                            })
                          )
                        }
                      />
                    ))}
                  </ul>
                )}
                <Input
                  value={part}
                  aria-label="Add to the registry"
                  placeholder="Add a part, then press Enter"
                  autoComplete="off"
                  onChange={(event) => setPart(event.target.value)}
                  onKeyDown={(event) => {
                    // Enter in an empty field saves, like in the others.
                    if (event.key !== "Enter" || !part.trim()) return
                    event.preventDefault()
                    addPart()
                  }}
                />
              </Group>
            )}

            {draft.flows.length > 0 && (
              <Group title="Data flow">
                <ul className="grid gap-2">
                  {draft.flows.map(({ id, label }) => {
                    const flow = flows.find((other) => other.id === id)
                    const isOut = flow?.source === step?.id
                    const other = plan.steps.find(
                      (item) =>
                        item.id === (isOut ? flow?.target : flow?.source)
                    )
                    const text = `${isOut ? "To" : "From"} ${other?.name}`
                    const Icon = isOut ? ArrowRightIcon : ArrowLeftIcon
                    return (
                      <li key={id} className="flex items-center gap-2">
                        <span
                          title={text}
                          className="flex w-2/5 shrink-0 items-center gap-2"
                        >
                          <Icon className="size-4 shrink-0 text-muted-foreground" />
                          <span className="truncate">{text}</span>
                        </span>
                        <Input
                          value={label ?? ""}
                          aria-label={`Data ${text.toLowerCase()}`}
                          placeholder="Which data"
                          autoComplete="off"
                          className="h-8"
                          onChange={(event) =>
                            change({
                              flows: draft.flows.map((item) =>
                                item.id === id
                                  ? { id, label: event.target.value }
                                  : item
                              ),
                            })
                          }
                        />
                        <IconButton
                          title={`Remove the line ${text.toLowerCase()}`}
                          onClick={() =>
                            change({
                              flows: draft.flows.filter(
                                (item) => item.id !== id
                              ),
                            })
                          }
                        >
                          <Trash2Icon />
                        </IconButton>
                      </li>
                    )
                  })}
                </ul>
              </Group>
            )}
          </div>
          <DialogFooter className="border-t p-4">
            <Button type="button" variant="outline" onClick={() => onClose()}>
              Cancel
            </Button>
            <Button type="submit" disabled={!isNamed}>
              {step ? "Save" : "Add Step"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RegistryItem({
  item: { name, module },
  onChange,
  onDelete,
  onCode,
  onBehavior,
}: {
  item: Item
  onChange: (changes: Partial<Item>) => void
  onDelete: () => void
  onCode: (file: string) => void
  onBehavior: (module: string) => void
}) {
  const { modules } = useFlow()
  const own = modules.filter(({ builtIn, testbench }) => !builtIn && !testbench)
  const file = own.find((other) => other.name === module)?.file

  return (
    <li className="flex flex-wrap items-center gap-1 sm:flex-nowrap">
      <Input
        value={name}
        aria-label="Name in the registry"
        autoComplete="off"
        className="h-8 w-full min-w-0 grow sm:w-0"
        onChange={(event) => onChange({ name: event.target.value })}
      />
      <select
        value={module ?? ""}
        aria-label={`Verilog module of ${name}`}
        className={cn(
          "h-8 w-36 min-w-0 shrink-0 rounded-lg border bg-background px-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
          module ? "font-mono" : "text-muted-foreground"
        )}
        onChange={(event) =>
          onChange({ module: event.target.value || undefined })
        }
      >
        <option value="">No module</option>
        {module && !file && (
          <option value={module}>{module} (not in rtl)</option>
        )}
        {own.map((other) => (
          <option key={other.name}>{other.name}</option>
        ))}
      </select>
      <IconButton
        title={file ? `Save and open ${file}` : "Choose a module first"}
        disabled={!file}
        onClick={() => file && onCode(file)}
      >
        <CodeIcon />
      </IconButton>
      <IconButton
        title={
          file
            ? `Save and test the behavior of ${module}`
            : "Choose a module first"
        }
        disabled={!file}
        onClick={() => module && onBehavior(module)}
      >
        <ScanEyeIcon />
      </IconButton>
      <IconButton title={`Remove ${name} from the registry`} onClick={onDelete}>
        <Trash2Icon />
      </IconButton>
    </li>
  )
}
