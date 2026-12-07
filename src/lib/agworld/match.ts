// src/lib/agworld/match.ts
// Lining AgSKAN's fields up with Agworld's by shape, then by name.
// Nothing is stored: there is no saved link between the two, so the match is
// worked out each time from the boundaries themselves.

export interface Shape {
  id: string
  name: string
  boundary: any | null
  areaHa: number | null
}

export interface FieldMatch {
  agworldId: string
  agskanId: string | null
  how: "shape" | "name" | null
  /** AgSKAN area over Agworld area, minus one. 0.03 means AgSKAN's is 3% bigger. */
  areaDiff: number | null
}

/** Each polygon as [outer, ...holes], whatever GeoJSON wrapper it came in. */
export function polygonsOf(g: any): number[][][][] {
  if (!g) return []
  if (g.type === "Feature") return polygonsOf(g.geometry)
  if (g.type === "Polygon") return [g.coordinates]
  if (g.type === "MultiPolygon") return g.coordinates
  if (g.type === "GeometryCollection")
    return (g.geometries ?? []).flatMap(polygonsOf)
  return []
}

function ringArea(ring: number[][]): number {
  let a = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
  }
  return a / 2
}

/** Centre of the largest part of a shape. */
export function centroid(g: any): [number, number] | null {
  let best: number[][] | null = null
  let bestArea = 0
  for (const poly of polygonsOf(g)) {
    const outer = poly[0]
    if (!outer || outer.length < 3) continue
    const a = Math.abs(ringArea(outer))
    if (a > bestArea) {
      bestArea = a
      best = outer
    }
  }
  if (!best) return null
  const signed = ringArea(best)
  if (!signed) return [best[0][0], best[0][1]]
  let cx = 0
  let cy = 0
  for (let i = 0, j = best.length - 1; i < best.length; j = i++) {
    const cross = best[j][0] * best[i][1] - best[i][0] * best[j][1]
    cx += (best[j][0] + best[i][0]) * cross
    cy += (best[j][1] + best[i][1]) * cross
  }
  return [cx / (6 * signed), cy / (6 * signed)]
}

function inRing(ring: number[][], x: number, y: number): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0]
    const yi = ring[i][1]
    const xj = ring[j][0]
    const yj = ring[j][1]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
      inside = !inside
  }
  return inside
}

/** Is the point inside the shape (and not in one of its holes)? */
export function contains(g: any, point: [number, number] | null): boolean {
  if (!point) return false
  for (const poly of polygonsOf(g)) {
    if (!poly[0] || !inRing(poly[0], point[0], point[1])) continue
    if (poly.slice(1).some((hole) => inRing(hole, point[0], point[1]))) continue
    return true
  }
  return false
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ")

/**
 * For every Agworld field, the AgSKAN field that sits on the same ground.
 * A shape match is one field's centre lying inside the other; where several
 * qualify the nearest centre wins. Fields with no shape match fall back to an
 * exact name match.
 */
export function matchFields(agworld: Shape[], agskan: Shape[]): FieldMatch[] {
  const skan = agskan.map((s) => ({ shape: s, centre: centroid(s.boundary) }))
  const byName = new Map<string, Shape>()
  for (const s of agskan)
    if (!byName.has(norm(s.name))) byName.set(norm(s.name), s)

  return agworld.map((aw) => {
    const centre = centroid(aw.boundary)
    let pick: Shape | null = null
    let how: FieldMatch["how"] = null
    if (centre) {
      let nearest = Infinity
      for (const s of skan) {
        if (!s.centre) continue
        if (
          !contains(s.shape.boundary, centre) &&
          !contains(aw.boundary, s.centre)
        )
          continue
        const d =
          (s.centre[0] - centre[0]) ** 2 + (s.centre[1] - centre[1]) ** 2
        if (d < nearest) {
          nearest = d
          pick = s.shape
        }
      }
      if (pick) how = "shape"
    }
    if (!pick) {
      pick = byName.get(norm(aw.name)) ?? null
      if (pick) how = "name"
    }
    const areaDiff =
      pick?.areaHa && aw.areaHa ? pick.areaHa / aw.areaHa - 1 : null
    return { agworldId: aw.id, agskanId: pick?.id ?? null, how, areaDiff }
  })
}

/** Areas within this share of each other count as the same. */
export const AREA_TOLERANCE = 0.05
