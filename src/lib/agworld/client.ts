// src/lib/agworld/client.ts
// The one fetch path for the Agworld section. Read-only: this module can only
// send GET. Every call is logged (never the key) so the Activity log screen can
// show what was asked and what came back.

import { writable } from "svelte/store"
import type { AgworldAccount } from "$lib/api/agworldApi"

export type AgApi = "v2" | "v3"

export interface AgResult<T = any> {
  ok: boolean
  status: number
  json: T | null
  /** Plain-language reason when `ok` is false. */
  error?: string
  /** Agworld's own error code, when it sent one. */
  code?: string
  /** `meta.stats.total.count`, when it was asked for. */
  total?: number
  cached?: boolean
}

export interface AgLogEntry {
  id: string
  at: string
  accountId: string
  accountName: string
  api: AgApi
  /** Path and query as Agworld sees it. No host, no key. */
  path: string
  status: number
  ok: boolean
  ms: number
  bytes: number
  rows: number | null
  total: number | null
  remaining: number | null
  limit: number | null
  error?: string
}

export interface AgRate {
  limit: number | null
  remaining: number | null
  at: number
}

const LOG_KEY = "agworld_log_v1"
const LOG_MAX = 400

function loadLog(): AgLogEntry[] {
  try {
    const raw =
      typeof sessionStorage !== "undefined"
        ? sessionStorage.getItem(LOG_KEY)
        : null
    return raw ? (JSON.parse(raw) as AgLogEntry[]) : []
  } catch {
    return []
  }
}

/** Newest first. Kept for the browser session only. */
export const agworldLog = writable<AgLogEntry[]>(loadLog())

/** Calls left this minute, per API version, from Agworld's response headers. */
export const agworldRate = writable<Record<AgApi, AgRate>>({
  v2: { limit: null, remaining: null, at: 0 },
  v3: { limit: null, remaining: null, at: 0 },
})

/** Calls waiting or in flight right now. */
export const agworldBusy = writable(0)

let saveTimer: ReturnType<typeof setTimeout> | null = null
function pushLog(entry: AgLogEntry) {
  agworldLog.update((list) => {
    const next = [entry, ...list].slice(0, LOG_MAX)
    if (typeof sessionStorage !== "undefined") {
      if (saveTimer) clearTimeout(saveTimer)
      saveTimer = setTimeout(() => {
        try {
          sessionStorage.setItem(LOG_KEY, JSON.stringify(next))
        } catch {
          /* storage full or blocked: the log is a convenience */
        }
      }, 400)
    }
    return next
  })
}

export function clearAgworldLog() {
  agworldLog.set([])
  try {
    sessionStorage.removeItem(LOG_KEY)
  } catch {
    /* nothing to clear */
  }
}

/** Anything that looks like an Agworld key or bearer token is masked. */
export function scrubSecrets(text: string): string {
  return text
    .replace(/v1_[A-Za-z0-9]{20,}/g, "<key>")
    .replace(/Bearer\s+[A-Za-z0-9._-]{20,}/g, "Bearer <token>")
}

// --- Queue: Agworld allows 4 calls at once. We use 3. ---

const MAX_AT_ONCE = 3
let active = 0
const waiting: Array<() => void> = []

async function slot<T>(run: () => Promise<T>): Promise<T> {
  agworldBusy.update((n) => n + 1)
  if (active >= MAX_AT_ONCE) {
    await new Promise<void>((resolve) => waiting.push(resolve))
  }
  active++
  try {
    return await run()
  } finally {
    active--
    agworldBusy.update((n) => Math.max(0, n - 1))
    waiting.shift()?.()
  }
}

// --- Cache: the same question inside ten minutes is answered from memory. ---

const CACHE_MS = 10 * 60 * 1000
const cache = new Map<string, { at: number; result: AgResult }>()
const inFlight = new Map<string, Promise<AgResult>>()

export function clearAgworldCache(accountId?: string) {
  for (const key of [...cache.keys()]) {
    if (!accountId || key.startsWith(accountId + "|")) cache.delete(key)
  }
}

export type AgParams = Record<string, string | number | boolean | undefined>

// --- An account with no key in it ---
// On the map, a crew member's account carries no key: the key stays on the
// server, and their calls go through whatever is plugged in here (the map
// viewer plugs in the `agworld-read` function). It is handed the path with
// its query and answers as Agworld would: same status, same body.

export type FarmFetch = (
  account: AgworldAccount,
  pathAndQuery: string,
) => Promise<Response>

let farmFetch: FarmFetch | null = null

export function setFarmFetch(send: FarmFetch | null) {
  farmFetch = send
}

function buildQuery(params: AgParams): string {
  const parts: string[] = []
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === "") continue
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
  }
  return parts.length ? "?" + parts.join("&") : ""
}

const REASONS: Record<number, string> = {
  0: "Could not reach Agworld",
  400: "Agworld did not accept the request",
  401: "Not allowed with this key",
  402: "Blocked on this customer's Agworld plan",
  403: "This key does not have permission",
  404: "Not found",
  429: "Too many calls, slow down",
}

function reasonFor(
  status: number,
  json: any,
): { error: string; code?: string } {
  const first = json?.errors?.[0]
  const detail = first?.detail || first?.title
  const base = REASONS[status] || `Agworld answered ${status}`
  return {
    error: detail ? `${base}: ${scrubSecrets(String(detail))}` : base,
    code: first?.code ? String(first.code) : undefined,
  }
}

function headerNumber(res: Response, name: string): number | null {
  const v = res.headers.get(name)
  if (v === null || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * GET one Agworld path. `path` starts with `/api/` (v2) or `/api/v3/` (v3).
 * Goes through the same-origin proxy so the browser is allowed to call it.
 */
export async function agGet<T = any>(
  account: AgworldAccount,
  path: string,
  params: AgParams = {},
  opts: { fresh?: boolean } = {},
): Promise<AgResult<T>> {
  if (!path.startsWith("/api/")) {
    return { ok: false, status: 0, json: null, error: "Bad path" }
  }
  const api: AgApi = path.startsWith("/api/v3/") ? "v3" : "v2"
  const shown = decodeURIComponent(path + buildQuery(params))
  const key = `${account.id}|${shown}`

  if (!opts.fresh) {
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < CACHE_MS) {
      return { ...hit.result, cached: true } as AgResult<T>
    }
    const pending = inFlight.get(key)
    if (pending) return pending as Promise<AgResult<T>>
  }

  const run = slot(async (): Promise<AgResult> => {
    const url = `/agworld-v3-proxy/${account.instance}${path}${buildQuery(params)}`
    const started = performance.now()
    let res: Response | null = null
    let text = ""
    let failure = ""
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (account.apiKey)
          res = await fetch(url, {
            method: "GET",
            headers: {
              Authorization: `API-Key ${account.apiKey}`,
              Accept: "application/vnd.api+json",
            },
          })
        else if (farmFetch)
          res = await farmFetch(account, path + buildQuery(params))
        else throw new Error("No key for this account")
        text = await res.text()
      } catch (e: any) {
        failure = scrubSecrets(String(e?.message || e))
        break
      }
      if (res.status !== 429 || attempt === 1) break
      const wait = Math.min(20, headerNumber(res, "retry-after") ?? 5)
      await new Promise((r) => setTimeout(r, wait * 1000))
    }

    const ms = Math.round(performance.now() - started)
    let json: any = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      json = null
    }
    const status = res?.status ?? 0
    const ok = !!res?.ok && json !== null
    const total = json?.meta?.stats?.total?.count
    const result: AgResult = { ok, status, json: ok ? json : null }
    if (typeof total === "number") result.total = total
    if (!ok) {
      const why = failure
        ? { error: `${REASONS[0]}: ${failure}` }
        : reasonFor(status, json)
      result.error = why.error
      result.code = (why as { code?: string }).code
      result.json = json
    }

    const remaining = res ? headerNumber(res, "x-ratelimit-remaining") : null
    const limit = res ? headerNumber(res, "x-ratelimit-limit") : null
    if (remaining !== null || limit !== null) {
      agworldRate.update((r) => ({
        ...r,
        [api]: { limit, remaining, at: Date.now() },
      }))
    }

    pushLog({
      id:
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : String(Date.now() + Math.random()),
      at: new Date().toISOString(),
      accountId: account.id,
      accountName: account.name,
      api,
      path: scrubSecrets(shown),
      status,
      ok,
      ms,
      bytes: text.length,
      rows: Array.isArray(json?.data)
        ? json.data.length
        : json?.data
          ? 1
          : null,
      total: typeof total === "number" ? total : null,
      remaining,
      limit,
      error: result.error,
    })

    if (ok) cache.set(key, { at: Date.now(), result })
    return result
  })

  inFlight.set(key, run)
  try {
    return (await run) as AgResult<T>
  } finally {
    inFlight.delete(key)
  }
}

/** `/api/v3/growers/{this account's grower}` + rest. */
export function growerPath(account: AgworldAccount, rest: string): string {
  return `/api/v3/growers/${account.growerId}${rest}`
}

/** How many records a v3 list holds, without fetching any of them. */
export async function agCount(
  account: AgworldAccount,
  path: string,
  filters: AgParams = {},
): Promise<AgResult & { count: number | null }> {
  const r = await agGet(account, path, {
    ...filters,
    "page[size]": 0,
    "stats[total]": "count",
  })
  return { ...r, count: r.ok && typeof r.total === "number" ? r.total : null }
}

/** Every page of a list, 100 at a time. Stops at `maxPages`. */
export async function agListAll(
  account: AgworldAccount,
  path: string,
  params: AgParams = {},
  opts: { maxPages?: number; onPage?: (rowsSoFar: number) => void } = {},
): Promise<{ ok: boolean; rows: any[]; error?: string; partial: boolean }> {
  const rows: any[] = []
  const maxPages = opts.maxPages ?? 40
  for (let page = 1; page <= maxPages; page++) {
    const r = await agGet(account, path, {
      ...params,
      "page[size]": 100,
      "page[number]": page,
    })
    if (!r.ok)
      return { ok: false, rows, error: r.error, partial: rows.length > 0 }
    const data: any[] = r.json?.data ?? []
    rows.push(...data)
    opts.onPage?.(rows.length)
    if (data.length < 100) return { ok: true, rows, partial: false }
  }
  return { ok: true, rows, partial: true }
}

/** Fetch several single records side by side (the queue keeps it to 3 at once). */
export async function agMany(
  account: AgworldAccount,
  paths: string[],
): Promise<any[]> {
  const results = await Promise.all(paths.map((p) => agGet(account, p)))
  return results.map((r) => (r.ok ? (r.json?.data ?? null) : null))
}

// --- JSON:API helpers ---

/** The id (or ids) a relationship points at. */
export function rel(resource: any, name: string): string | null {
  const d = resource?.relationships?.[name]?.data
  return d && !Array.isArray(d) ? (d.id ?? null) : null
}

export function rels(resource: any, name: string): string[] {
  const d = resource?.relationships?.[name]?.data
  return Array.isArray(d) ? d.map((x: any) => x.id) : []
}
