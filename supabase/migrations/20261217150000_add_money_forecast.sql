-- ============================================================================
-- The money forecast on the Billing tab of the admin dashboard: what's in the
-- bank to start from, and expenses added by hand. Admin only. Safe to re-run.
-- ============================================================================

-- One row, shared by every admin.
CREATE TABLE IF NOT EXISTS public.money_forecast_settings (
    id              boolean PRIMARY KEY DEFAULT true CHECK (id),
    starting_cents  bigint NOT NULL,
    updated_at      timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.money_forecast_settings (starting_cents)
VALUES (2100000) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.money_forecast_expenses (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    label         text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 80),
    amount_cents  bigint NOT NULL CHECK (amount_cents > 0),
    repeats       text NOT NULL CHECK (repeats IN ('monthly', 'once')),
    -- First of the month it's paid in, or starts in when it repeats.
    month         date NOT NULL CHECK (extract(day FROM month) = 1),
    created_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.money_forecast_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.money_forecast_expenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.money_forecast_settings, public.money_forecast_expenses
    FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.money_forecast_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.money_forecast_expenses TO authenticated;
GRANT ALL ON public.money_forecast_settings, public.money_forecast_expenses
    TO service_role;

-- Same gate as client_sims.
DROP POLICY IF EXISTS money_forecast_settings_admin ON public.money_forecast_settings;
CREATE POLICY money_forecast_settings_admin ON public.money_forecast_settings
    FOR ALL TO authenticated
    USING (EXISTS (SELECT 1 FROM public.user_settings s
                   WHERE s.user_id = (SELECT auth.uid()) AND s.dev_tools_enabled))
    WITH CHECK (EXISTS (SELECT 1 FROM public.user_settings s
                        WHERE s.user_id = (SELECT auth.uid()) AND s.dev_tools_enabled));

DROP POLICY IF EXISTS money_forecast_expenses_admin ON public.money_forecast_expenses;
CREATE POLICY money_forecast_expenses_admin ON public.money_forecast_expenses
    FOR ALL TO authenticated
    USING (EXISTS (SELECT 1 FROM public.user_settings s
                   WHERE s.user_id = (SELECT auth.uid()) AND s.dev_tools_enabled))
    WITH CHECK (EXISTS (SELECT 1 FROM public.user_settings s
                        WHERE s.user_id = (SELECT auth.uid()) AND s.dev_tools_enabled));
