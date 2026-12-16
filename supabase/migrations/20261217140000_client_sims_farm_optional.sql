-- ============================================================================
-- Lets a SIM sit without a farm, ready to go to another one. Deleting a farm's
-- account now frees its SIMs instead of deleting them. Safe to re-run.
-- ============================================================================

ALTER TABLE public.client_sims ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.client_sims DROP CONSTRAINT IF EXISTS client_sims_user_id_fkey;
ALTER TABLE public.client_sims ADD CONSTRAINT client_sims_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
