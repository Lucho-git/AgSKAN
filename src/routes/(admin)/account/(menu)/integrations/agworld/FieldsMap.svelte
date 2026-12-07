<script lang="ts">
  // Agworld's boundaries (orange) over AgSKAN's fields (green) on satellite.
  // View only: click a field to pick it.
  import { onMount, onDestroy, createEventDispatcher } from "svelte"
  import mapboxgl from "mapbox-gl"
  import "mapbox-gl/dist/mapbox-gl.css"
  import { PUBLIC_MAPBOX_ACCESS_TOKEN } from "$env/static/public"
  import { boundsOf, ringsOf } from "$lib/agworld/coverage"

  export let agworld: Array<{
    id: string
    name: string
    status: string
    boundary: any
  }> = []
  export let agskan: Array<{ id: string; name: string; boundary: any }> = []
  export let selectedId: string | null = null
  export let showAgskan = true

  const dispatch = createEventDispatcher<{ pick: string }>()

  let el: HTMLDivElement
  let map: mapboxgl.Map | null = null
  let ready = false
  let observer: ResizeObserver | null = null
  let fitted = ""

  const collection = (
    list: Array<{ id: string; name: string; boundary: any; status?: string }>,
  ) => ({
    type: "FeatureCollection" as const,
    features: list
      .filter((f) => f.boundary)
      .map((f) => ({
        type: "Feature" as const,
        properties: { id: f.id, name: f.name, status: f.status ?? "" },
        geometry:
          f.boundary.type === "Feature" ? f.boundary.geometry : f.boundary,
      })),
  })

  function draw() {
    if (!map || !ready) return
    const aw = map.getSource("aw") as mapboxgl.GeoJSONSource | undefined
    const sk = map.getSource("sk") as mapboxgl.GeoJSONSource | undefined
    aw?.setData(collection(agworld) as any)
    sk?.setData(collection(showAgskan ? agskan : []) as any)
    map.setFilter("aw-sel", ["==", ["get", "id"], selectedId ?? ""])

    const key = agworld.map((f) => f.id).join(",")
    if (key && key !== fitted) {
      const b = boundsOf(...agworld.map((f) => ringsOf(f.boundary)))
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
  }

  function focus(id: string | null) {
    if (!map || !ready || !id) return
    const f = agworld.find((x) => x.id === id)
    const b = f ? boundsOf(ringsOf(f.boundary)) : null
    if (b)
      map.fitBounds(
        [
          [b.west, b.south],
          [b.east, b.north],
        ],
        { padding: 120, maxZoom: 15, duration: 600 },
      )
  }

  $: if (ready) {
    agworld
    agskan
    showAgskan
    selectedId
    draw()
  }
  let lastFocus: string | null = null
  $: if (ready && selectedId !== lastFocus) {
    lastFocus = selectedId
    focus(selectedId)
  }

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
      observer = new ResizeObserver(() => map?.resize())
      observer.observe(el)
    }
    map.on("load", () => {
      if (!map) return
      const empty = { type: "FeatureCollection", features: [] } as any
      map.addSource("sk", { type: "geojson", data: empty })
      map.addSource("aw", { type: "geojson", data: empty })
      map.addLayer({
        id: "sk-fill",
        type: "fill",
        source: "sk",
        paint: { "fill-color": "#22c55e", "fill-opacity": 0.18 },
      })
      map.addLayer({
        id: "sk-line",
        type: "line",
        source: "sk",
        paint: {
          "line-color": "#86efac",
          "line-width": 1.5,
          "line-dasharray": [2, 1.5],
        },
      })
      map.addLayer({
        id: "aw-fill",
        type: "fill",
        source: "aw",
        paint: {
          "fill-color": [
            "match",
            ["get", "status"],
            "matched",
            "#f59e0b",
            "differs",
            "#f97316",
            "#ef4444",
          ],
          "fill-opacity": 0.14,
        },
      })
      map.addLayer({
        id: "aw-line",
        type: "line",
        source: "aw",
        paint: {
          "line-color": [
            "match",
            ["get", "status"],
            "matched",
            "#fbbf24",
            "differs",
            "#fb923c",
            "#f87171",
          ],
          "line-width": 2,
        },
      })
      map.addLayer({
        id: "aw-sel",
        type: "line",
        source: "aw",
        paint: { "line-color": "#ffffff", "line-width": 4 },
        filter: ["==", ["get", "id"], ""],
      })
      map.addLayer({
        id: "aw-name",
        type: "symbol",
        source: "aw",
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
      map.on("click", "aw-fill", (e: any) => {
        const id = e.features?.[0]?.properties?.id
        if (id) dispatch("pick", id)
      })
      map.on(
        "mouseenter",
        "aw-fill",
        () => map && (map.getCanvas().style.cursor = "pointer"),
      )
      map.on(
        "mouseleave",
        "aw-fill",
        () => map && (map.getCanvas().style.cursor = ""),
      )
      ready = true
    })
  })

  onDestroy(() => {
    observer?.disconnect()
    map?.remove()
    map = null
  })
</script>

<div class="wrap">
  <div bind:this={el} class="map"></div>
  <div class="legend">
    <span><i style="background:#fbbf24"></i>Agworld, matched</span>
    <span><i style="background:#fb923c"></i>Area differs</span>
    <span><i style="background:#f87171"></i>Not in AgSKAN</span>
    <span><i class="dash"></i>AgSKAN field</span>
  </div>
</div>

<style>
  .wrap {
    position: relative;
    height: 100%;
    min-height: 420px;
    border-radius: 12px;
    overflow: hidden;
  }
  .map {
    position: absolute;
    inset: 0;
  }
  .legend {
    position: absolute;
    left: 8px;
    top: 8px;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    padding: 6px 10px;
    border-radius: 8px;
    background: rgb(0 0 0 / 0.65);
    color: #fff;
    font-size: 11px;
  }
  .legend span {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .legend i {
    width: 12px;
    height: 3px;
    border-radius: 2px;
    display: inline-block;
  }
  .legend i.dash {
    background: repeating-linear-gradient(
      90deg,
      #86efac 0 4px,
      transparent 4px 7px
    );
  }
</style>
