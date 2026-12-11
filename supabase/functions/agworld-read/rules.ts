// /supabase/functions/agworld-read/rules.ts
// What the crew's reader will fetch from Agworld, and what it takes out of
// the answer. Plain functions with nothing of Deno in them, so the app's own
// tests can run them (src/lib/agworld/readerRules.test.ts).

/** The only things read for the crew: jobs and what hangs off them. */
export const READABLE = [
    "plans",
    "work-orders",
    "recommendations",
    "actuals",
    "activity-fields",
    "activity-product-applications",
    "activity-compound-products",
    "activity-seedings",
    "activity-operations",
    "activity-operator-users",
    "activity-assets",
    "activity-weather-records",
    "activity-problems",
    "seasons",
    "field-boundaries",
] as const

const ID = /^[A-Za-z0-9_-]{1,80}$/
// A query as the app's client writes it: names, numbers, dates and ids,
// with brackets and anything else already percent-encoded.
const QUERY = /^[A-Za-z0-9%_=&.,:+*~!'()-]{0,1500}$/

/**
 * The path to ask Agworld for, or null if it is not one the crew may read.
 * Only this farm's grower, only the resources above (a list, or one of them
 * by id), and nothing that could climb out of that.
 */
export function allowedPath(growerId: string, path: unknown): string | null {
    if (typeof path !== "string" || !ID.test(growerId)) return null
    const cut = path.indexOf("?")
    const name = cut < 0 ? path : path.slice(0, cut)
    const query = cut < 0 ? "" : path.slice(cut + 1)
    const root = `/api/v3/growers/${growerId}/`
    if (!name.startsWith(root)) return null
    const parts = name.slice(root.length).split("/")
    if (parts.length < 1 || parts.length > 2) return null
    if (!(READABLE as readonly string[]).includes(parts[0])) return null
    if (parts.length === 2 && !ID.test(parts[1])) return null
    if (!QUERY.test(query)) return null
    return query ? `${name}?${query}` : name
}

/** Agworld's address for an account's region, or null for one not known. */
export function hostFor(instance: unknown): string | null {
    if (instance === "au") return "https://au.agworld.com"
    if (instance === "us") return "https://us.agworld.com"
    if (instance === "nz") return "https://nz.agworld.co"
    return null
}

/**
 * The same answer with every cost and price taken out, wherever it sits:
 * what a job costs is the account holder's business, not the crew's.
 */
export function stripCosts<T>(value: T): T {
    if (Array.isArray(value)) return value.map(stripCosts) as unknown as T
    if (!value || typeof value !== "object") return value
    const out: Record<string, unknown> = {}
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
        if (/cost|price/i.test(key)) continue
        out[key] = stripCosts(inner)
    }
    return out as T
}
