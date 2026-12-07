// src/lib/agworld/coverage.ts
// A flat picture of a field and the trail driven in it: used for the report,
// the layer preview and the field thumbnails. No map tiles involved.

export interface Bounds {
  west: number
  south: number
  east: number
  north: number
}

function geometryOf(g: any): any {
  if (!g) return null
  if (g.type === "Feature") return g.geometry
  return g
}

/** Outer and inner rings of a Polygon or MultiPolygon. */
export function ringsOf(g: any): number[][][] {
  const geom = geometryOf(g)
  if (!geom) return []
  if (geom.type === "Polygon") return geom.coordinates
  if (geom.type === "MultiPolygon") return geom.coordinates.flat()
  if (geom.type === "GeometryCollection")
    return (geom.geometries ?? []).flatMap(ringsOf)
  return []
}

/** Each stretch of a LineString or MultiLineString. */
export function linesOf(g: any): number[][][] {
  const geom = geometryOf(g)
  if (!geom) return []
  if (geom.type === "LineString") return [geom.coordinates]
  if (geom.type === "MultiLineString") return geom.coordinates
  if (geom.type === "GeometryCollection")
    return (geom.geometries ?? []).flatMap(linesOf)
  return []
}

export function boundsOf(...parts: number[][][][]): Bounds | null {
  let west = Infinity
  let south = Infinity
  let east = -Infinity
  let north = -Infinity
  for (const part of parts) {
    for (const line of part) {
      for (const p of line) {
        if (p[0] < west) west = p[0]
        if (p[0] > east) east = p[0]
        if (p[1] < south) south = p[1]
        if (p[1] > north) north = p[1]
      }
    }
  }
  return Number.isFinite(west) ? { west, south, east, north } : null
}

export function centreOf(b: Bounds | null): [number, number] | null {
  return b ? [(b.west + b.east) / 2, (b.south + b.north) / 2] : null
}

export interface Picture {
  width: number
  height: number
  /** SVG path data for the field outline(s). */
  field: string
  /** SVG path data for the trail. */
  trail: string
  /** Trail stroke width in picture units, so it is the machine's width on the ground. */
  stroke: number
  bounds: Bounds
}

const M_PER_DEG = 111_320

/**
 * Lay a field and a trail out on a flat picture `width` units wide.
 * East-west is squeezed by cos(latitude) so shapes keep their proportions.
 */
export function drawCoverage(opts: {
  boundary: any | null
  path: any | null
  swathM: number | null
  width?: number
  pad?: number
}): Picture | null {
  const rings = ringsOf(opts.boundary)
  const lines = linesOf(opts.path)
  const bounds = boundsOf(rings, rings.length ? [] : lines) ?? boundsOf(lines)
  if (!bounds) return null
  const width = opts.width ?? 600
  const pad = opts.pad ?? 12
  const k = Math.cos((((bounds.south + bounds.north) / 2) * Math.PI) / 180)
  const spanX = Math.max((bounds.east - bounds.west) * k, 1e-9)
  const spanY = Math.max(bounds.north - bounds.south, 1e-9)
  const scale = (width - pad * 2) / spanX
  const height = Math.max(40, Math.round(spanY * scale + pad * 2))
  const xy = (p: number[]) =>
    `${(pad + (p[0] - bounds.west) * k * scale).toFixed(1)},${(pad + (bounds.north - p[1]) * scale).toFixed(1)}`
  const d = (line: number[][], close: boolean) =>
    line.length ? "M" + line.map(xy).join("L") + (close ? "Z" : "") : ""
  const metresPerUnit = M_PER_DEG / scale
  return {
    width,
    height,
    field: rings.map((r) => d(r, true)).join(""),
    trail: lines.map((l) => d(l, false)).join(""),
    stroke: Math.max(1, (opts.swathM ?? 0) / metresPerUnit),
    bounds,
  }
}

/** The same picture as a PNG data URL, as a layer upload would need it. */
export async function coveragePng(
  picture: Picture,
  colour = "#17a34a",
): Promise<string | null> {
  if (typeof document === "undefined") return null
  const canvas = document.createElement("canvas")
  const ratio = 2
  canvas.width = picture.width * ratio
  canvas.height = picture.height * ratio
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  ctx.scale(ratio, ratio)
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  ctx.strokeStyle = colour
  ctx.globalAlpha = 0.75
  ctx.lineWidth = picture.stroke
  ctx.stroke(new Path2D(picture.trail))
  ctx.globalAlpha = 1
  ctx.strokeStyle = "#111827"
  ctx.lineWidth = 1.5
  ctx.stroke(new Path2D(picture.field))
  return canvas.toDataURL("image/png")
}
