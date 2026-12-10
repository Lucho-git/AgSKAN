<script lang="ts">
  // The map for the field replay: every field on the farm to click on, the
  // ground each machine covered drawn at its working width, and the app's own
  // machine drawings driving the field on one shared clock.
  import { onMount, onDestroy, createEventDispatcher } from "svelte"
  import mapboxgl from "mapbox-gl"
  import "mapbox-gl/dist/mapbox-gl.css"
  import { PUBLIC_MAPBOX_ACCESS_TOKEN } from "$env/static/public"
  import VehicleMarker from "$lib/components/mapnext/VehicleMarker.svelte"
  import { machineFor } from "$lib/components/mapnext/machines"
  import {
    clamp,
    easeHeading,
    pixelsPerMetre,
    turn,
  } from "$lib/components/mapnext/geo"
  import { boundsOf, centreOf, ringsOf } from "$lib/agworld/coverage"
  import { polygonsOf } from "$lib/agworld/match"
  import {
    activeLegs,
    locate,
    realTime,
    type Clock,
    type Leg,
  } from "$lib/agworld/replay"

  export let fields: Array<{ id: string; name: string; boundary: any }> = []
  export let selectedId: string | null = null
  export let clock: Clock | null = null
  /** Colour and name tag for each pass, by its id. */
  export let look: Map<string, { colour: string; tag: string }> = new Map()
  /** False shows all the work at once; true plays it. */
  export let replaying = false
  export let playing = false
  export let rate = 1
  /** The jobs to bring forward; everything else fades. Empty for none. */
  export let focusJobs: string[] = []
  /** Show the selected field and nothing round it. */
  export let alone = false
  /** "plain" leaves the satellite picture out: the paddock is a drawn shape. */
  export let base: "satellite" | "plain" = "satellite"
  /** Trails at the map viewer's brightest strength. */
  export let strong = false
  /** Room to leave round the selected field for what is laid over the map. */
  export let pad: {
    top: number
    right: number
    bottom: number
    left: number
  } | null = null

  /**
   * Colours for a field shown on its own: what is round it, the paddock when
   * it is a plain shape, and its outline. Null for the map viewer's own.
   */
  export let tones: { ground: string; fill: string; line: string } | null = null

  // The map viewer's own colours: its dark ground and its drawn-map paper.
  const GROUND = "#0b1410"
  const PAPER = "#E6DEC2"

  interface Working {
    passId: string
    speed: number
  }

  const dispatch = createEventDispatcher<{
    pick: string
    tick: {
      cursor: number
      real: number
      working: Working[]
    }
    done: void
  }>()

  let el: HTMLDivElement
  let map: mapboxgl.Map | null = null
  let ready = false
  let observer: ResizeObserver | null = null
  /** The first full drawing is done. */
  let settled = false
  let raf = 0

  let cursor = 0
  let lastFrame = 0
  let lastDraw = 0
  let drawnCursor = -1
  let drawnDone = ""
  let drawnFocus: string | null | undefined = undefined
  let fitted = ""
  let lastFocusField: string | null = null

  interface Machine {
    marker: mapboxgl.Marker
    view: VehicleMarker
    type: string
    eased: number
    shownHeading: number
    shownSize: number
    speed: number
    shownSpeed: number
  }
  const machines = new Map<string, Machine>()

  /** Trail width in metres → pixels, the same way the map viewer does it. */
  const widthOnGround = [
    "interpolate",
    ["exponential", 2],
    ["zoom"],
    10,
    ["*", ["get", "width"], Math.pow(2, -6)],
    24,
    ["*", ["get", "width"], Math.pow(2, 8)],
  ]

  const collection = (features: unknown[]) => ({
    type: "FeatureCollection",
    features,
  })

  const fieldCollection = () =>
    collection(
      fields
        .filter((f) => f.boundary)
        .map((f) => ({
          type: "Feature",
          properties: { id: f.id, name: f.name },
          geometry:
            f.boundary.type === "Feature" ? f.boundary.geometry : f.boundary,
        })),
    )

  function lineOf(leg: Leg, upTo: number, tip: [number, number] | null) {
    const coordinates = leg.points.slice(0, upTo + 1).map((p) => p.at)
    if (tip) coordinates.push(tip)
    if (coordinates.length < 2) return null
    return {
      type: "Feature",
      properties: {
        color: look.get(leg.pass.id)?.colour ?? "#f7db5c",
        width: leg.pass.width,
        job: leg.jobId ?? "",
      },
      geometry: { type: "LineString", coordinates },
    }
  }

  function source(id: string) {
    return map?.getSource(id) as mapboxgl.GeoJSONSource | undefined
  }

  function setFocus(jobs: string[]) {
    const key = `${jobs.join("|")}/${strong}/${base}`
    if (!map || key === drawnFocus) return
    drawnFocus = key
    const opacity = (front: number, faint: number, all: number) =>
      jobs.length ? ["match", ["get", "job"], jobs, front, faint] : all
    // "Bright" in the map viewer: 0.78 on imagery, a little more on paper.
    const done = strong ? (base === "plain" ? 0.87 : 0.78) : 0.5
    const live = strong ? 0.9 : 0.72
    map.setPaintProperty(
      "rp-done",
      "line-opacity",
      opacity(strong ? done : 0.6, 0.1, done),
    )
    map.setPaintProperty("rp-live", "line-opacity", opacity(live, 0.1, live))
  }

  /** The paddock on its own, with or without the satellite picture. */
  function applyLook() {
    if (!map || !ready) return
    const plain = base === "plain"
    const t = tones ?? { ground: GROUND, fill: PAPER, line: "#ffffff" }
    const show = (id: string, on: boolean) =>
      map!.setLayoutProperty(id, "visibility", on ? "visible" : "none")
    show("rp-back", plain)
    map.setPaintProperty("rp-back", "background-color", t.ground)
    map.setPaintProperty("rp-fill", "fill-color", plain ? t.fill : "#ffffff")
    map.setPaintProperty("rp-fill", "fill-opacity", plain ? 1 : 0.05)
    map.setPaintProperty("rp-mask", "fill-color", alone ? t.ground : "#04100a")
    map.setPaintProperty("rp-mask", "fill-opacity", alone ? 1 : 0.62)
    map.setPaintProperty("rp-line", "line-color", alone ? t.line : "#ffffff")
    map.setPaintProperty("rp-line", "line-width", alone ? 2 : 1.3)
    map.setPaintProperty("rp-line", "line-opacity", alone ? 0.95 : 0.75)
    show("rp-name", !alone)
    show("rp-picked", !alone)
  }

  function clearMachines() {
    for (const m of machines.values()) {
      m.view.$destroy()
      m.marker.remove()
    }
    machines.clear()
  }

  function sizeFor(type: string): number {
    if (!map) return 44
    const spec = machineFor(type)
    const zoom = map.getZoom()
    const ppm = pixelsPerMetre(zoom, map.getCenter().lat)
    const far = clamp((zoom - 10.5) / 3, 0.62, 1)
    return Math.round(clamp(spec.span * ppm, spec.minPx * far, 190))
  }

  function resizeMachines() {
    for (const m of machines.values()) {
      const size = sizeFor(m.type)
      if (size === m.shownSize) continue
      m.shownSize = size
      m.view.$set({ size })
    }
  }

  /** Draw everything the machines did, all at once, with nothing moving. */
  function drawAll() {
    if (!map || !ready) return
    clearMachines()
    const features = (clock?.legs ?? [])
      .map((leg) => lineOf(leg, leg.points.length - 1, null))
      .filter(Boolean)
    source("rp-done")?.setData(collection(features) as any)
    source("rp-live")?.setData(collection([]) as any)
    drawnDone = ""
    drawnCursor = -1
    setFocus(focusJobs)
  }

  function frame(now: number) {
    raf = requestAnimationFrame(frame)
    const dt = Math.min(0.1, (now - lastFrame) / 1000)
    lastFrame = now
    if (!map || !ready || !clock || !replaying) return

    if (playing) {
      cursor = Math.min(
        clock.total,
        cursor + dt * 1000 * (clock.total / 1000 / clock.seconds) * rate,
      )
      if (cursor >= clock.total) {
        playing = false
        dispatch("done")
      }
    }
    if (cursor === drawnCursor) return

    const bearing = map.getBearing()
    const active = activeLegs(clock, cursor)
    const seen = new Set<string>()
    const tips = new Map<Leg, { index: number; at: [number, number] }>()
    for (const leg of active) {
      const spot = locate(leg, cursor)
      tips.set(leg, { index: spot.index, at: spot.at })
      const id = leg.pass.id
      seen.add(id)
      let m = machines.get(id)
      if (!m) {
        const type = machineFor(leg.pass.art).type
        const node = document.createElement("div")
        const size = sizeFor(type)
        const view = new VehicleMarker({
          target: node,
          props: {
            art: type,
            colour: look.get(id)?.colour ?? "#f7db5c",
            label: look.get(id)?.tag ?? "",
            size,
          },
        })
        const marker = new mapboxgl.Marker({ element: node })
          .setLngLat(spot.at)
          .addTo(map)
        marker.getElement().style.zIndex = "5"
        m = {
          marker,
          view,
          type,
          eased: NaN,
          shownHeading: NaN,
          shownSize: size,
          speed: spot.speed,
          shownSpeed: -1,
        }
        machines.set(id, m)
      }
      m.marker.setLngLat(spot.at)
      if (spot.heading !== null) {
        m.eased = Number.isNaN(m.eased)
          ? spot.heading
          : easeHeading(m.eased, spot.heading, 1 - Math.exp(-dt * 12))
      }
      if (!Number.isNaN(m.eased)) {
        const screen = m.eased - bearing
        if (
          Number.isNaN(m.shownHeading) ||
          Math.abs(turn(m.shownHeading, screen)) >= 0.4
        ) {
          m.shownHeading = screen
          m.view.$set({ heading: screen })
        }
      }
      // The speed settles rather than flickers from one point to the next.
      m.speed += (spot.speed - m.speed) * Math.min(1, dt * 6)
    }
    for (const [id, m] of machines) {
      if (seen.has(id)) continue
      m.view.$destroy()
      m.marker.remove()
      machines.delete(id)
    }

    if (now - lastDraw < 90 && cursor < clock.total) return
    lastDraw = now
    drawnCursor = cursor

    // What is finished is drawn once; only what is being laid is redrawn.
    const finished = clock.legs.filter((leg) => cursor >= leg.to)
    const key = `${finished.length}:${finished[finished.length - 1]?.pass.id ?? ""}`
    if (key !== drawnDone) {
      drawnDone = key
      source("rp-done")?.setData(
        collection(
          finished
            .map((leg) => lineOf(leg, leg.points.length - 1, null))
            .filter(Boolean),
        ) as any,
      )
    }
    source("rp-live")?.setData(
      collection(
        active
          .map((leg) => {
            const tip = tips.get(leg)
            return tip ? lineOf(leg, tip.index, tip.at) : null
          })
          .filter(Boolean),
      ) as any,
    )

    const working: Working[] = []
    for (const [id, m] of machines) {
      const shown = Math.round(m.speed)
      if (shown !== m.shownSpeed) {
        m.shownSpeed = shown
        m.view.$set({ speed: shown })
      }
      working.push({ passId: id, speed: shown })
    }
    dispatch("tick", {
      cursor,
      real: realTime(clock, cursor),
      working,
    })
  }

  /** Move the clock. `at` is milliseconds along it. */
  export function seek(at: number) {
    if (!clock) return
    cursor = clamp(at, 0, clock.total)
    drawnCursor = -1
    drawnDone = ""
    lastDraw = 0
  }

  /**
   * A square picture of the selected field as the map stands now, and where
   * that square sits on the map. Null when the map cannot draw (a hidden tab).
   */
  export function snap(): Promise<{
    url: string
    x: number
    y: number
    size: number
  } | null> {
    return new Promise((resolve) => {
      const field = fields.find((f) => f.id === selectedId)
      const b = field ? boundsOf(ringsOf(field.boundary)) : null
      if (!map || !ready || !b) return resolve(null)
      let settled = false
      const give = (
        v: { url: string; x: number; y: number; size: number } | null,
      ) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(v)
      }
      const take = () => {
        try {
          const canvas: HTMLCanvasElement = map.getCanvas()
          const wide = canvas.clientWidth
          const tall = canvas.clientHeight
          const corners = [
            [b.west, b.north],
            [b.east, b.north],
            [b.east, b.south],
            [b.west, b.south],
          ].map((c) => map.project(c))
          const xs = corners.map((p: any) => p.x)
          const ys = corners.map((p: any) => p.y)
          const size = Math.min(
            wide,
            tall,
            Math.max(
              Math.max(...xs) - Math.min(...xs),
              Math.max(...ys) - Math.min(...ys),
            ) * 1.12,
          )
          if (!(size > 20)) return give(null)
          const x = clamp(
            (Math.min(...xs) + Math.max(...xs)) / 2 - size / 2,
            0,
            wide - size,
          )
          const y = clamp(
            (Math.min(...ys) + Math.max(...ys)) / 2 - size / 2,
            0,
            tall - size,
          )
          const k = canvas.width / wide
          const out = document.createElement("canvas")
          out.width = out.height = 640
          out
            .getContext("2d")!
            .drawImage(canvas, x * k, y * k, size * k, size * k, 0, 0, 640, 640)
          give({ url: out.toDataURL("image/jpeg", 0.86), x, y, size })
        } catch {
          give(null)
        }
      }
      // The picture has to be taken in the same breath as a draw.
      const timer = setTimeout(() => {
        map?.off("render", take)
        give(null)
      }, 1500)
      map.once("render", take)
      map.triggerRepaint()
    })
  }

  /** The fields without the odd one drawn a long way from the rest. */
  function mainBlock() {
    const spots = fields
      .map((f) => ({ f, c: centreOf(boundsOf(ringsOf(f.boundary))) }))
      .filter((x) => x.c)
    if (spots.length < 4) return fields
    const middle = (i: number) =>
      spots.map((x) => x.c![i]).sort((p, q) => p - q)[spots.length >> 1]
    const [lng, lat] = [middle(0), middle(1)]
    // About 60 km either way.
    return spots
      .filter(
        (x) => Math.abs(x.c![0] - lng) < 0.6 && Math.abs(x.c![1] - lat) < 0.55,
      )
      .map((x) => x.f)
  }

  function drawFields() {
    if (!map || !ready) return
    source("rp-fields")?.setData(fieldCollection() as any)
    map.setFilter("rp-picked", ["==", ["get", "id"], selectedId ?? ""])
    const key = fields.map((f) => f.id).join(",")
    if (key && key !== fitted) {
      const b = boundsOf(...mainBlock().map((f) => ringsOf(f.boundary)))
      if (b) {
        fitted = key
        map.fitBounds(
          [
            [b.west, b.south],
            [b.east, b.north],
          ],
          { padding: 40, duration: 0 },
        )
      }
    }
    if (selectedId && selectedId !== lastFocusField) {
      const f = fields.find((x) => x.id === selectedId)
      const b = f ? boundsOf(ringsOf(f.boundary)) : null
      if (b) {
        lastFocusField = selectedId
        ours = true
        map.fitBounds(
          [
            [b.west, b.south],
            [b.east, b.north],
          ],
          { padding: pad ?? 70, maxZoom: 16.5, duration: alone ? 0 : 700 },
        )
      }
    }
  }

  /** True while the view is the one we chose, not one the user moved to. */
  let ours = false
  /** The map's box changed size: keep the whole field in view. */
  function refit() {
    if (!map || !ready || !ours || !selectedId) return
    const f = fields.find((x) => x.id === selectedId)
    const b = f ? boundsOf(ringsOf(f.boundary)) : null
    if (!b) return
    map.fitBounds(
      [
        [b.west, b.south],
        [b.east, b.north],
      ],
      { padding: pad ?? 50, maxZoom: 16.5, duration: 0 },
    )
  }

  $: if (ready) {
    fields
    selectedId
    drawFields()
  }

  /** While a field is replaying, everything outside it goes dark. */
  function drawMask() {
    if (!map || !ready) return
    const field =
      (replaying || alone) && selectedId
        ? fields.find((f) => f.id === selectedId)
        : null
    const holes = field
      ? polygonsOf(field.boundary)
          .map((p) => p[0])
          .filter(Boolean)
      : []
    const world = [
      [-180, -85],
      [180, -85],
      [180, 85],
      [-180, 85],
      [-180, -85],
    ]
    source("rp-mask")?.setData(
      collection(
        holes.length
          ? [
              {
                type: "Feature",
                properties: {},
                geometry: { type: "Polygon", coordinates: [world, ...holes] },
              },
            ]
          : [],
      ) as any,
    )
  }
  $: if (ready) {
    fields
    selectedId
    replaying
    alone
    drawMask()
  }
  $: if (ready) {
    alone
    base
    tones
    applyLook()
  }

  // A new set of passes, or a switch between "show it all" and "play it".
  let lastClock: Clock | null = null
  let lastMode = false
  $: if (ready && (clock !== lastClock || replaying !== lastMode)) {
    const fresh = clock !== lastClock
    lastClock = clock
    lastMode = replaying
    if (fresh) cursor = 0
    if (replaying && clock) {
      clearMachines()
      source("rp-done")?.setData(collection([]) as any)
      source("rp-live")?.setData(collection([]) as any)
      drawnCursor = -1
      drawnDone = ""
      lastDraw = 0
    } else {
      drawAll()
    }
  }
  $: if (ready) {
    strong
    base
    setFocus(focusJobs)
  }
  $: if (ready && look && !replaying) drawAll()

  onMount(() => {
    mapboxgl.accessToken = PUBLIC_MAPBOX_ACCESS_TOKEN
    map = new mapboxgl.Map({
      container: el,
      style: "mapbox://styles/mapbox/satellite-streets-v12",
      center: [117, -31],
      zoom: 8,
      attributionControl: false,
    })
    map.addControl(
      new mapboxgl.NavigationControl({ showCompass: false }),
      "top-right",
    )
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        map?.resize()
        refit()
      })
      observer.observe(el)
    }
    map.on("zoom", resizeMachines)
    // A move the user made (it carries their mouse or touch) is theirs to keep.
    map.on("movestart", (e: any) => {
      if (e.originalEvent) ours = false
    })
    map.on("load", () => {
      if (!map) return
      const empty = collection([]) as any
      map.addSource("rp-fields", { type: "geojson", data: empty })
      map.addSource("rp-done", { type: "geojson", data: empty })
      map.addSource("rp-live", { type: "geojson", data: empty })
      map.addSource("rp-mask", { type: "geojson", data: empty })
      // Over the satellite picture and under everything of ours: on for the
      // look without imagery.
      map.addLayer({
        id: "rp-back",
        type: "background",
        layout: { visibility: "none" },
        paint: { "background-color": GROUND },
      })
      map.addLayer({
        id: "rp-fill",
        type: "fill",
        source: "rp-fields",
        paint: { "fill-color": "#ffffff", "fill-opacity": 0.05 },
      })
      map.addLayer({
        id: "rp-done",
        type: "line",
        source: "rp-done",
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": widthOnGround as any,
          "line-opacity": 0.5,
        },
      })
      map.addLayer({
        id: "rp-live",
        type: "line",
        source: "rp-live",
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": widthOnGround as any,
          "line-opacity": 0.72,
        },
      })
      map.addLayer({
        id: "rp-mask",
        type: "fill",
        source: "rp-mask",
        paint: { "fill-color": "#04100a", "fill-opacity": 0.62 },
      })
      map.addLayer({
        id: "rp-line",
        type: "line",
        source: "rp-fields",
        paint: {
          "line-color": "#ffffff",
          "line-width": 1.3,
          "line-opacity": 0.75,
        },
      })
      map.addLayer({
        id: "rp-picked",
        type: "line",
        source: "rp-fields",
        paint: { "line-color": "#f7db5c", "line-width": 3.5 },
        filter: ["==", ["get", "id"], ""],
      })
      map.addLayer({
        id: "rp-name",
        type: "symbol",
        source: "rp-fields",
        minzoom: 11,
        layout: {
          "text-field": ["get", "name"],
          "text-size": 11,
          "text-font": ["DIN Pro Medium", "Arial Unicode MS Regular"],
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": "#000000",
          "text-halo-width": 1.2,
        },
      })
      map.on("click", "rp-fill", (e: any) => {
        const id = e.features?.[0]?.properties?.id
        if (id) dispatch("pick", id)
      })
      map.on(
        "mouseenter",
        "rp-fill",
        () => map && (map.getCanvas().style.cursor = "pointer"),
      )
      map.on(
        "mouseleave",
        "rp-fill",
        () => map && (map.getCanvas().style.cursor = ""),
      )
      ready = true
      map.once("idle", () => (settled = true))
      // Slow tiles must not keep the paddock hidden.
      setTimeout(() => (settled = true), 1500)
    })
    lastFrame = performance.now()
    raf = requestAnimationFrame(frame)
  })

  onDestroy(() => {
    cancelAnimationFrame(raf)
    observer?.disconnect()
    clearMachines()
    map?.remove()
    map = null
  })
</script>

<div class="wrap">
  <div bind:this={el} class="map" class:waiting={alone && !settled}></div>
  <slot />
</div>

<style>
  .map {
    transition: opacity 0.25s;
  }
  .map.waiting {
    opacity: 0;
  }
  .wrap {
    position: relative;
    height: 100%;
    min-height: 300px;
    border-radius: 12px;
    overflow: hidden;
  }
  .map {
    position: absolute;
    inset: 0;
  }
  /* Mapbox's mark sat under the play button. Off for now. */
  .wrap :global(.mapboxgl-ctrl-logo) {
    display: none;
  }
</style>
