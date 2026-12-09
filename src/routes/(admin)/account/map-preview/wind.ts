/**
 * The wind, drawn moving over the map: fine, short wisps that drift the way
 * the wind is blowing, a little faster and longer the harder it blows. It
 * is meant to sit quietly over the paddocks, not to be the picture.
 *
 * It is the wind right now from the forecast model, asked for at a handful
 * of places across what the map is showing and blended between them. Over
 * one farm that is close to one wind everywhere; zoomed out it bends.
 *
 * It is a canvas of its own laid over the map (under the map's markers),
 * not a map layer: it never touches the map's style and takes no taps. Each
 * wisp belongs to a place on the ground, so when the map is dragged, turned
 * or zoomed the wisps go with it and carry on blowing.
 */
import type { LngLat } from "$lib/components/mapnext/geo"
import { loadWind, type WindAt } from "./weather"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MapLike = any

type Sample = WindAt & {
  /** Where it is on the screen, and which way it blows there (unit). */
  x: number
  y: number
  u: number
  v: number
}
type Speck = {
  /** Where it is on the screen, and on the ground. */
  x: number
  y: number
  lng: number
  lat: number
  age: number
  life: number
}

/** `tell` is given the wind at the middle of the map whenever it is read. */
export function createWind(
  map: MapLike,
  tell: (wind: { speed: number; from: number } | null) => void,
) {
  let canvas: HTMLCanvasElement | null = null
  let ctx: CanvasRenderingContext2D | null = null
  let frame = 0
  let last = 0
  let running = false
  let asked = ""
  let later: ReturnType<typeof setTimeout> | undefined
  let samples: Sample[] = []
  let specks: Speck[] = []
  let width = 0
  let height = 0
  let dpr = 1
  let zoomWas = 0

  function size() {
    if (!canvas) return
    const box = map.getContainer() as HTMLElement
    width = box.clientWidth
    height = box.clientHeight
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    zoomWas = map.getZoom()
    // (A scattering: about one wisp to a matchbox of screen.)
    const count = Math.max(
      45,
      Math.min(220, Math.round((width * height) / 8500)),
    )
    specks = Array.from({ length: count }, () => speck(true))
  }
  const speck = (anywhere: boolean): Speck => {
    const x = Math.random() * width
    const y = Math.random() * height
    const at = map.unproject([x, y])
    return {
      x,
      y,
      lng: at.lng,
      lat: at.lat,
      age: anywhere ? Math.floor(Math.random() * 60) : 0,
      life: 60 + Math.random() * 90,
    }
  }

  /** Where each reading is on the screen now, and which way it blows. */
  function place() {
    const turn = map.getBearing()
    samples = samples.map((sample) => {
      const at = map.project(sample.at)
      // (It blows TO the far side of where it comes from.)
      const to = ((sample.from + 180 - turn) * Math.PI) / 180
      return { ...sample, x: at.x, y: at.y, u: Math.sin(to), v: -Math.cos(to) }
    })
  }
  /** The wind at a point of the screen, blended from the readings. */
  function windAt(x: number, y: number) {
    if (samples.length === 1) return samples[0]
    let u = 0
    let v = 0
    let speed = 0
    let total = 0
    for (const sample of samples) {
      const weight = 1 / ((sample.x - x) ** 2 + (sample.y - y) ** 2 + 2500)
      u += sample.u * weight
      v += sample.v * weight
      speed += sample.speed * weight
      total += weight
    }
    const long = Math.hypot(u, v) || 1
    return { u: u / long, v: v / long, speed: speed / total }
  }

  async function read() {
    const edge = map.getBounds()
    const west = edge.getWest()
    const east = edge.getEast()
    const south = edge.getSouth()
    const north = edge.getNorth()
    // A three by three of places across the view; over a farm they are
    // all the one square of the model, and one is asked for.
    const points: LngLat[] = []
    const seen = new Set<string>()
    for (const across of [0.5, 0.1, 0.9])
      for (const up of [0.5, 0.1, 0.9]) {
        const at: LngLat = [
          Number((west + (east - west) * across).toFixed(2)),
          Number((south + (north - south) * up).toFixed(2)),
        ]
        const key = at.join()
        if (!seen.has(key)) {
          seen.add(key)
          points.push(at)
        }
      }
    const key = points.map((point) => point.join()).join(";")
    if (key === asked && samples.length) {
      place()
      return
    }
    asked = key
    try {
      const wind = await loadWind(points)
      if (!running || asked !== key) return
      samples = wind.map((one) => ({ ...one, x: 0, y: 0, u: 0, v: 0 }))
      place()
      // (The first place asked for is the middle of the map.)
      tell(wind[0] ? { speed: wind[0].speed, from: wind[0].from } : null)
    } catch {
      // (No wind to draw: the wisps stay as they were, or absent.)
      asked = ""
    }
  }

  /**
   * Draw every wisp whole: it grows from a point as it sets off, runs at
   * its length, and draws back in as it dies. With `advance` they also
   * move on a step (without it they are only redrawn where they now are).
   */
  function paint(advance: boolean) {
    if (!ctx || !canvas) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (!samples.length) return
    ctx.beginPath()
    for (let i = 0; i < specks.length; i++) {
      const one = specks[i]
      const wind = windAt(one.x, one.y)
      const step = 0.35 + wind.speed * 0.06
      if (advance) {
        one.x += wind.u * step
        one.y += wind.v * step
        one.age++
        if (
          one.age > one.life ||
          one.x < 0 ||
          one.y < 0 ||
          one.x > width ||
          one.y > height
        ) {
          specks[i] = speck(false)
          continue
        }
        const at = map.unproject([one.x, one.y])
        one.lng = at.lng
        one.lat = at.lat
      }
      const long = Math.min(one.age, one.life - one.age, 12) * step
      if (long < 0.5) continue
      ctx.moveTo((one.x - wind.u * long) * dpr, (one.y - wind.v * long) * dpr)
      ctx.lineTo(one.x * dpr, one.y * dpr)
    }
    // A faint dark edge under a fine pale line, so it reads on stubble and
    // on scrub without shouting on either.
    ctx.lineCap = "round"
    ctx.strokeStyle = "rgba(12, 24, 16, 0.2)"
    ctx.lineWidth = 2.4 * dpr
    ctx.stroke()
    ctx.strokeStyle = "rgba(255, 255, 255, 0.6)"
    ctx.lineWidth = 1.1 * dpr
    ctx.stroke()
  }

  function draw(now: number) {
    frame = requestAnimationFrame(draw)
    // (Thirty frames a second is plenty, and half the battery.)
    if (now - last < 30) return
    last = now
    paint(true)
  }

  /**
   * The map has moved under the wisps: each is put back over its own place
   * on the ground, in the same frame the map is drawn in, so they travel
   * with it. Those that have left the screen start again somewhere on it.
   */
  const onMove = () => {
    if (!specks.length) return
    place()
    const zoom = map.getZoom()
    const scale = 2 ** (zoom - zoomWas)
    zoomWas = zoom
    // (Zooming out draws them together in the middle: enough of them are
    // scattered afresh to keep the whole screen covered.)
    const lost = scale < 1 ? 1 - scale * scale : 0
    for (let i = 0; i < specks.length; i++) {
      const one = specks[i]
      if (lost && Math.random() < lost) {
        specks[i] = speck(true)
        continue
      }
      const at = map.project([one.lng, one.lat])
      if (at.x < 0 || at.y < 0 || at.x > width || at.y > height) {
        specks[i] = speck(true)
        continue
      }
      one.x = at.x
      one.y = at.y
    }
    paint(false)
  }
  const onStill = () => {
    // (Settled somewhere new: the wind there is asked for.)
    clearTimeout(later)
    later = setTimeout(read, 500)
  }
  const onSize = () => {
    size()
    place()
  }

  return {
    start() {
      if (running) return
      running = true
      canvas = document.createElement("canvas")
      canvas.className = "mn-wind"
      canvas.setAttribute("aria-hidden", "true")
      canvas.style.cssText =
        "position:absolute;top:0;left:0;pointer-events:none;"
      // Straight after the map's own canvas: over the map, under its markers.
      const under = map.getCanvas() as HTMLCanvasElement
      under.parentNode?.insertBefore(canvas, under.nextSibling)
      ctx = canvas.getContext("2d")
      size()
      map.on("move", onMove)
      map.on("moveend", onStill)
      map.on("resize", onSize)
      read()
      frame = requestAnimationFrame(draw)
    },
    stop() {
      if (!running) return
      running = false
      cancelAnimationFrame(frame)
      clearTimeout(later)
      map.off("move", onMove)
      map.off("moveend", onStill)
      map.off("resize", onSize)
      canvas?.remove()
      canvas = null
      ctx = null
      samples = []
      specks = []
      asked = ""
      tell(null)
    },
  }
}
