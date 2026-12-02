/**
 * The wind, drawn moving over the map: short streaks that drift the way the
 * wind is blowing, faster and longer the harder it blows (the picture the
 * wind maps people already know use).
 *
 * It is the wind right now from the forecast model, asked for at a handful
 * of places across what the map is showing and blended between them. Over
 * one farm that is close to one wind everywhere; zoomed out it bends.
 *
 * It is a canvas of its own laid over the map (under the map's markers),
 * not a map layer: it never touches the map's style, takes no taps, and is
 * wiped while the map is being moved and picks up again when it stops.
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
type Speck = { x: number; y: number; age: number; life: number }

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
  let moving = false
  let asked = ""
  let later: ReturnType<typeof setTimeout> | undefined
  let samples: Sample[] = []
  let specks: Speck[] = []
  let width = 0
  let height = 0
  let dpr = 1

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
    // (About one streak to a thumbnail of screen.)
    const count = Math.max(
      90,
      Math.min(380, Math.round((width * height) / 5200)),
    )
    specks = Array.from({ length: count }, () => speck(true))
  }
  const speck = (anywhere: boolean): Speck => ({
    x: Math.random() * width,
    y: Math.random() * height,
    age: anywhere ? Math.floor(Math.random() * 60) : 0,
    life: 50 + Math.random() * 80,
  })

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
      // (No wind to draw: the streaks stay as they were, or absent.)
      asked = ""
    }
  }

  function draw(now: number) {
    frame = requestAnimationFrame(draw)
    // (Thirty frames a second is plenty, and half the battery.)
    if (now - last < 30 || !ctx || !canvas) return
    last = now
    if (moving || !samples.length) return
    // Each streak is drawn whole, every frame: it grows from a point as it
    // sets off, runs at its length, and draws back in as it dies.
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.beginPath()
    for (let i = 0; i < specks.length; i++) {
      const one = specks[i]
      const wind = windAt(one.x, one.y)
      const step = 0.5 + wind.speed * 0.11
      const x = one.x + wind.u * step
      const y = one.y + wind.v * step
      const long = Math.min(one.age, one.life - one.age, 14) * step
      ctx.moveTo((x - wind.u * long) * dpr, (y - wind.v * long) * dpr)
      ctx.lineTo(x * dpr, y * dpr)
      one.x = x
      one.y = y
      one.age++
      if (one.age > one.life || x < 0 || y < 0 || x > width || y > height)
        specks[i] = speck(false)
    }
    // A dark edge under a pale line, so it reads on stubble and on scrub.
    ctx.lineCap = "round"
    ctx.strokeStyle = "rgba(12, 24, 16, 0.4)"
    ctx.lineWidth = 3.2 * dpr
    ctx.stroke()
    ctx.strokeStyle = "rgba(255, 255, 255, 0.92)"
    ctx.lineWidth = 1.5 * dpr
    ctx.stroke()
  }

  const wipe = () => {
    if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height)
  }
  const onMove = () => {
    if (!moving) wipe()
    moving = true
  }
  const onStill = () => {
    moving = false
    place()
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
      asked = ""
      tell(null)
    },
  }
}
