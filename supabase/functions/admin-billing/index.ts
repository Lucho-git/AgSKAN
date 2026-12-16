// /supabase/functions/admin-billing/index.ts
// Admin-only data and actions behind the Billing tab of the admin dashboard.
//   { action: "list" }                              paying clients, and farms with our SIMs
//   { action: "set_texts", userId, enabled }        switch a client's billing texts
//   { action: "send_reminder", invoiceId, message } text one client about one open invoice
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"
import Stripe from "https://esm.sh/stripe@14?target=deno"
import {
    DAY_MS,
    buildReminderProgress,
    manualReminderText,
    textsEnabled,
} from "../_shared/textReminders.ts"

const supabaseUrl = Deno.env.get("PUBLIC_SUPABASE_URL") ?? Deno.env.get("SUPABASE_URL")!
const supabaseServiceRole =
    Deno.env.get("PRIVATE_SUPABASE_SERVICE_ROLE") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
const smsDryRun = Deno.env.get("SMS_DRY_RUN") === "true"

const stripe = new Stripe(Deno.env.get("PRIVATE_STRIPE_API_KEY")!, {
    apiVersion: "2023-10-16",
    httpClient: Stripe.createFetchHttpClient(),
})
const supabase = createClient(supabaseUrl, supabaseServiceRole)

const PRO_PRODUCT_ID = "prod_U9qgyqB2m0KN8p"
const SHORT_DOMAIN = "https://agskan.com/p"
const MAX_SMS_LENGTH = 500
const RESEND_GUARD_MS = 60 * 1000
const RECENT_PAYMENTS = 5
// Best subscription first, for customers that have more than one.
const STATUS_ORDER = ["active", "trialing", "past_due", "unpaid", "incomplete", "paused"]

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
}

function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
}

/** An error whose message is safe to show to the admin. */
class UserError extends Error {
    constructor(message: string, public status = 400) {
        super(message)
    }
}

const iso = (seconds: number | null | undefined) =>
    seconds ? new Date(seconds * 1000).toISOString() : null
const idOf = (ref: any): string | null => (typeof ref === "string" ? ref : ref?.id ?? null)

async function listAll(fetchPage: (startingAfter?: string) => Promise<any>): Promise<any[]> {
    const rows: any[] = []
    let cursor: string | undefined
    while (true) {
        const page = await fetchPage(cursor)
        rows.push(...page.data)
        if (!page.has_more || page.data.length === 0) return rows
        cursor = page.data[page.data.length - 1].id
    }
}

async function selectAll(query: (from: number, to: number) => any): Promise<any[]> {
    const rows: any[] = []
    for (let from = 0; ; from += 1000) {
        const { data, error } = await query(from, from + 999)
        if (error) throw new Error(error.message)
        rows.push(...data)
        if (data.length < 1000) return rows
    }
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = new Array(items.length)
    let next = 0
    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (next < items.length) {
                const i = next++
                results[i] = await fn(items[i])
            }
        }),
    )
    return results
}

/** Seats on each plan, named the way stripe-webhook names them. */
function plansOf(subscription: any): { name: string; seats: number }[] {
    const items = subscription.items?.data ?? []
    const pro = items.filter((i: any) => idOf(i.price?.product) === PRO_PRODUCT_ID)
    const seats = new Map<string, number>()
    for (const item of pro.length > 0 ? pro : items.slice(0, 1)) {
        const name = item.price?.nickname || "AgSKAN Pro Annual (Standard)"
        seats.set(name, (seats.get(name) ?? 0) + (item.quantity ?? 0))
    }
    return [...seats].map(([name, count]) => ({ name, seats: count }))
}

/** Card, direct debit etc. from a payment method, a charge's details or an old-style saved card. */
function methodOf(source: any) {
    if (!source || typeof source === "string") return null
    const card = source.card ?? (source.object === "card" ? source : null)
    if (card) {
        return {
            kind: "card",
            last4: card.last4 ?? null,
            expMonth: card.exp_month ?? null,
            expYear: card.exp_year ?? null,
        }
    }
    if (source.type === "au_becs_debit") return { kind: "direct_debit", last4: source.au_becs_debit?.last4 ?? null }
    if (source.type === "customer_balance") return { kind: "bank_transfer" }
    return { kind: "other", name: source.type ?? source.object ?? null }
}

/** What Stripe will charge next, in the order Stripe picks it. */
function savedMethod(subscription: any) {
    const customer = subscription.customer
    return methodOf(
        subscription.default_payment_method ??
            subscription.default_source ??
            customer?.invoice_settings?.default_payment_method ??
            customer?.default_source,
    )
}

/** Latest paid invoices, newest first, and how each was paid. Null if Stripe can't say. */
async function recentPayments(customerId: string) {
    try {
        const page: any = await stripe.invoices.list({
            customer: customerId,
            status: "paid",
            limit: 20,
            expand: ["data.charge"],
        })
        return page.data
            .filter((inv: any) => (inv.total ?? 0) > 0)
            .slice(0, RECENT_PAYMENTS)
            .map((inv: any) => ({
                id: inv.id,
                number: inv.number,
                amount: inv.total,
                currency: inv.currency,
                paidAt: iso(inv.status_transitions?.paid_at ?? inv.created),
                collectionMethod: inv.collection_method,
                // Marked as paid by hand in Stripe, which is how EFT payments are recorded.
                method: inv.paid_out_of_band
                    ? { kind: "bank_transfer" }
                    : inv.amount_due === 0
                        ? { kind: "credit" }
                        : methodOf(inv.charge?.payment_method_details),
            }))
    } catch (err: any) {
        console.error(`[admin-billing] Payments failed for ${customerId}:`, err?.message ?? err)
        return null
    }
}

/** Next renewal as Stripe would bill it today. Null when nothing more will be billed. */
async function nextInvoice(subscription: any) {
    try {
        const upcoming: any = await stripe.invoices.retrieveUpcoming({ subscription: subscription.id })
        const issuedAt = upcoming.next_payment_attempt ?? upcoming.period_end ?? subscription.current_period_end
        const dueAt = subscription.collection_method === "send_invoice"
            ? upcoming.due_date ?? issuedAt + ((subscription.days_until_due ?? 0) * DAY_MS) / 1000
            : issuedAt
        return {
            amount: upcoming.amount_due ?? 0,
            currency: upcoming.currency,
            issuedAt: iso(issuedAt),
            dueAt: iso(dueAt),
        }
    } catch (err: any) {
        if (err?.code !== "invoice_upcoming_none") {
            console.error(`[admin-billing] Upcoming invoice failed for ${subscription.id}:`, err?.message ?? err)
        }
        return null
    }
}

function firstNameOf(profile: any, customer: any): string {
    const name = (profile?.full_name ?? customer?.name ?? "").trim()
    return name ? name.split(/\s+/)[0] : "there"
}

async function listClients() {
    const [subscriptions, openInvoices, links, sims] = await Promise.all([
        // Stripe leaves cancelled subscriptions out unless asked for them.
        listAll((starting_after) =>
            stripe.subscriptions.list({
                limit: 100,
                starting_after,
                expand: [
                    "data.default_payment_method",
                    "data.default_source",
                    "data.customer.invoice_settings.default_payment_method",
                    "data.customer.default_source",
                ],
            })),
        listAll((starting_after) =>
            stripe.invoices.list({ status: "open", limit: 100, starting_after, expand: ["data.customer"] })),
        selectAll((from, to) =>
            supabase.from("stripe_customers").select("user_id, stripe_customer_id").order("user_id").range(from, to)),
        selectAll((from, to) => supabase.from("client_sims").select("user_id").order("id").range(from, to)),
    ])

    const customers = new Map<string, { customer: any; subscriptions: any[]; invoices: any[] }>()
    const bucket = (ref: any) => {
        const id = idOf(ref)!
        if (!customers.has(id)) customers.set(id, { customer: ref, subscriptions: [], invoices: [] })
        return customers.get(id)!
    }
    for (const s of subscriptions) {
        if (STATUS_ORDER.includes(s.status)) bucket(s.customer).subscriptions.push(s)
    }
    for (const inv of openInvoices) {
        if (inv.customer && (inv.amount_due ?? 0) > 0) bucket(inv.customer).invoices.push(inv)
    }

    // Farms on trial have nothing to bill yet, but their SIMs still need managing.
    const customerByUser = new Map(links.map((l) => [l.user_id, l.stripe_customer_id]))
    const simCustomers = [...new Set(sims.map((s) => customerByUser.get(s.user_id)))]
        .filter((id) => id && !customers.has(id)) as string[]
    const found = await mapLimit(simCustomers, 10, (id) =>
        stripe.customers.retrieve(id).catch(() => id))
    found.forEach((customer) => bucket(customer))

    const userByCustomer = new Map(links.map((l) => [l.stripe_customer_id, l.user_id]))
    const userIds = [...customers.keys()].map((id) => userByCustomer.get(id)).filter(Boolean) as string[]

    const inUsers = async (table: string, columns: string, key = "user_id") => {
        if (userIds.length === 0) return []
        const { data, error } = await supabase.from(table).select(columns).in(key, userIds)
        if (error) throw new Error(`${table}: ${error.message}`)
        return data as any[]
    }
    const [profiles, appSubs, settings, reminders] = await Promise.all([
        inUsers("profiles", "id, full_name, email, mobile, company_name", "id"),
        inUsers("user_subscriptions", "user_id, subscription_status, current_seats"),
        inUsers("text_reminder_settings", "user_id, enabled"),
        inUsers("invoice_reminders", "user_id, stripe_invoice_id, reminder_day, sent_at, source"),
    ])
    const byKey = (rows: any[], key: string) => new Map(rows.map((r) => [r[key], r]))
    const profileById = byKey(profiles, "id")
    const appSubByUser = byKey(appSubs, "user_id")
    const settingByUser = byKey(settings, "user_id")

    const clients = await mapLimit([...customers.entries()], 10, async ([customerId, entry]) => {
        const userId = userByCustomer.get(customerId) ?? null
        const profile = userId ? profileById.get(userId) : null
        const appSub = userId ? appSubByUser.get(userId) : null
        const { customer } = entry
        const subscription = entry.subscriptions.sort(
            (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status),
        )[0] ?? null
        const history = reminders
            .filter((r) => r.user_id === userId)
            .sort((a, b) => b.sent_at.localeCompare(a.sent_at))
        const plans = subscription ? plansOf(subscription) : []
        const [upcoming, payments] = await Promise.all([
            subscription ? nextInvoice(subscription) : null,
            recentPayments(customerId),
        ])

        return {
            customerId,
            userId,
            name: profile?.full_name?.trim() || customer?.name || customer?.email || customerId,
            company: profile?.company_name || null,
            loginEmail: profile?.email || null,
            billingEmail: customer?.email || null,
            phone: customer?.phone || profile?.mobile || null,
            textsEnabled: userId ? settingByUser.get(userId)?.enabled ?? true : false,
            appSeats: appSub?.current_seats ?? null,
            appStatus: appSub?.subscription_status ?? null,
            subscriptionCount: entry.subscriptions.length,
            subscription: subscription && {
                id: subscription.id,
                status: subscription.status,
                seats: plans.reduce((sum, p) => sum + p.seats, 0),
                plans,
                interval: subscription.items?.data?.[0]?.price?.recurring?.interval ?? null,
                collectionMethod: subscription.collection_method,
                daysUntilDue: subscription.days_until_due ?? null,
                cancelAt: iso(
                    subscription.cancel_at ??
                        (subscription.cancel_at_period_end ? subscription.current_period_end : null),
                ),
                paymentMethod: savedMethod(subscription),
                nextInvoice: upcoming,
            },
            payments,
            openInvoices: entry.invoices
                .sort((a, b) => (a.due_date ?? a.created) - (b.due_date ?? b.created))
                .map((inv) => {
                    const dueAt = iso(inv.due_date)
                    const createdAt = iso(inv.created)!
                    const progress = buildReminderProgress(
                        { dueAt, createdAt },
                        history
                            .filter((r) => r.stripe_invoice_id === inv.id)
                            .map((r) => ({ day: r.reminder_day, sentAt: r.sent_at })),
                    )
                    return {
                        id: inv.id,
                        number: inv.number,
                        amountDue: inv.amount_due,
                        currency: inv.currency,
                        collectionMethod: inv.collection_method,
                        dueAt,
                        createdAt,
                        url: inv.hosted_invoice_url ?? null,
                        progress,
                        defaultMessage: manualReminderText({
                            firstName: firstNameOf(profile, customer),
                            number: inv.number,
                            amountDue: inv.amount_due,
                            dueAt,
                            daysOverdue: progress.daysOverdue,
                        }),
                    }
                }),
            history: history.map((r) => ({
                invoiceId: r.stripe_invoice_id,
                day: r.reminder_day,
                sentAt: r.sent_at,
                source: r.source,
            })),
        }
    })

    return { clients }
}

async function setTexts(adminId: string, body: any) {
    if (typeof body.userId !== "string" || typeof body.enabled !== "boolean") {
        throw new UserError("Missing client or setting")
    }
    const { error } = await supabase.from("text_reminder_settings").upsert({
        user_id: body.userId,
        enabled: body.enabled,
        updated_at: new Date().toISOString(),
        updated_by: adminId,
    })
    if (error) throw new Error(error.message)
    return { enabled: body.enabled }
}

async function shortenUrl(longUrl: string): Promise<string> {
    const code = crypto.randomUUID().slice(0, 6)
    const { error } = await supabase.from("short_urls").insert({ code, long_url: longUrl })
    if (error) {
        console.error("[admin-billing] shortenUrl failed:", error.message)
        return longUrl
    }
    return `${SHORT_DOMAIN}/${code}`
}

async function sendReminder(authHeader: string, body: any) {
    const template = typeof body.message === "string" ? body.message.trim() : ""
    if (typeof body.invoiceId !== "string" || !template) throw new UserError("Missing invoice or message")

    // Everything is re-checked here: the page may have been open for a while.
    const invoice: any = await stripe.invoices.retrieve(body.invoiceId, { expand: ["customer"] })
    if (invoice.status !== "open" || (invoice.amount_due ?? 0) <= 0) {
        throw new UserError("This invoice is no longer waiting on payment. Refresh to see the latest.", 409)
    }

    const { data: link, error: linkError } = await supabase
        .from("stripe_customers")
        .select("user_id")
        .eq("stripe_customer_id", idOf(invoice.customer))
        .maybeSingle()
    if (linkError) throw new Error(linkError.message)
    if (!link) throw new UserError("This Stripe customer isn't linked to an AgSKAN account")

    if (!(await textsEnabled(supabase, link.user_id))) {
        throw new UserError("Texts are switched off for this client", 409)
    }

    const { data: recent, error: recentError } = await supabase
        .from("invoice_reminders")
        .select("id")
        .eq("stripe_invoice_id", invoice.id)
        .gte("sent_at", new Date(Date.now() - RESEND_GUARD_MS).toISOString())
        .limit(1)
    if (recentError) throw new Error(recentError.message)
    if (recent.length > 0) throw new UserError("A reminder for this invoice was sent less than a minute ago", 409)

    let phone = invoice.customer?.phone ?? null
    if (!phone) {
        const { data: profile } = await supabase
            .from("profiles").select("mobile").eq("id", link.user_id).maybeSingle()
        phone = profile?.mobile ?? null
    }
    if (!phone) throw new UserError("No mobile number for this client in Stripe or AgSKAN")

    let message = template
    if (template.includes("{link}")) {
        const url = invoice.hosted_invoice_url
            ? await shortenUrl(invoice.hosted_invoice_url)
            : "https://agskan.com/account/billing"
        message = template.replaceAll("{link}", url)
    }
    if (message.length > MAX_SMS_LENGTH) throw new UserError(`Message is too long (max ${MAX_SMS_LENGTH})`)

    if (smsDryRun) {
        console.log(`[admin-billing] DRY RUN, would text ${phone}: ${message}`)
        return { dryRun: true }
    }

    // send-sms holds the ClickSend account and formats the number.
    const res = await fetch(`${supabaseUrl}/functions/v1/send-sms`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: authHeader },
        body: JSON.stringify({ phone, message }),
    })
    if (!res.ok) {
        const detail = await res.json().catch(() => null)
        throw new UserError(detail?.error ?? "Could not send the text", 502)
    }

    const sentAt = new Date().toISOString()
    const { error: logError } = await supabase.from("invoice_reminders").insert({
        user_id: link.user_id,
        stripe_invoice_id: invoice.id,
        stripe_subscription_id: idOf(invoice.subscription),
        reminder_day: null,
        sent_at: sentAt,
        source: "manual",
    })
    // The text has gone, so never report this as a failed send.
    if (logError) console.error("[admin-billing] Sent but not logged:", logError.message)

    return { sentAt, logged: !logError }
}

serve(async (req: Request) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405)

    try {
        const authHeader = req.headers.get("Authorization")
        if (!authHeader) return json({ error: "Missing auth header" }, 401)
        const { data: { user }, error: authError } =
            await supabase.auth.getUser(authHeader.replace("Bearer ", ""))
        if (authError || !user) return json({ error: "Unauthorized" }, 401)

        // Same gate as admin_dashboard_query() and send-sms.
        const { data: settings } = await supabase
            .from("user_settings")
            .select("dev_tools_enabled")
            .eq("user_id", user.id)
            .single()
        if (settings?.dev_tools_enabled !== true) return json({ error: "Admin access required" }, 403)

        const body = await req.json().catch(() => ({}))
        switch (body.action) {
            case "list":
                return json(await listClients())
            case "set_texts":
                return json(await setTexts(user.id, body))
            case "send_reminder":
                return json(await sendReminder(authHeader, body))
            default:
                return json({ error: "Unknown action" }, 400)
        }
    } catch (err) {
        if (err instanceof UserError) return json({ error: err.message }, err.status)
        console.error("[admin-billing] Error:", err instanceof Error ? err.message : err)
        return json({ error: "Something went wrong loading billing" }, 500)
    }
})
