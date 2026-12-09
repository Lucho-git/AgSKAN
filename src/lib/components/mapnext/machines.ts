/**
 * Every machine the app can draw, described for the new map.
 *
 * `type` is the name saved in `vehicle_marker.type` and the key into
 * `$lib/vehicles`; both viewers share it. What is new here is the plain
 * label, the grouping for the picker and one distinction the old viewer never
 * made: utes, trucks, chaser bins and yard machines show up live but don't
 * usually paint a trail (the live map checks before starting one in them;
 * the demo never does).
 */
import vehicles from "$lib/vehicles"
import { findColour } from "./palette"

export type VehicleType = keyof typeof vehicles

export type MachineGroup =
  | "Spraying"
  | "Seeding"
  | "Harvest"
  | "Hay & spreading"
  | "Tractors"
  | "Road & yard"

export type MachineSpec = {
  type: VehicleType
  label: string
  /**
   * The one word people call it ("Header", not "Header, duals"): what a
   * crew row and a machine's bar say. The picker keeps `label`, where the
   * difference is the point.
   */
  short: string
  group: MachineGroup
  /** Working width in metres when the owner hasn't set one. */
  swath: number
  /** Real-world length of the drawing's longest side, in metres. */
  span: number
  /** Smallest the drawing gets on screen, in pixels. */
  minPx: number
  /** Marker size the old viewer uses for this type (saved alongside it). */
  size: number
  /** Works a paddock and paints coverage; carting and yard machines usually don't. */
  paints: boolean
  /** What it is doing while it works. */
  verb: string
}

/** Machines whose short name isn't simply their label. */
const SHORT: Partial<Record<VehicleType, string>> = {
  SelfPropelledBoomspray: "Sprayer",
  TowBehindBoomspray: "Sprayer",
  ThreePointBoomspray: "Sprayer",
  Airplane: "Plane",
  TowBetweenSeeder: "Seeder",
  TowBehindSeederTracks: "Seeder",
  TowBetweenSeederTracks: "Seeder",
  HeaderDuals: "Header",
  HeaderSingles: "Header",
  HeaderTracks: "Header",
  SelfPropelledMower: "Mower",
  FourWheelDriveTractor: "Tractor",
  SimpleTractor: "Tractor",
  WorkCar: "Car",
  FourWheelDriveChaserBin: "Chaser",
  FrontWheelChaserBin: "Chaser",
  Truck: "Truck",
  WheelLoader: "Loader",
}

/**
 * Harvest's carting: on the map with the headers, so they are found with
 * them, but they follow the header rather than cover ground.
 */
const CARTS = new Set<VehicleType>([
  "FourWheelDriveChaserBin",
  "FrontWheelChaserBin",
  "CabOverTruck",
  "Truck",
  "CabOverRoadTrain",
])

const spec = (
  type: VehicleType,
  label: string,
  group: MachineGroup,
  swath: number,
  span: number,
  minPx: number,
  size: number,
  verb = "Working",
): MachineSpec => ({
  type,
  label,
  short: SHORT[type] ?? label,
  group,
  swath,
  span,
  minPx,
  size,
  paints: group !== "Road & yard" && !CARTS.has(type),
  verb,
})

export const MACHINE_CATALOGUE: MachineSpec[] = [
  spec(
    "SelfPropelledBoomspray",
    "Self-propelled sprayer",
    "Spraying",
    36,
    40,
    46,
    45,
    "Spraying",
  ),
  spec(
    "TowBehindBoomspray",
    "Tow-behind sprayer",
    "Spraying",
    36,
    40,
    56,
    80,
    "Spraying",
  ),
  spec(
    "ThreePointBoomspray",
    "Three-point sprayer",
    "Spraying",
    36,
    36,
    46,
    45,
    "Spraying",
  ),
  spec("Airplane", "Spray plane", "Spraying", 50, 18, 54, 85, "Spraying"),

  spec("TowBehindSeeder", "Seeder", "Seeding", 12, 23, 58, 80, "Seeding"),
  spec(
    "TowBetweenSeeder",
    "Seeder, tow-between",
    "Seeding",
    12,
    23,
    58,
    80,
    "Seeding",
  ),
  spec(
    "TowBehindSeederTracks",
    "Seeder on tracks",
    "Seeding",
    12,
    23,
    58,
    80,
    "Seeding",
  ),
  spec(
    "TowBetweenSeederTracks",
    "Seeder, tow-between on tracks",
    "Seeding",
    12,
    23,
    58,
    80,
    "Seeding",
  ),

  spec("HeaderDuals", "Header, duals", "Harvest", 12, 16, 46, 50, "Harvesting"),
  spec(
    "HeaderSingles",
    "Header, singles",
    "Harvest",
    12,
    16,
    46,
    50,
    "Harvesting",
  ),
  spec(
    "HeaderTracks",
    "Header, tracks",
    "Harvest",
    12,
    16,
    46,
    50,
    "Harvesting",
  ),
  spec("CombineHarvester", "Combine", "Harvest", 12, 16, 48, 60, "Harvesting"),
  spec(
    "SelfPropelledSwather",
    "Swather",
    "Harvest",
    12,
    14,
    46,
    50,
    "Swathing",
  ),
  spec(
    "FourWheelDriveChaserBin",
    "Chaser bin",
    "Harvest",
    12,
    13,
    52,
    70,
    "On the move",
  ),
  spec(
    "FrontWheelChaserBin",
    "Chaser bin, front-wheel",
    "Harvest",
    12,
    13,
    52,
    70,
    "On the move",
  ),
  spec("CabOverTruck", "Truck", "Harvest", 4, 12, 42, 60, "On the move"),
  spec("Truck", "Truck, bonneted", "Harvest", 4, 12, 42, 60, "On the move"),
  spec(
    "CabOverRoadTrain",
    "Road train",
    "Harvest",
    4,
    30,
    60,
    100,
    "On the move",
  ),

  spec("Spreader", "Spreader", "Hay & spreading", 12, 16, 54, 80, "Spreading"),
  spec("Baler", "Baler", "Hay & spreading", 12, 16, 54, 80, "Baling"),
  spec("Mower", "Mower", "Hay & spreading", 12, 12, 48, 60, "Mowing"),
  spec(
    "SelfPropelledMower",
    "Self-propelled mower",
    "Hay & spreading",
    12,
    12,
    48,
    60,
    "Mowing",
  ),

  spec(
    "FourWheelDriveTractor",
    "Four-wheel-drive tractor",
    "Tractors",
    4,
    9,
    40,
    35,
  ),
  spec("Tractor", "Tractor", "Tractors", 4, 7, 40, 45),
  spec("SimpleTractor", "Small tractor", "Tractors", 4, 6, 40, 45),

  spec("FarmUte", "Ute", "Road & yard", 4, 5.5, 34, 40, "On the move"),
  spec("WorkCar", "Work car", "Road & yard", 4, 5, 34, 45, "On the move"),
  spec("Loader", "Loader", "Road & yard", 4, 8, 40, 50, "On the move"),
  spec(
    "WheelLoader",
    "Wheel loader",
    "Road & yard",
    4,
    8,
    44,
    60,
    "On the move",
  ),
  spec(
    "Telehandler",
    "Telehandler",
    "Road & yard",
    12,
    8,
    44,
    70,
    "On the move",
  ),
  spec("Excavator", "Excavator", "Road & yard", 4, 9, 46, 70, "On the move"),
  spec("Pointer", "Arrow", "Road & yard", 4, 6, 36, 45, "On the move"),
]

export const MACHINE_GROUPS: MachineGroup[] = [
  "Spraying",
  "Seeding",
  "Harvest",
  "Hay & spreading",
  "Tractors",
  "Road & yard",
]

/** A word for each group: what its tab in the picker says. */
export const GROUP_TAB: Record<MachineGroup, string> = {
  Spraying: "Spray",
  Seeding: "Seed",
  Harvest: "Harvest",
  "Hay & spreading": "Hay",
  Tractors: "Tractor",
  "Road & yard": "Other",
}

const byType = new Map(MACHINE_CATALOGUE.map((m) => [m.type as string, m]))
/** Spellings that have turned up in saved data over the years. */
const ALIASES: Record<string, VehicleType> = {
  simpleTractor: "SimpleTractor",
}

const FALLBACK = byType.get("FarmUte")!

/** The catalogue entry for a saved machine type; a ute if it is unknown. */
export function machineFor(type: string | null | undefined): MachineSpec {
  if (!type) return FALLBACK
  return byType.get(type) ?? byType.get(ALIASES[type] ?? "") ?? FALLBACK
}

export const isKnownMachine = (type: string | null | undefined) =>
  !!type && (byType.has(type) || type in ALIASES)

// ── The farm's own machines ───────────────────────────────────────────────

/**
 * A machine the farm has put on its list: a name for one machine ("Big
 * Red"), what kind it is, its colour and how wide it works. Kept in
 * `vehicle_presets`, the list the older map calls presets, so a machine
 * saved on either map is on both.
 */
export type FarmMachine = {
  id: string
  name: string
  type: string
  /** Saved colour name (`body_color`). */
  colour: string
  swath: number
}

/** What someone is driving, as much of it as says which machine it is. */
type Driven = {
  type?: string | null
  bodyColor?: string | null
  swath?: number | null
  name?: unknown
  machineId?: unknown
}

const sameColour = (
  a: string | null | undefined,
  b: string | null | undefined,
) =>
  (findColour(a)?.id ?? (a ?? "").toLowerCase()) ===
  (findColour(b)?.id ?? (b ?? "").toLowerCase())

/**
 * Which of the farm's machines someone is in. One picked from the list
 * says so itself (`machineId`). One set up by hand, or on the older map,
 * is the farm's machine of the same kind, colour and width, if there is
 * one. A machine that carries a name the list no longer has is nobody's.
 */
export function fleetMatch(
  driven: Driven | null | undefined,
  fleet: FarmMachine[],
): FarmMachine | null {
  if (!driven) return null
  if (typeof driven.machineId === "string") {
    const picked = fleet.find((m) => m.id === driven.machineId)
    if (picked) return picked
  }
  if (typeof driven.name === "string" && driven.name.trim()) return null
  const kind = machineFor(driven.type).type
  return (
    fleet.find(
      (m) =>
        machineFor(m.type).type === kind &&
        m.swath === driven.swath &&
        sameColour(m.colour, driven.bodyColor),
    ) ?? null
  )
}

/** What the farm calls the machine someone is in; null when it has no name. */
export function machineName(
  driven: Driven | null | undefined,
  fleet: FarmMachine[],
): string | null {
  const known = fleetMatch(driven, fleet)
  if (known) return known.name
  const own = typeof driven?.name === "string" ? driven.name.trim() : ""
  return own || null
}
