// A job three ways: what Agworld planned, what Agworld recorded, and what
// AgSKAN's trails show, side by side, with what differs picked out.
import { fmtDate, fmtTime, isDateOnly, money, num, scalar } from "./format"
import type { JobFull } from "./jobs"
import type { AgJob } from "./parallels"
import { inputRows, type InputRow, type WorkReport } from "./workReport"

/** Areas this close are the same area. */
export const AREA_SLACK = 0.05
/** Rates this close are the same rate. */
export const RATE_SLACK = 0.03
/** Costs this close are the same cost. */
export const COST_SLACK = 0.05

/** units: the same input with its rate in other units, so not comparable. */
export type InputState = "same" | "rate" | "units" | "added" | "dropped"
export interface InputDiff {
  key: string
  name: string
  kind: "product" | "seeding"
  /** The planned rate, null when the plan does not list it. */
  planned: unknown
  /** The recorded rate, null when no actual lists it. */
  recorded: unknown
  plannedCost: number | null
  recordedCost: number | null
  state: InputState
}

type Lines = Array<Pick<JobFull, "lines" | "area">>
const unitsOf = (rate: unknown) => String((rate as any)?.units ?? "")
const close = (a: number | null, b: number | null, slack: number) =>
  a === null || b === null
    ? a === b
    : Math.abs(a - b) <= slack * Math.max(Math.abs(a), Math.abs(b))

/** The plan's inputs against the actuals': same, another rate, added, dropped. */
export function inputDiffs(plans: Lines, actuals: Lines): InputDiff[] {
  const planned = inputRows(plans)
  const recorded = inputRows(actuals)
  const used = new Set<InputRow>()
  const out: InputDiff[] = []
  for (const row of recorded) {
    const match =
      planned.find((p) => p.item === row.item && !used.has(p)) ??
      planned.find((p) => p.item === row.item) ??
      null
    if (match) used.add(match)
    out.push({
      key: row.key,
      name: row.name,
      kind: row.kind,
      planned: match?.rate ?? null,
      recorded: row.rate,
      plannedCost: match?.cost ?? null,
      recordedCost: row.cost,
      state: !match
        ? "added"
        : unitsOf(match.rate) !== unitsOf(row.rate)
          ? "units"
          : close(scalar(match.rate), scalar(row.rate), RATE_SLACK)
            ? "same"
            : "rate",
    })
  }
  for (const row of planned)
    if (!used.has(row))
      out.push({
        key: `plan|${row.key}`,
        name: row.name,
        kind: row.kind,
        planned: row.rate,
        recorded: null,
        plannedCost: row.cost,
        recordedCost: null,
        state: "dropped",
      })
  return out
}

export type DiffTone = "" | "same" | "differs" | "adds"
export interface DiffRow {
  id:
    | "when"
    | "area"
    | "who"
    | "machine"
    | "weather"
    | "inputs"
    | "cost"
    | "path"
  label: string
  plan: string
  actual: string
  agskan: string
  /** What stands out, in a few words. */
  note: string
  /** same: they agree. differs: they do not. adds: only AgSKAN has it. */
  tone: DiffTone
}
export interface Comparison {
  hasPlan: boolean
  hasActual: boolean
  rows: DiffRow[]
  inputs: InputDiff[]
  /** Rows where the records and the trails disagree. */
  differs: number
  /** Rows only AgSKAN can fill. */
  adds: number
}

export const NONE = "Not recorded"
const READING = "Reading…"

/** An actual entered with clock times, not a date alone. */
export const isTimed = (a: AgJob) =>
  !!a.row.startedAt &&
  !!a.row.completedAt &&
  !isDateOnly(a.row.startedAt, a.row.completedAt)
/** The day an actual was done, or the days it ran from and to. */
export const dayOf = (a: AgJob) => {
  const from = fmtDate(a.row.startedAt ?? a.row.completedAt)
  const to = fmtDate(a.row.completedAt ?? a.row.startedAt)
  return from === to ? to : `${from} to ${to}`
}

const DAY = 86_400_000
const dayStart = (t: number) => new Date(t).setHours(0, 0, 0, 0)
const dm = (t: number) =>
  new Date(t).toLocaleDateString("en-AU", { day: "numeric", month: "short" })
const hm = (t: number) =>
  new Date(t)
    .toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" })
    .replace(" ", "")
const span = (a: number, b: number) =>
  dayStart(a) === dayStart(b)
    ? `${dm(a)}, ${hm(a)} to ${hm(b)}`
    : `${dm(a)} ${hm(a)} to ${dm(b)} ${hm(b)}`
const uniq = (list: string[]) => [...new Set(list)].join(", ")
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`
/** People compared by first name: a trail often carries only that. */
const firsts = (names: string[]) =>
  [
    ...new Set(
      names
        .map((n) => n.trim().toLowerCase().split(/\s+/)[0])
        .filter((n) => !!n),
    ),
  ]
    .sort()
    .join("|")

export interface CompareInput {
  report: WorkReport
  plan: AgJob | null
  /** The plan in full; null while it is being read. */
  planFull: JobFull | null
  actuals: AgJob[]
  /** The actuals read so far. */
  actualFulls: JobFull[]
  /** AgSKAN's machines and weather, as the report words them. */
  machines: string[]
  weather: string
}

export function compare(o: CompareInput): Comparison {
  const { report: r, plan, planFull, actuals, actualFulls } = o
  const hasPlan = !!plan
  const hasActual = actuals.length > 0
  const pWait = hasPlan && !planFull
  const aWait = hasActual && actualFulls.length < actuals.length
  const planSays = (text: string | null | undefined) =>
    !hasPlan ? "–" : pWait ? READING : text || NONE
  const actualSays = (text: string | null | undefined) =>
    !hasActual ? "–" : aWait ? READING : text || NONE
  /** Only AgSKAN has it: nothing recorded, or nothing on the record. */
  const lacking = (text: string | null | undefined) =>
    !hasActual || (!aWait && !text)

  const rows: DiffRow[] = []

  // When
  const timed = hasActual && actuals.every(isTimed)
  const first = hasActual ? actuals[0] : null
  const actualWhen = !first
    ? null
    : actuals.length > 1
      ? `${actuals.length} actuals: ${actuals.map(dayOf).join(", ")}${timed ? "" : ", no times"}`
      : !timed
        ? `${dayOf(first)}, no times`
        : `${fmtDate(first.row.startedAt)} ${fmtTime(first.row.startedAt)} to ${
            fmtDate(first.row.startedAt) === fmtDate(first.row.completedAt)
              ? ""
              : `${fmtDate(first.row.completedAt)} `
          }${fmtTime(first.row.completedAt)}`
  const from = actuals.reduce<number | null>(
    (n, a) => (a.from === null ? n : n === null ? a.from : Math.min(n, a.from)),
    null,
  )
  const to = actuals.reduce<number | null>((n, a) => {
    const t = a.to ?? a.from
    return t === null ? n : n === null ? t : Math.max(n, t)
  }, null)
  const due = plan?.row.dueAt ? new Date(plan.row.dueAt).getTime() : null
  let whenNote = ""
  let whenTone: DiffTone = ""
  if (from !== null && to !== null) {
    const same =
      dayStart(from) === dayStart(r.start) && dayStart(to) === dayStart(r.end)
    whenTone = same ? (timed ? "same" : "adds") : "differs"
    whenNote = same ? (timed ? "" : "AgSKAN adds the times") : "Dates differ"
  } else if (!hasActual) {
    whenTone = "adds"
    if (due !== null && !Number.isNaN(due)) {
      const late = Math.round((dayStart(r.end) - dayStart(due)) / DAY)
      whenNote =
        late === 0
          ? "Finished the day it was due"
          : `Finished ${days(Math.abs(late))} ${late > 0 ? "after" : "before"} it was due`
    }
  }
  rows.push({
    id: "when",
    label: "When",
    plan: planSays(plan?.row.dueAt ? `Due ${fmtDate(plan.row.dueAt)}` : null),
    actual: hasActual ? (actualWhen ?? NONE) : "–",
    agskan: r.stages.length
      ? `${r.stages.length} parts: ${r.stages.map((x) => dm(x.start)).join(", ")}, with times`
      : span(r.start, r.end),
    note: whenNote,
    tone: whenTone,
  })

  // Area
  const planArea = scalar(planFull?.area)
  const actualArea = actualFulls.reduce((n, f) => n + (scalar(f.area) ?? 0), 0)
  const covered = r.ground?.coveredHa ?? null
  const against = actualArea || (!hasActual ? planArea : null) || null
  let areaNote = ""
  let areaTone: DiffTone = ""
  if (aWait || (!hasActual && pWait)) {
    // Still reading: say nothing yet.
  } else if (against && covered !== null) {
    const gap = covered - against
    const agree = Math.abs(gap) <= AREA_SLACK * against
    areaTone = agree ? "same" : "differs"
    areaNote = agree
      ? ""
      : `Trails cover ${num(Math.abs(gap), 1)} ha ${gap < 0 ? "less" : "more"} than ${actualArea ? "recorded" : "planned"}`
  } else if (!against) {
    areaTone = "adds"
  }
  rows.push({
    id: "area",
    label: "Area",
    plan: planSays(planArea ? `${num(planArea, 1)} ha` : null),
    actual: actualSays(actualArea ? `${num(actualArea, 1)} ha` : null),
    agskan:
      covered !== null
        ? `${num(covered, 1)} ha covered`
        : `${num(
            r.crew.reduce((n, c) => n + c.areaHa, 0),
            1,
          )} ha by width × distance`,
    note: areaNote,
    tone: areaTone,
  })

  // Who
  const names = [...new Set(r.crew.map((c) => c.name))]
  const planPeople = planFull?.operators.map((x) => x.name) ?? []
  const actualPeople = actualFulls.flatMap((f) =>
    f.operators.map((x) => x.name),
  )
  const samePeople = firsts(actualPeople) === firsts(names)
  rows.push({
    id: "who",
    label: "Who",
    plan: planSays(uniq(planPeople)),
    actual: actualSays(uniq(actualPeople)),
    agskan: names.join(", "),
    note: aWait || !actualPeople.length || samePeople ? "" : "Names differ",
    tone: aWait
      ? ""
      : lacking(uniq(actualPeople))
        ? "adds"
        : samePeople
          ? "same"
          : "differs",
  })

  // Machine: the names never line up, so only say who has one.
  const planGear = uniq(planFull?.assets.map((x) => x.name) ?? [])
  const actualGear = uniq(
    actualFulls.flatMap((f) => f.assets.map((x) => x.name)),
  )
  rows.push({
    id: "machine",
    label: "Machine",
    plan: planSays(planGear),
    actual: actualSays(actualGear),
    agskan: o.machines.join(", "),
    note: "",
    tone: !aWait && lacking(actualGear) ? "adds" : "",
  })

  // Weather
  const readings = actualFulls.reduce((n, f) => n + f.weather.length, 0)
  const wx = readings ? count(readings, "reading") : null
  rows.push({
    id: "weather",
    label: "Weather",
    plan: hasPlan ? "Not on a plan" : "–",
    actual: actualSays(wx),
    agskan: o.weather || NONE,
    note: "",
    tone: !aWait && lacking(wx) && o.weather ? "adds" : "",
  })

  // Inputs
  const planIn = planFull ? inputRows([planFull]).length : 0
  const actualIn = inputRows(actualFulls).length
  const both = hasPlan && hasActual && !pWait && !aWait
  const inputs = both && planFull ? inputDiffs([planFull], actualFulls) : []
  const changed = {
    rate: inputs.filter((x) => x.state === "rate").length,
    units: inputs.filter((x) => x.state === "units").length,
    added: inputs.filter((x) => x.state === "added").length,
    dropped: inputs.filter((x) => x.state === "dropped").length,
  }
  const inputWords = [
    changed.rate ? `${count(changed.rate, "rate")} changed` : "",
    changed.units ? `${changed.units} in other units` : "",
    changed.added ? `${changed.added} added` : "",
    changed.dropped ? `${changed.dropped} dropped` : "",
  ].filter(Boolean)
  const totalIn = actualIn || planIn
  rows.push({
    id: "inputs",
    label: "Inputs",
    plan: planSays(planIn ? count(planIn, "input") : null),
    actual: actualSays(actualIn ? count(actualIn, "input") : null),
    agskan:
      totalIn && covered !== null
        ? `Totals on the ${num(covered, 1)} ha covered`
        : "Not recorded on a trail",
    note: inputWords.join(", "),
    tone: !both || !inputs.length ? "" : inputWords.length ? "differs" : "same",
  })

  // Cost
  const planCost = scalar(plan?.row.totalCost)
  const actualCost = actuals.reduce(
    (n, a) => n + (scalar(a.row.totalCost) ?? 0),
    0,
  )
  if (planCost || actualCost) {
    const gap = planCost && actualCost ? actualCost - planCost : null
    const agree = gap !== null && Math.abs(gap) <= COST_SLACK * (planCost ?? 0)
    rows.push({
      id: "cost",
      label: "Cost",
      plan: !hasPlan ? "–" : planCost ? money(planCost) : NONE,
      actual: !hasActual ? "–" : actualCost ? money(actualCost) : NONE,
      agskan: "Not recorded on a trail",
      note:
        gap === null || agree
          ? ""
          : `${money(Math.abs(gap), 0)} ${gap > 0 ? "over" : "under"} the plan`,
      tone: gap === null ? "" : agree ? "same" : "differs",
    })
  }

  // Path
  rows.push({
    id: "path",
    label: "Path and overlap",
    plan: hasPlan ? "Not on a plan" : "–",
    actual: hasActual ? NONE : "–",
    agskan: `${num(r.path.metres / 1000, 1)} km driven${
      r.ground
        ? `, ${num(r.ground.overlapShare * 100, 0)}% gone over twice`
        : ""
    }`,
    note: "",
    tone: "adds",
  })

  return {
    hasPlan,
    hasActual,
    rows,
    inputs,
    differs: rows.filter((x) => x.tone === "differs").length,
    adds: rows.filter((x) => x.tone === "adds").length,
  }
}
