-- ============================================================================
-- Per-client switch for billing texts (invoice, receipt and overdue reminders),
-- managed from the Billing tab of the admin dashboard, plus support for logging
-- reminders sent by hand. Safe to re-run.
-- ============================================================================

-- No row = texts ON, so every client is on by default.
CREATE TABLE IF NOT EXISTS public.text_reminder_settings (
    user_id    uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    enabled    boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid
);

-- No policies on purpose: only edge functions (service role) read or write this.
ALTER TABLE public.text_reminder_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.text_reminder_settings FROM anon, authenticated;
GRANT ALL ON public.text_reminder_settings TO service_role;

-- 'auto' = reminder schedule, 'manual' = sent from the admin dashboard.
ALTER TABLE public.invoice_reminders
    ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'auto';

-- Manual reminders sit outside the day 0/1/3/7/14 schedule, so they carry no day.
-- The unique (stripe_invoice_id, reminder_day) index ignores nulls, which lets an
-- invoice have several manual reminders without affecting the automatic ones.
ALTER TABLE public.invoice_reminders
    ALTER COLUMN reminder_day DROP NOT NULL;
