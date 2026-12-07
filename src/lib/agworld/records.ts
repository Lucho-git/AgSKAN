// src/lib/agworld/records.ts
// AgSKAN field records, before they go anywhere: naming the machine, guessing
// the kind of work, and joining trail records into one job per field.
// Pure: no network, no database.

import type { AgskanRecord } from "./handover"

const MACHINE_NAMES: Record<string, string> = {
  SelfPropelledBoomspray: "Self-propelled boomspray",
  TowBehindBoomspray: "Tow-behind boomspray",
  ThreePointBoomspray: "Three-point boomspray",
  HeaderDuals: "Header",
  HeaderSingles: "Header",
  HeaderTracks: "Header",
  CombineHarvester: "Header",
  FourWheelDriveChaserBin: "Chaser bin",
  FrontWheelChaserBin: "Chaser bin",
  FourWheelDriveTractor: "Tractor",
  SimpleTractor: "Tractor",
  TowBetweenSeeder: "Seeder",
  TowBehindSeeder: "Seeder",
  TowBehindSeederTracks: "Seeder",
  SelfPropelledSwather: "Swather",
  SelfPropelledMower: "Mower",
  FarmUte: "Ute",
  Pointer: "Phone",
}

/** "SelfPropelledBoomspray" → "Self-propelled boomspray". */
export function machineName(
  vehicleType: string | null | undefined,
): string | null {
  if (!vehicleType) return null
  if (MACHINE_NAMES[vehicleType]) return MACHINE_NAMES[vehicleType]
  const words = vehicleType.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** What kind of Agworld job a machine most likely did. */
export function likelyWork(vehicleType: string | null | undefined): string {
  const t = (vehicleType ?? "").toLowerCase()
  if (t.includes("boomspray")) return "Spraying"
  if (t.includes("spreader")) return "Spreading"
  if (t.includes("seeder")) return "Seeding"
  if (t.includes("header") || t.includes("combine")) return "Harvest"
  if (t.includes("chaser")) return "Harvest (chaser)"
  if (t.includes("swather") || t.includes("mower")) return "Cutting"
  if (t.includes("baler")) return "Baling"
  return "Other"
}

const uniq = (list: Array<string | null>) => [
  ...new Set(list.filter((x): x is string => !!x)),
]

/**
 * Join records into jobs: the same kind of work in the same field, with no
 * more than `gapDays` between one record ending and the next starting. Two
 * headers in a field over two days become one harvest job for that field.
 */
export function groupRecords(
  records: AgskanRecord[],
  gapDays = 2,
): AgskanRecord[] {
  const gap = gapDays * 86_400_000
  const open = new Map<string, AgskanRecord[]>()
  const groups: AgskanRecord[][] = []
  const byStart = [...records].sort((a, b) =>
    a.startTime.localeCompare(b.startTime),
  )
  for (const r of byStart) {
    const key = `${r.fieldId ?? r.fieldName}|${likelyWork(r.vehicleType)}`
    const current = open.get(key)
    const lastEnd = current
      ? Math.max(
          ...current.map((x) => new Date(x.endTime ?? x.startTime).getTime()),
        )
      : -Infinity
    if (current && new Date(r.startTime).getTime() - lastEnd <= gap) {
      current.push(r)
    } else {
      const fresh = [r]
      open.set(key, fresh)
      groups.push(fresh)
    }
  }
  const sum = (
    list: AgskanRecord[],
    pick: (r: AgskanRecord) => number | null,
  ) => {
    const total = list.reduce((s, r) => s + (pick(r) ?? 0), 0)
    return total ? Math.round(total * 10_000) / 10_000 : null
  }
  return groups
    .map((parts): AgskanRecord => {
      if (parts.length === 1) return parts[0]
      const first = parts[0]
      const ends = parts
        .map((p) => p.endTime)
        .filter((x): x is string => !!x)
        .sort()
      const widths = uniq(
        parts.map((p) => (p.swathWidth !== null ? String(p.swathWidth) : null)),
      )
      // Two headers of different widths read "Header 12 m + Header 15 m".
      const machines = uniq(
        parts.map((p) =>
          p.machine && widths.length > 1 && p.swathWidth
            ? `${p.machine} ${p.swathWidth} m`
            : p.machine,
        ),
      )
      return {
        ...first,
        endTime: ends.length === parts.length ? ends[ends.length - 1] : null,
        durationSeconds: sum(parts, (p) => p.durationSeconds),
        areaHa: sum(parts, (p) => p.areaHa),
        distanceKm: sum(parts, (p) => p.distanceKm),
        operatorName: uniq(parts.map((p) => p.operatorName)).join(", ") || null,
        machine: machines.join(" + ") || null,
        swathWidth: widths.length === 1 ? first.swathWidth : null,
        intervals: parts
          .flatMap((p) =>
            p.intervals.length
              ? p.intervals
              : [
                  {
                    entry_time: p.startTime,
                    exit_time: p.endTime ?? p.startTime,
                    area_hectares: p.areaHa ?? undefined,
                    duration_seconds: p.durationSeconds ?? undefined,
                  },
                ],
          )
          .sort((a, b) => a.entry_time.localeCompare(b.entry_time)),
        path: null,
        parts,
      }
    })
    .sort((a, b) => b.startTime.localeCompare(a.startTime))
}
