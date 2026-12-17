// src/lib/utils/adminChart.ts
export interface ChartColumn {
  /** Under the column. Empty for none. */
  label: string
  /** Names the column in the tooltip and table. */
  title: string
  /** One value per series. */
  values: number[]
  /** Drawn below the line and taken off the values. */
  cost?: number
  /** Printed above the column. */
  cap?: string
  note?: string
}

/** 0 up to a round number at or above `max`, in two or three steps. */
export function niceTicks(max: number): number[] {
  const power = 10 ** Math.floor(Math.log10(max))
  const step =
    [0.5, 1, 2, 2.5, 5].map((m) => m * power).find((s) => max / s <= 3) ??
    5 * power
  const whole = Math.max(1, Math.ceil(step))
  const count = Math.ceil(max / whole)
  return Array.from({ length: count + 1 }, (_, i) => i * whole)
}
