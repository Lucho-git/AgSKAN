/**
 * What the Weather tool draws on the map: the rain radar (a stack of raster
 * frames, one showing at a time), lightning strikes coloured by how long ago
 * they hit, and rings round the farm to judge how far off something is.
 *
 * All of it is added to the map when the radar is opened and taken off when
 * it is closed, so the map carries nothing for people who never look. The
 * layers sit above the paddocks' shading and below their fences, trails and
 * pins: weather is the backdrop, the farm stays readable on top of it.
 *
 * mapbox-gl 1.x: a raster source can't be pointed at new tiles cheaply, so
 * each radar frame is its own source and layer, kept loaded and faded
 * between. That is what makes the loop smooth.
 */
import type { LngLat } from "$lib/components/mapnext/geo"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MapLike = any

const FRAME = "wx-radar-"
const STRIKES = "wx-strikes"
const RINGS = "wx-rings"
/** Radar goes under the paddocks' fences; strikes and rings under names. */
const UNDER_FENCES = "mv-fence"
const UNDER_NAMES = "mv-paddock-name"

export type RadarFrame = {
  /** Seconds since 1970 (UTC) the frame is for. */
  time: number
  /** Tile address with {z}/{x}/{y} in it. */
  tiles: string
  /** A forecast frame (what the radar is expected to show), not a reading. */
  nowcast?: boolean
}

export type Strike = {
  at: LngLat
  /** ms since 1970 (UTC). */
  t: number
  /** Which strike it is, when it can be picked out. */
  id?: number
}

const before = (map: MapLike, id: string) => (map.getLayer(id) ? id : undefined)

/** Put a set of radar frames on the map (none of them showing yet). */
export function setRadarFrames(
  map: MapLike,
  frames: RadarFrame[],
  options: { maxzoom: number; attribution: string; tileSize?: number },
) {
  clearRadar(map)
  frames.forEach((frame, i) => {
    const id = `${FRAME}${i}`
    map.addSource(id, {
      type: "raster",
      tiles: [frame.tiles],
      tileSize: options.tileSize ?? 256,
      maxzoom: options.maxzoom,
      attribution: options.attribution,
    })
    map.addLayer(
      {
        id,
        type: "raster",
        source: id,
        paint: {
          "raster-opacity": 0,
          "raster-fade-duration": 0,
          "raster-opacity-transition": { duration: 180, delay: 0 },
          // (Coarse radar tiles stretched over a farm look better soft.)
          "raster-resampling": "linear",
        },
      },
      before(map, UNDER_FENCES),
    )
  })
}

/** Show one frame (by its place in the set), or none. */
export function showRadarFrame(
  map: MapLike,
  index: number | null,
  opacity = 0.7,
) {
  for (let i = 0; map.getLayer(`${FRAME}${i}`); i++)
    map.setPaintProperty(
      `${FRAME}${i}`,
      "raster-opacity",
      i === index ? opacity : 0,
    )
}

export function clearRadar(map: MapLike) {
  for (let i = 0; map.getLayer(`${FRAME}${i}`); i++) {
    map.removeLayer(`${FRAME}${i}`)
    map.removeSource(`${FRAME}${i}`)
  }
}

/**
 * The colour of a strike by its age: white-hot when it has only just hit,
 * through yellow and orange to a dull red at an hour old. (The same ladder
 * the lightning maps people already know use.)
 */
export const STRIKE_AGES: { upTo: number; colour: string; label: string }[] = [
  { upTo: 5, colour: "#ffffff", label: "Now" },
  { upTo: 15, colour: "#ffe14d", label: "15 min" },
  { upTo: 30, colour: "#ff9f1a", label: "30 min" },
  { upTo: 60, colour: "#e5482d", label: "1 h" },
  { upTo: 120, colour: "#8e2b3a", label: "2 h" },
]

/** Draw the strikes as they stand at `now` (older than two hours: left off). */
export function setStrikes(map: MapLike, strikes: Strike[], now = Date.now()) {
  const data = {
    type: "FeatureCollection",
    features: strikes
      .map((strike) => ({ strike, age: (now - strike.t) / 60_000 }))
      .filter(({ age }) => age >= 0 && age <= 120)
      // (The newest are drawn last, on top.)
      .sort((a, b) => b.age - a.age)
      .map(({ strike, age }) => ({
        type: "Feature",
        properties: { age, id: strike.id ?? -1 },
        geometry: { type: "Point", coordinates: strike.at },
      })),
  }
  const source = map.getSource(STRIKES)
  if (source) {
    source.setData(data)
    return
  }
  map.addSource(STRIKES, { type: "geojson", data })
  const colour = [
    "step",
    ["get", "age"],
    STRIKE_AGES[0].colour,
    ...STRIKE_AGES.slice(0, -1).flatMap((step, i) => [
      step.upTo,
      STRIKE_AGES[i + 1].colour,
    ]),
  ]
  // A dark halo so a strike reads on pale ground and on radar alike.
  map.addLayer(
    {
      id: `${STRIKES}-halo`,
      type: "circle",
      source: STRIKES,
      paint: {
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          5,
          3.5,
          9,
          6,
          13,
          9,
        ],
        "circle-color": "#10160f",
        "circle-opacity": 0.55,
      },
    },
    before(map, UNDER_NAMES),
  )
  map.addLayer(
    {
      id: STRIKES,
      type: "circle",
      source: STRIKES,
      paint: {
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          5,
          2.2,
          9,
          4,
          13,
          6.5,
        ],
        "circle-color": colour,
        "circle-stroke-width": 1,
        "circle-stroke-color": "rgba(16, 22, 15, 0.8)",
      },
    },
    before(map, UNDER_NAMES),
  )
}

export function clearStrikes(map: MapLike) {
  for (const id of [STRIKES, `${STRIKES}-halo`])
    if (map.getLayer(id)) map.removeLayer(id)
  if (map.getSource(STRIKES)) map.removeSource(STRIKES)
}

/** A ring of `km` round a point, as a line. */
function ring(centre: LngLat, km: number): LngLat[] {
  const points: LngLat[] = []
  const lat = (centre[1] * Math.PI) / 180
  for (let step = 0; step <= 96; step++) {
    const bearing = (step / 96) * 2 * Math.PI
    points.push([
      centre[0] + ((km / 111.32) * Math.sin(bearing)) / Math.cos(lat),
      centre[1] + (km / 110.54) * Math.cos(bearing),
    ])
  }
  return points
}

/**
 * Rings round the place the weather is for, each with its distance written
 * at the top of it, to judge how far off rain or a strike is. `null` takes
 * them off.
 */
export function setRangeRings(
  map: MapLike,
  centre: LngLat | null,
  distances = [25, 50, 100],
) {
  if (!centre) {
    for (const id of [RINGS, `${RINGS}-label`])
      if (map.getLayer(id)) map.removeLayer(id)
    if (map.getSource(RINGS)) map.removeSource(RINGS)
    return
  }
  const data = {
    type: "FeatureCollection",
    features: distances.flatMap((km) => {
      const line = ring(centre, km)
      return [
        {
          type: "Feature",
          properties: { kind: "ring" },
          geometry: { type: "LineString", coordinates: line },
        },
        {
          type: "Feature",
          properties: { kind: "label", text: `${km} km` },
          geometry: { type: "Point", coordinates: line[0] },
        },
      ]
    }),
  }
  const source = map.getSource(RINGS)
  if (source) {
    source.setData(data)
    return
  }
  map.addSource(RINGS, { type: "geojson", data })
  map.addLayer(
    {
      id: RINGS,
      type: "line",
      source: RINGS,
      filter: ["==", ["get", "kind"], "ring"],
      paint: {
        "line-color": "#f4f1e6",
        "line-opacity": 0.6,
        "line-width": 1.2,
        "line-dasharray": [3, 3],
      },
    },
    before(map, UNDER_NAMES),
  )
  map.addLayer(
    {
      id: `${RINGS}-label`,
      type: "symbol",
      source: RINGS,
      filter: ["==", ["get", "kind"], "label"],
      layout: {
        "text-field": ["get", "text"],
        "text-size": 11,
        "text-font": ["DIN Offc Pro Medium", "Arial Unicode MS Regular"],
        "text-allow-overlap": true,
        "text-offset": [0, -0.7],
      },
      paint: {
        "text-color": "#f4f1e6",
        "text-halo-color": "rgba(13, 22, 17, 0.85)",
        "text-halo-width": 1.4,
      },
    },
    before(map, UNDER_NAMES),
  )
}

/** The layer a strike is tapped on. */
export const STRIKE_LAYER = STRIKES

/** Take everything the radar put on the map back off. */
export function clearWeather(map: MapLike) {
  clearRadar(map)
  clearStrikes(map)
  setRangeRings(map, null)
}
