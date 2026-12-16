-- ============================================================================
-- Telstra SIMs (and the tablets they're in) that we supply to clients, managed
-- from the Billing tab of the admin dashboard. Admin only. Safe to re-run.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.client_sims (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    -- Digits only, so the same number can't be saved twice with other spacing.
    telstra_number text NOT NULL UNIQUE CHECK (telstra_number ~ '^[0-9]{8,15}$'),
    sim_number     text,
    -- Only when the tablet came from us.
    tablet_id      text,
    plan           text NOT NULL CHECK (plan IN ('prepaid', 'monthly')),
    renews_on      date,
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS client_sims_user_id_idx ON public.client_sims (user_id);

ALTER TABLE public.client_sims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_sims FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_sims TO authenticated;
GRANT ALL ON public.client_sims TO service_role;

-- Same gate as admin_dashboard_query().
DROP POLICY IF EXISTS client_sims_admin ON public.client_sims;
CREATE POLICY client_sims_admin ON public.client_sims
    FOR ALL TO authenticated
    USING (EXISTS (SELECT 1 FROM public.user_settings s
                   WHERE s.user_id = (SELECT auth.uid()) AND s.dev_tools_enabled))
    WITH CHECK (EXISTS (SELECT 1 FROM public.user_settings s
                        WHERE s.user_id = (SELECT auth.uid()) AND s.dev_tools_enabled));
