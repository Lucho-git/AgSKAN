-- agworld_job_claims_tighten_grants
-- Applied through the Supabase MCP; text copied from the recorded migration.

-- agworld_job_claims: the signed-in role keeps only what the Jobs tool uses.
-- (New tables start with every privilege granted; row level security does
-- not cover TRUNCATE, and nothing deletes from this table.)
revoke all on public.agworld_job_claims from anon;
revoke all on public.agworld_job_claims from authenticated;
grant select, insert, update on public.agworld_job_claims to authenticated;
