// /supabase/functions/_shared/textReminders.ts
// Billing text rules shared by stripe-webhook, cron-invoice-reminders and
// admin-billing. Keep this file free of imports so it can be unit tested.

/** Days after the due date on which an automatic reminder goes out. */
export const REMINDER_DAYS = [0, 1, 3, 7, 14]
export const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Whether billing texts are switched on for this client. No row means ON.
 * If the setting can't be read we return false: a missed text is easier to put
 * right than one sent to a client who was switched off.
 */
export async function textsEnabled(supabase: any, userId: string): Promise<boolean> {
    const { data, error } = await supabase
        .from("text_reminder_settings")
        .select("enabled")
        .eq("user_id", userId)
        .maybeSingle()

    if (error) {
        console.error(`[SMS] Could not read text setting for ${userId}, not sending:`, error.message)
        return false
    }
    return data?.enabled ?? true
}

export interface ReminderStep {
    day: number
    /** When this step becomes due (ISO). */
    date: string
    /** sent | skipped (its window passed unsent) | due (next run) | upcoming */
    state: "sent" | "skipped" | "due" | "upcoming"
    sentAt: string | null
}

export interface ReminderProgress {
    steps: ReminderStep[]
    sentCount: number
    daysOverdue: number
    /** The next automatic reminder, or null once the schedule is finished. */
    next: ReminderStep | null
}

/**
 * Where an open invoice is up to in the automatic schedule. Mirrors the cron,
 * which only ever sends the highest reminder day that has been reached.
 */
export function buildReminderProgress(
    invoice: { dueAt: string | null; createdAt: string },
    sent: { day: number | null; sentAt: string }[],
    now: number = Date.now(),
): ReminderProgress {
    const base = new Date(invoice.dueAt ?? invoice.createdAt).getTime()
    // Without a due date the cron counts from creation and waits a full day.
    const minimumDays = invoice.dueAt ? 0 : 1
    const daysOverdue = Math.floor((now - base) / DAY_MS)
    const threshold = (day: number) => Math.max(day, minimumDays)

    let reached = -1
    REMINDER_DAYS.forEach((day, i) => {
        if (daysOverdue >= threshold(day)) reached = i
    })

    const steps: ReminderStep[] = REMINDER_DAYS.map((day, i) => {
        const record = sent.find((r) => r.day === day)
        return {
            day,
            date: new Date(base + threshold(day) * DAY_MS).toISOString(),
            state: record ? "sent" : i < reached ? "skipped" : i === reached ? "due" : "upcoming",
            sentAt: record?.sentAt ?? null,
        }
    })

    return {
        steps,
        sentCount: steps.filter((s) => s.state === "sent").length,
        daysOverdue,
        next: steps.find((s) => s.state === "due" || s.state === "upcoming") ?? null,
    }
}

/** Starting text for a manual reminder. {link} becomes a short invoice link on send. */
export function manualReminderText(invoice: {
    firstName: string
    number: string | null
    amountDue: number
    dueAt: string | null
    daysOverdue: number
}): string {
    const amount = `$${(invoice.amountDue / 100).toLocaleString("en-AU", { minimumFractionDigits: 2 })}`
    const ref = invoice.number ? ` ${invoice.number}` : ""
    const due = invoice.dueAt
        ? ` ${invoice.daysOverdue >= 1 ? "was" : "is"} due ${new Date(invoice.dueAt).toLocaleDateString("en-AU", { timeZone: "Australia/Perth" })}`
        : " is unpaid"
    return `Hi ${invoice.firstName}, a friendly reminder from AgSKAN that invoice${ref} for ${amount}${due}. View or pay: {link}\nIf you've already paid, please disregard. Contact: service@skanfarming.com`
}
