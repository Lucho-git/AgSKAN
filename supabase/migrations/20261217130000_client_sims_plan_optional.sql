-- ============================================================================
-- Lets a SIM be saved before we know which Telstra plan it's on, and keeps when
-- it was activated, and the login and vehicle its tablet is used with. Safe to
-- re-run.
-- ============================================================================

ALTER TABLE public.client_sims ALTER COLUMN plan DROP NOT NULL;
ALTER TABLE public.client_sims ADD COLUMN IF NOT EXISTS active_since date;
ALTER TABLE public.client_sims ADD COLUMN IF NOT EXISTS tablet_login text;
ALTER TABLE public.client_sims ADD COLUMN IF NOT EXISTS vehicle text;
