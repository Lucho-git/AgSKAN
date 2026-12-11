// src/lib/agworld/format.ts
// Turning Agworld's values into words a farmer would read.

export interface Quantity {
  scalar: number | string
  units: string
}

export function isQuantity(v: unknown): v is Quantity {
  return (
    !!v &&
    typeof v === "object" &&
    "scalar" in (v as any) &&
    "units" in (v as any)
  )
}

export function scalar(v: unknown): number | null {
  if (isQuantity(v)) {
    const n = Number(v.scalar)
    return Number.isFinite(n) ? n : null
  }
  if (typeof v === "number") return Number.isFinite(v) ? v : null
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/** 1234.5 → "1,234.5". Trailing zeros dropped. */
export function num(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–"
  return n.toLocaleString("en-AU", {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  })
}

/** `{scalar: 120, units: "ha"}` → "120 ha"; dollars become "$3,054" or "$25.45/ha". */
export function qty(v: unknown, digits = 2): string {
  if (v === null || v === undefined) return "–"
  if (!isQuantity(v)) return typeof v === "number" ? num(v, digits) : String(v)
  const n = scalar(v)
  if (n === null) return "–"
  const units = v.units
  if (units === "dollar") return money(n, digits)
  if (units.startsWith("dollar/")) return money(n, digits) + units.slice(6)
  if (units === "each") return num(n, 0)
  return `${num(n, digits)} ${units}`
}

/** "$3,054" for whole dollars, "$3,796.80" otherwise; more places only if asked. */
export function money(n: number, digits = 2): string {
  const whole = Math.abs(n - Math.round(n)) < 0.005
  return (
    "$" +
    n.toLocaleString("en-AU", {
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: whole ? 0 : Math.max(2, digits),
    })
  )
}

/** A cost that is zero or missing reads as "–" rather than "$0". */
export function cost(v: unknown, digits = 2): string {
  const n = scalar(v)
  return n ? qty(v, digits) : "–"
}

const DATE: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  year: "numeric",
}
const TIME: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" }

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "–"
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "–" : d.toLocaleDateString("en-AU", DATE)
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "–"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "–"
  return (
    d.toLocaleDateString("en-AU", DATE) +
    ", " +
    d.toLocaleTimeString("en-AU", TIME)
  )
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "–"
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "–" : d.toLocaleTimeString("en-AU", TIME)
}

/** "3h 35m", "45m". */
export function fmtDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds < 0) return "–"
  const mins = Math.round(seconds / 60)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

export function ago(iso: string | number | null | undefined): string {
  if (!iso) return "–"
  const t = typeof iso === "number" ? iso : new Date(iso).getTime()
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  if (s < 60) return "just now"
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 30 * 86400) return `${Math.floor(s / 86400)} d ago`
  return new Date(t).toLocaleDateString("en-AU", DATE)
}

/**
 * Agworld stores a job entered by date alone as start = finish. One entered
 * with a clock time, or sent by a machine, has a real duration.
 */
export function isDateOnly(
  started: string | null,
  completed: string | null,
): boolean {
  return !!started && started === completed
}

// --- Job kinds and statuses ---

export type JobKind = "plan" | "work_order" | "recommendation" | "actual"

export const JOB_KINDS: Record<
  JobKind,
  {
    label: string
    plural: string
    path: string
    type: string
    prefix: string
    dateAttr: string
  }
> = {
  plan: {
    label: "Plan",
    plural: "Plans",
    path: "/plans",
    type: "plans",
    prefix: "PLN",
    dateAttr: "due_at",
  },
  work_order: {
    label: "Work order",
    plural: "Work orders",
    path: "/work-orders",
    type: "work-orders",
    prefix: "WOR",
    dateAttr: "due_at",
  },
  recommendation: {
    label: "Recommendation",
    plural: "Recommendations",
    path: "/recommendations",
    type: "recommendations",
    prefix: "REC",
    dateAttr: "due_at",
  },
  actual: {
    label: "Actual",
    plural: "Actuals",
    path: "/actuals",
    type: "actuals",
    prefix: "ACT",
    dateAttr: "completed_at",
  },
}

export function kindOfId(id: string | null | undefined): JobKind | null {
  if (!id) return null
  const prefix = id.slice(0, 3)
  const hit = (Object.keys(JOB_KINDS) as JobKind[]).find(
    (k) => JOB_KINDS[k].prefix === prefix,
  )
  return hit ?? null
}

export const STATUS: Record<
  string,
  {
    label: string
    tone: "open" | "progress" | "done" | "part" | "off"
    meaning: string
  }
> = {
  todo: {
    label: "To do",
    tone: "open",
    meaning: "Nothing recorded against it yet",
  },
  in_progress: {
    label: "In progress",
    tone: "progress",
    meaning: "Some area done, under 95%",
  },
  closed_fully: {
    label: "Done",
    tone: "done",
    meaning: "Every field at 95% or more",
  },
  closed_partially: {
    label: "Closed in part",
    tone: "part",
    meaning: "Closed by hand before reaching 95%",
  },
  closed_discarded: {
    label: "Discarded",
    tone: "off",
    meaning: "Closed with nothing done",
  },
  done: { label: "Recorded", tone: "done", meaning: "A completed job" },
}

export const OPEN_STATUSES = ["todo", "in_progress"]

/** Earliest due first; a job with no date goes last; then by name. */
export function byDue(
  a: { dueAt: string | null; name: string; id: string },
  b: { dueAt: string | null; name: string; id: string },
): number {
  const ta = a.dueAt ? Date.parse(a.dueAt) : NaN
  const tb = b.dueAt ? Date.parse(b.dueAt) : NaN
  const hasA = Number.isFinite(ta)
  const hasB = Number.isFinite(tb)
  if (hasA && hasB && ta !== tb) return ta - tb
  if (hasA !== hasB) return hasA ? -1 : 1
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
}

/** Agworld's rule: a plan closes itself once actuals cover this share of its area. */
export const CLOSE_AT = 0.95

/** Short, stable tail of an Agworld id, for showing beside a name. */
export function shortId(id: string | null | undefined): string {
  if (!id) return ""
  return id.length > 10 ? id.slice(0, 3) + "…" + id.slice(-5) : id
}
