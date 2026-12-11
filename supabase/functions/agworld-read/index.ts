// /supabase/functions/agworld-read/index.ts
// Lets the crew on a farm's map read that farm's Agworld jobs.
//
// The Agworld key belongs to whoever saved it, and only they can read it
// (agworld_accounts is theirs alone). Everyone else on the map asks here:
// this checks who is asking and which map they are on, finds the Agworld
// account joined to that map, and does the read for them. The key never
// leaves the server.
//
// Read-only, and narrow: only GETs, only that farm's grower, only jobs and
// what hangs off them (see rules.ts), with costs taken out. Viewers of a
// map are not crew and get nothing, and nor does anyone unless the account
// has been opened to its crew (agworld_accounts.crew_can_read).
//
// POST { op: "account" }               → { id, instance, growerId, linkedMapId }
// POST { op: "get", account, path }    → Agworld's own answer, passed on
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import { allowedPath, hostFor, stripCosts } from "./rules.ts"

const supabaseUrl =
    Deno.env.get("SUPABASE_URL") ?? Deno.env.get("PUBLIC_SUPABASE_URL")!
const serviceRole =
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
    Deno.env.get("PRIVATE_SUPABASE_SERVICE_ROLE")!

const PASSED_ON = ["retry-after", "x-ratelimit-remaining", "x-ratelimit-limit"]

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Expose-Headers": PASSED_ON.join(", "),
}

function json(body: unknown, status: number, extra: Record<string, string> = {}) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...corsHeaders, ...extra, "Content-Type": "application/json" },
    })
}

// Everyone on a map is shown the same thing, so one phone's read serves the
// next for a few minutes: the whole crew shares one Agworld key and its
// rate limit.
const KEEP_MS = 5 * 60 * 1000
const KEEP_MAX = 400
const kept = new Map<string, { at: number; body: string }>()

function remember(key: string, body: string) {
    if (kept.size >= KEEP_MAX) {
        const oldest = kept.keys().next().value
        if (oldest !== undefined) kept.delete(oldest)
    }
    kept.set(key, { at: Date.now(), body })
}

serve(async (req: Request) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405)

    try {
        const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "")
        if (!token) return json({ error: "Not signed in" }, 401)

        const supabase = createClient(supabaseUrl, serviceRole, {
            auth: { persistSession: false, autoRefreshToken: false },
        })
        const { data: { user }, error: authError } = await supabase.auth.getUser(token)
        if (authError || !user) return json({ error: "Not signed in" }, 401)

        let body: Record<string, unknown>
        try {
            body = await req.json()
        } catch {
            return json({ error: "Bad request" }, 400)
        }

        // Which map this person is on, and whether they are crew there.
        const { data: profile } = await supabase
            .from("profiles")
            .select("master_map_id, map_role")
            .eq("id", user.id)
            .maybeSingle()
        if (!profile?.master_map_id) return json({ error: "Not on a map" }, 403)
        if (profile.map_role === "viewer") return json({ error: "Crew only" }, 403)

        // The Agworld account joined to that map and opened to its crew (the
        // first, as the app takes it).
        const { data: accounts } = await supabase
            .from("agworld_accounts")
            .select("id, instance, grower_id, api_key, linked_map_id")
            .eq("linked_map_id", profile.master_map_id)
            .eq("crew_can_read", true)
            .order("created_at")
            .limit(1)
        const account = accounts?.[0]
        const host = hostFor(account?.instance || "au")
        if (!account?.api_key || !account.grower_id || !host)
            return json({ error: "No Agworld account on this map" }, 404)

        if (body.op === "account")
            return json(
                {
                    id: account.id,
                    instance: account.instance || "au",
                    growerId: account.grower_id,
                    linkedMapId: account.linked_map_id,
                },
                200,
            )

        if (body.op !== "get") return json({ error: "Bad request" }, 400)
        if (body.account !== account.id) return json({ error: "Not your farm's account" }, 403)
        const path = allowedPath(String(account.grower_id), body.path)
        if (!path) return json({ error: "Not something the crew can read" }, 403)

        const key = `${account.id}|${path}`
        const hit = kept.get(key)
        if (hit && Date.now() - hit.at < KEEP_MS)
            return new Response(hit.body, {
                status: 200,
                headers: { ...corsHeaders, "Content-Type": "application/vnd.api+json" },
            })

        const res = await fetch(host + path, {
            method: "GET",
            headers: {
                Authorization: `API-Key ${account.api_key}`,
                Accept: "application/vnd.api+json",
            },
        })
        const text = await res.text()
        const passed: Record<string, string> = {}
        for (const name of PASSED_ON) {
            const value = res.headers.get(name)
            if (value) passed[name] = value
        }
        let out = ""
        try {
            out = text ? JSON.stringify(stripCosts(JSON.parse(text))) : ""
        } catch {
            // Not JSON (a gateway's error page, say): pass on nothing of it.
            return json({ error: "Agworld gave an answer that could not be read" }, 502, passed)
        }
        if (res.status === 200) remember(key, out)
        return new Response(out, {
            status: res.status,
            headers: { ...corsHeaders, ...passed, "Content-Type": "application/vnd.api+json" },
        })
    } catch (_error) {
        // (Nothing of the failure is passed on or logged: it could name the key.)
        return json({ error: "Could not read Agworld" }, 500)
    }
})
