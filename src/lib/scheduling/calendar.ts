import { addDays, daysBetween, type Step } from "@/lib/scheduling/plan"

// The weeks of a month and where the steps are in them. Days are written as
// 2026-12-16 and months as 2026-12.

export const monthOf = (day: string) => day.slice(0, 7)

export function addMonths(month: string, count: number) {
  const [year, number] = month.split("-").map(Number)
  return new Date(Date.UTC(year, number - 1 + count, 1))
    .toISOString()
    .slice(0, 7)
}

export const monthText = (month: string) =>
  new Date(`${month}-01`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })

// From Monday to Sunday, with the days of other months that are next to it.
export function weeksOf(month: string) {
  const first = `${month}-01`
  const last = addDays(`${addMonths(month, 1)}-01`, -1)
  const weeks: string[][] = []
  let day = addDays(first, -((new Date(first).getUTCDay() + 6) % 7))
  while (day <= last) {
    const monday = day
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(monday, index)))
    day = addDays(monday, 7)
  }
  return weeks
}

// The part of a step that is in one week. Columns and lanes start at 0.
export type Bar = {
  step: Step
  from: number
  to: number
  lane: number
  isStart: boolean
  isEnd: boolean
}

export function barsOf(week: string[], steps: Step[]): Bar[] {
  const [monday] = week
  const sunday = week[6]
  const lanes: number[] = [] // the last column that is used in each
  return steps
    .flatMap((step) => {
      const { start, due } = step
      if (!start || !due || start > sunday || due < monday) return []
      return [{ step, start, due }]
    })
    .sort(
      (a, b) => a.start.localeCompare(b.start) || b.due.localeCompare(a.due)
    )
    .map(({ step, start, due }) => {
      const from = Math.max(daysBetween(monday, start), 0)
      const to = Math.min(daysBetween(monday, due), 6)
      let lane = lanes.findIndex((last) => last < from)
      if (lane === -1) lane = lanes.length
      lanes[lane] = to
      return {
        step,
        from,
        to,
        lane,
        isStart: start >= monday,
        isEnd: due <= sunday,
      }
    })
}
