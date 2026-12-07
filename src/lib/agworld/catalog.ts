// src/lib/agworld/catalog.ts
// Every kind of record Agworld will give us, in plain words. This drives the
// "What we can get" screen; counts and samples are read live.

export type Access =
  | "read"
  | "read_write_pending" // readable now; Agworld has a create call, switched on per integration
  | "oauth_only" // refuses an API key
  | "plan_blocked" // refused on this customer's Agworld plan
  | "search" // catalogue: needs a search word, no totals

export interface Kind {
  key: string
  label: string
  group:
    | "Farm"
    | "Jobs"
    | "On each job"
    | "People and machines"
    | "Catalogues"
    | "Other"
  api: "v2" | "v3"
  /** Path after `/api/v3/growers/{id}` when `scope` is "grower", else the full path. */
  path: string
  scope: "grower" | "global"
  what: string
  access: Access
  /** The create call, where Agworld has one. */
  write?: string
  /** A search word for catalogues, which will not list without one. */
  search?: string
  /** Sorting newest-first is not offered on this list. */
  noSort?: boolean
}

export const KINDS: Kind[] = [
  // Farm
  {
    key: "farms",
    label: "Farms",
    group: "Farm",
    api: "v3",
    path: "/farms",
    scope: "grower",
    access: "read",
    what: "Each farm and which fields are in it.",
  },
  {
    key: "fields",
    label: "Fields",
    group: "Farm",
    api: "v3",
    path: "/fields",
    scope: "grower",
    access: "read",
    what: "Field name, farm, irrigated or not, any restrictions.",
  },
  {
    key: "field-boundaries",
    label: "Field boundaries",
    group: "Farm",
    api: "v3",
    path: "/field-boundaries",
    scope: "grower",
    access: "read",
    what: "The shape and area of a field for one season. A field has one per season.",
  },
  {
    key: "seasons",
    label: "Seasons",
    group: "Farm",
    api: "v3",
    path: "/seasons",
    scope: "grower",
    access: "read",
    noSort: true,
    what: "Each season's name and its start and end dates.",
  },
  {
    key: "field-crops",
    label: "Crops in fields",
    group: "Farm",
    api: "v3",
    path: "/field-crops",
    scope: "grower",
    access: "read",
    what: "What is growing in a field in a season: crop, variety, use.",
  },

  // Jobs
  {
    key: "plans",
    label: "Plans",
    group: "Jobs",
    api: "v3",
    path: "/plans",
    scope: "grower",
    access: "read_write_pending",
    write: "POST …/plan-requests",
    what: "A job the farmer intends to do: field, products, rates, due date, status.",
  },
  {
    key: "work-orders",
    label: "Work orders",
    group: "Jobs",
    api: "v3",
    path: "/work-orders",
    scope: "grower",
    access: "read_write_pending",
    write: "POST …/work-order-requests",
    what: "A job handed to an operator to carry out. Can come from a plan.",
  },
  {
    key: "recommendations",
    label: "Recommendations",
    group: "Jobs",
    api: "v3",
    path: "/recommendations",
    scope: "grower",
    access: "read_write_pending",
    write: "POST …/recommendation-requests",
    what: "A job an agronomist has advised.",
  },
  {
    key: "actuals",
    label: "Actuals",
    group: "Jobs",
    api: "v3",
    path: "/actuals",
    scope: "grower",
    access: "read_write_pending",
    write: "POST …/actual-requests",
    what: "A job that was done: when, where, what went on, what it cost.",
  },
  {
    key: "observations",
    label: "Observations",
    group: "Jobs",
    api: "v3",
    path: "/observations",
    scope: "grower",
    access: "read",
    what: "Scouting notes against a field.",
  },

  // On each job
  {
    key: "activity-fields",
    label: "Fields on a job",
    group: "On each job",
    api: "v3",
    path: "/activity-fields",
    scope: "grower",
    access: "read",
    what: "Which field a job covers and how many hectares of it.",
  },
  {
    key: "activity-product-applications",
    label: "Products applied",
    group: "On each job",
    api: "v3",
    path: "/activity-product-applications",
    scope: "grower",
    access: "read",
    what: "Each chemical or fertiliser line: rate, total, unit cost, total cost.",
  },
  {
    key: "activity-seedings",
    label: "Seed sown",
    group: "On each job",
    api: "v3",
    path: "/activity-seedings",
    scope: "grower",
    access: "read",
    what: "Variety, seeding rate, total weight, cost.",
  },
  {
    key: "activity-operations",
    label: "Operations",
    group: "On each job",
    api: "v3",
    path: "/activity-operations",
    scope: "grower",
    access: "read",
    what: "The work itself as a cost line, for example spreading at a rate per hectare.",
  },
  {
    key: "activity-operator-users",
    label: "Operators on a job",
    group: "On each job",
    api: "v3",
    path: "/activity-operator-users",
    scope: "grower",
    access: "read",
    what: "Who did the job. Only Agworld users can be named.",
  },
  {
    key: "activity-assets",
    label: "Machines on a job",
    group: "On each job",
    api: "v3",
    path: "/activity-assets",
    scope: "grower",
    access: "read",
    what: "Which machine did the job. Only machines set up in Agworld.",
  },
  {
    key: "activity-weather-records",
    label: "Weather on a job",
    group: "On each job",
    api: "v3",
    path: "/activity-weather-records",
    scope: "grower",
    access: "read",
    what: "Temperature, wind, humidity and Delta T noted at the time.",
  },
  {
    key: "activity-problems",
    label: "Pests and weeds on a job",
    group: "On each job",
    api: "v3",
    path: "/activity-problems",
    scope: "grower",
    access: "read",
    what: "What the job was aimed at, with severity.",
  },
  {
    key: "activity-compound-products",
    label: "Custom blends on a job",
    group: "On each job",
    api: "v3",
    path: "/activity-compound-products",
    scope: "grower",
    access: "read",
    what: "Blended products used on a job.",
  },

  // People and machines
  {
    key: "users-me",
    label: "Key owner",
    group: "People and machines",
    api: "v3",
    path: "/api/v3/users/me",
    scope: "global",
    access: "read",
    noSort: true,
    what: "The Agworld user this key was issued for. The key can do what they can.",
  },
  {
    key: "growers",
    label: "Growers",
    group: "People and machines",
    api: "v3",
    path: "/api/v3/growers",
    scope: "global",
    access: "read",
    what: "The farm businesses this key can see.",
  },
  {
    key: "operators",
    label: "Contractors",
    group: "People and machines",
    api: "v3",
    path: "/api/v3/operators",
    scope: "global",
    access: "read",
    what: "Contracting businesses linked to the account.",
  },

  // Catalogues
  {
    key: "products",
    label: "Product catalogue",
    group: "Catalogues",
    api: "v3",
    path: "/api/v3/products",
    scope: "global",
    access: "search",
    search: "glyphosate",
    what: "Agworld's list of chemicals and fertilisers. Search by name; ten results at a time.",
  },
  {
    key: "crop-varieties",
    label: "Crop varieties",
    group: "Catalogues",
    api: "v3",
    path: "/api/v3/crop-varieties",
    scope: "global",
    access: "search",
    search: "wheat",
    what: "Agworld's list of crop varieties.",
  },
  {
    key: "operations",
    label: "Operation types",
    group: "Catalogues",
    api: "v3",
    path: "/api/v3/operations",
    scope: "global",
    access: "search",
    search: "spray",
    what: "Named kinds of work: spraying, spreading, seeding, harvest.",
  },
  {
    key: "problems",
    label: "Pests, weeds and diseases",
    group: "Catalogues",
    api: "v3",
    path: "/api/v3/problems",
    scope: "global",
    access: "search",
    search: "ryegrass",
    what: "Agworld's list of things a job can target.",
  },
  {
    key: "application-methods",
    label: "Application methods",
    group: "Catalogues",
    api: "v3",
    path: "/api/v3/application-methods",
    scope: "global",
    access: "read",
    noSort: true,
    what: "Ground rig, aerial, fertigation and so on.",
  },

  // Other
  {
    key: "stock_item_events",
    label: "Product usage feed",
    group: "Other",
    api: "v2",
    path: "/api/stock_item_events",
    scope: "global",
    access: "read",
    noSort: true,
    what: "Older API. One row per product used on a job, with a link to the job's PDF.",
  },
  {
    key: "layers",
    label: "Picture layers",
    group: "Other",
    api: "v2",
    path: "/api/layers",
    scope: "global",
    access: "read",
    noSort: true,
    write: "POST /api/layers (not tested)",
    what: "Older API. Pictures laid over a field, such as yield or coverage maps.",
  },
  {
    key: "frames",
    label: "Info cards (frames)",
    group: "Other",
    api: "v2",
    path: "/api/frames",
    scope: "global",
    access: "oauth_only",
    noSort: true,
    write: "POST /api/frames",
    what: "Older API. A card of text and figures Agworld shows against a place or a crop.",
  },
  {
    key: "prescriptions",
    label: "Prescriptions",
    group: "Other",
    api: "v2",
    path: "/api/prescriptions",
    scope: "global",
    access: "plan_blocked",
    noSort: true,
    write: "POST /api/prescriptions",
    what: "Older API. Variable-rate maps.",
  },
  {
    key: "webhooks",
    label: "Change notices (webhooks)",
    group: "Other",
    api: "v3",
    path: "/api/v3/webhooks/subscriptions",
    scope: "global",
    access: "oauth_only",
    noSort: true,
    write: "POST /api/v3/webhooks/subscriptions",
    what: "Agworld tells us when a job, field or boundary is created or changed.",
  },
]

export const ACCESS_LABEL: Record<
  Access,
  { label: string; tone: "ok" | "soon" | "no" }
> = {
  read: { label: "Read", tone: "ok" },
  read_write_pending: { label: "Read · write on request", tone: "soon" },
  oauth_only: { label: "Needs customer sign-in", tone: "no" },
  plan_blocked: { label: "Blocked on their plan", tone: "no" },
  search: { label: "Search", tone: "ok" },
}

/** "application_rate" → "Application rate". */
export function humanKey(key: string): string {
  const words = key.replace(/_/g, " ")
  return words.charAt(0).toUpperCase() + words.slice(1)
}
