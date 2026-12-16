// src/lib/utils/adminFarms.ts
// Works out which farm maps and accounts belong to the same farmer (Cleanup tab)
// and which farmers are worth winning back (Activity tab). Days are UTC.
import type { FarmAccount, FarmMap, FarmOverview } from "$lib/api/adminFarmsApi"
import { HEAT, toMs } from "$lib/utils/adminActivity"

const DAY_MS = 24 * 60 * 60 * 1000
const IN_USE_DAYS = 60
const OLD_DAYS = 183

/** Win-back lists: what counts as having used it a lot, or mapped a lot. */
export const USED_A_LOT_DAYS = 15
export const MAPPED_A_LOT_HA = 500

/** First month with any use logged. */
const HISTORY_START = "2024-05"

export type LinkKind = "owner" | "phone" | "name" | "paddocks" | "member"
/** empty: nothing on it. old: nothing in 6 months, or never used. */
export type MapState = "active" | "quiet" | "old" | "empty"

export interface SharedPaddocks {
  a: string
  b: string
  count: number
}

export interface FarmGroup {
  id: string
  name: string
  paid: boolean
  staff: boolean
  accounts: FarmAccount[]
  maps: FarmMap[]
  links: LinkKind[]
  shared: SharedPaddocks[]
  lastUsed: string | null
}

export interface Farmer {
  id: string
  name: string
  phone: string | null
  paid: boolean
  accounts: FarmAccount[]
  maps: FarmMap[]
  joined: string | null
  lastUsed: string | null
  daysUsed: number
  peak: number
  paddocks: number
  hectares: number
  /** Most people in one day, by day, across their maps. */
  days: Record<string, number>
}

const daysAgo = (day: string, now: number) =>
  (now - toMs(day.slice(0, 10))) / DAY_MS
const latest = (days: (string | null | undefined)[]): string | null =>
  days.reduce<string | null>(
    (max, d) => (d && (!max || d > max) ? d : max),
    null,
  )

export const mapLastUsed = (map: FarmMap) => latest(Object.keys(map.days))

export function mapIsEmpty(map: FarmMap): boolean {
  return !(
    map.paddocks ||
    map.markers ||
    map.trails ||
    map.records ||
    map.overlays
  )
}

export function mapState(map: FarmMap, now: number = Date.now()): MapState {
  const last = mapLastUsed(map)
  if (last && daysAgo(last, now) <= IN_USE_DAYS) return "active"
  if (mapIsEmpty(map)) return "empty"
  return last && daysAgo(last, now) <= OLD_DAYS ? "quiet" : "old"
}

/** Nothing on it, nobody on it now, and not used lately. */
export function canDeleteMap(map: FarmMap, now: number = Date.now()): boolean {
  return mapState(map, now) === "empty" && map.members === 0
}

/** What would be lost with the map. */
export function mapContents(map: FarmMap): string {
  const part = (n: number, one: string, many = `${one}s`) =>
    n ? `${n.toLocaleString("en-AU")} ${n === 1 ? one : many}` : ""
  return (
    [
      part(map.paddocks, "paddock"),
      part(map.trails, "trail"),
      part(map.markers, "marker"),
      part(map.records, "record"),
      part(map.overlays, "overlay or drawing", "overlays and drawings"),
    ]
      .filter(Boolean)
      .join(", ") || "Nothing on it"
  )
}

/** Joins ids into sets. */
function unionFind() {
  const parent = new Map<string, string>()
  const find = (id: string): string => {
    const up = parent.get(id) ?? id
    if (up === id) return id
    const root = find(up)
    parent.set(id, root)
    return root
  }
  return { find, join: (a: string, b: string) => parent.set(find(a), find(b)) }
}

/** Calls `join` for every two accounts with the same phone number or name. */
function matchPeople(
  accounts: FarmAccount[],
  join: (a: FarmAccount, b: FarmAccount, kind: LinkKind) => void,
) {
  for (const [kind, key] of [
    ["phone", "phoneKey"],
    ["name", "nameKey"],
  ] as const) {
    const first = new Map<string, FarmAccount>()
    for (const account of accounts) {
      const value = account[key]
      if (!value) continue
      // Our own accounts copy clients' details, so they never join a client.
      const id = `${account.staff}:${value}`
      const match = first.get(id)
      if (match) join(match, account, kind)
      else first.set(id, account)
    }
  }
}

const accountName = (a: FarmAccount) =>
  a.name?.trim() || a.email || "No name on the account"

/** The account to name a farmer by: paying, then the latest used. */
function mainAccount(accounts: FarmAccount[], maps: FarmMap[]): FarmAccount {
  const owners = new Set(maps.map((m) => m.ownerId))
  const score = (a: FarmAccount) =>
    `${+a.paid}${+owners.has(a.id)}${a.lastUsed ?? ""}`
  return [...accounts].sort((a, b) => score(b).localeCompare(score(a)))[0]
}

/** Maps holding at least half of the smaller one's paddocks. */
function copies(overview: FarmOverview): SharedPaddocks[] {
  const byId = new Map(overview.maps.map((m) => [m.id, m]))
  return overview.shared
    .map(([a, b, count]) => ({ a, b, count }))
    .filter(({ a, b, count }) => {
      const [x, y] = [byId.get(a), byId.get(b)]
      return !!x && !!y && count * 2 >= Math.min(x.paddocks, y.paddocks)
    })
}

/** Farmers with more than one map or account, most maps first. */
export function farmGroups(overview: FarmOverview): FarmGroup[] {
  const accounts = new Map(overview.accounts.map((a) => [a.id, a]))
  const maps = new Map(overview.maps.map((m) => [m.id, m]))
  const sets = unionFind()
  const links: { id: string; kind: LinkKind }[] = []
  const join = (a: FarmAccount, b: FarmAccount, kind: LinkKind) => {
    if (a.staff !== b.staff) return
    sets.join(a.id, b.id)
    links.push({ id: a.id, kind })
  }

  matchPeople(overview.accounts, join)
  const shared = copies(overview)
  for (const pair of shared) {
    const a = accounts.get(maps.get(pair.a)!.ownerId)
    const b = accounts.get(maps.get(pair.b)!.ownerId)
    if (a && b) join(a, b, "paddocks")
  }
  const owners = new Set(overview.maps.map((m) => m.ownerId))
  for (const account of overview.accounts) {
    // Someone with their own map who is now on another farmer's map.
    const host = maps.get(account.currentMapId ?? "")?.ownerId
    if (
      !host ||
      host === account.id ||
      account.staff ||
      !owners.has(account.id)
    )
      continue
    const other = accounts.get(host)
    if (other && sets.find(other.id) !== sets.find(account.id))
      join(account, other, "member")
  }

  const groups = new Map<string, FarmGroup>()
  for (const account of overview.accounts) {
    const id = sets.find(account.id)
    const group = groups.get(id) ?? {
      id,
      name: "",
      paid: false,
      staff: account.staff,
      accounts: [],
      maps: [],
      links: [],
      shared: [],
      lastUsed: null,
    }
    group.accounts.push(account)
    groups.set(id, group)
  }
  for (const map of overview.maps)
    groups.get(sets.find(map.ownerId))?.maps.push(map)

  return [...groups.values()]
    .filter((g) => g.maps.length > 1 || g.accounts.length > 1)
    .map((g) => {
      const mapIds = new Set(g.maps.map((m) => m.id))
      const kinds = new Set(
        links.filter((l) => sets.find(l.id) === g.id).map((l) => l.kind),
      )
      const inGroup = shared.filter((s) => mapIds.has(s.a) && mapIds.has(s.b))
      if (inGroup.length) kinds.add("paddocks")
      if (new Set(g.maps.map((m) => m.ownerId)).size < g.maps.length)
        kinds.add("owner")
      return {
        ...g,
        name: accountName(mainAccount(g.accounts, g.maps)),
        paid: g.accounts.some((a) => a.paid),
        links: (
          ["owner", "phone", "name", "paddocks", "member"] as LinkKind[]
        ).filter((k) => kinds.has(k)),
        shared: inGroup,
        lastUsed: latest(g.maps.map(mapLastUsed)),
      }
    })
    .sort(
      (a, b) =>
        b.maps.length - a.maps.length ||
        b.accounts.length - a.accounts.length ||
        (b.lastUsed ?? "").localeCompare(a.lastUsed ?? ""),
    )
}

/** Every client with a map, free or paying, with their accounts put together. */
export function farmers(overview: FarmOverview): Farmer[] {
  const sets = unionFind()
  const clients = overview.accounts.filter((a) => !a.staff)
  matchPeople(clients, (a, b) => sets.join(a.id, b.id))
  const shared = copies(overview)

  const byPerson = new Map<
    string,
    { accounts: FarmAccount[]; maps: FarmMap[] }
  >()
  for (const account of clients) {
    const id = sets.find(account.id)
    const person = byPerson.get(id) ?? { accounts: [], maps: [] }
    person.accounts.push(account)
    byPerson.set(id, person)
  }
  for (const map of overview.maps)
    byPerson.get(sets.find(map.ownerId))?.maps.push(map)

  return [...byPerson]
    .filter(([, { maps }]) => maps.length)
    .map(([id, { accounts, maps }]) => {
      const days: Record<string, number> = {}
      for (const map of maps)
        for (const [day, people] of Object.entries(map.days))
          days[day] = Math.max(days[day] ?? 0, people)

      // Count paddocks copied between their own maps once.
      const counted: FarmMap[] = []
      for (const map of [...maps].sort((a, b) => b.hectares - a.hectares)) {
        const isCopy = counted.some((c) =>
          shared.some(
            (s) =>
              (s.a === map.id && s.b === c.id) ||
              (s.b === map.id && s.a === c.id),
          ),
        )
        if (!isCopy) counted.push(map)
      }

      const main = mainAccount(accounts, maps)
      return {
        id,
        name: accountName(main),
        phone: main.phone || accounts.find((a) => a.phone)?.phone || null,
        paid: accounts.some((a) => a.paid),
        accounts,
        maps,
        joined:
          accounts
            .map((a) => a.joined)
            .filter((d): d is string => !!d)
            .sort()[0] ?? null,
        lastUsed: latest(Object.keys(days)),
        daysUsed: Object.keys(days).length,
        peak: Math.max(0, ...Object.values(days)),
        paddocks: counted.reduce((sum, m) => sum + m.paddocks, 0),
        hectares: counted.reduce((sum, m) => sum + m.hectares, 0),
        days,
      }
    })
}

/** Used it a lot, then nothing for 2 months. Most used first. */
export function stoppedUsing(all: Farmer[], now: number = Date.now()) {
  return all
    .filter(
      (f) =>
        f.daysUsed >= USED_A_LOT_DAYS &&
        daysAgo(f.lastUsed!, now) > IN_USE_DAYS,
    )
    .sort((a, b) => b.daysUsed - a.daysUsed)
}

/** Mapped a big farm but never used it much. Biggest first. */
export function mappedHardlyUsed(all: Farmer[], now: number = Date.now()) {
  const recent = (day: string | null) => !!day && daysAgo(day, now) <= 30
  return all
    .filter(
      (f) =>
        f.hectares >= MAPPED_A_LOT_HA &&
        f.daysUsed < USED_A_LOT_DAYS &&
        !recent(f.lastUsed) &&
        !recent(f.joined),
    )
    .sort((a, b) => b.hectares - a.hectares)
}

/** Days used in each month since AgSKAN started logging use, oldest first. */
export function monthHistory(
  days: Record<string, number>,
  now: number = Date.now(),
): { key: string; days: number }[] {
  const counts = new Map<string, number>()
  for (const day of Object.keys(days)) {
    const key = day.slice(0, 7)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const [year, month] = HISTORY_START.split("-").map(Number)
  const end = new Date(now)
  const length =
    (end.getUTCFullYear() - year) * 12 + end.getUTCMonth() + 1 - month + 1
  return Array.from({ length }, (_, i) => {
    const key = new Date(Date.UTC(year, month - 1 + i, 1))
      .toISOString()
      .slice(0, 7)
    return { key, days: counts.get(key) ?? 0 }
  })
}

// Days used in a month, in the same greens as the other heatmaps.
export const MONTH_HEAT = ["None", "1–2", "3–7", "8–15", "16+"].map(
  (label, i) => ({ label, class: HEAT[i].class }),
)
export function monthHeatClass(days: number): string {
  const step =
    days <= 0 ? 0 : days <= 2 ? 1 : days <= 7 ? 2 : days <= 15 ? 3 : 4
  return MONTH_HEAT[step].class
}

export function matchesFarm(
  item: { name: string; accounts: FarmAccount[]; maps: FarmMap[] },
  query: string,
): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [
    item.name,
    ...item.accounts.flatMap((a) => [a.name, a.company, a.email, a.phone]),
    ...item.maps.map((m) => m.name),
  ].some((text) => text?.toLowerCase().includes(q))
}
