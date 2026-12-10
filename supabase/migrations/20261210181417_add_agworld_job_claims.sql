-- add_agworld_job_claims
-- Applied through the Supabase MCP; text copied from the recorded migration.

-- ============================================================================
-- Who has an Agworld job (agworld_job_claims)
-- ============================================================================
-- The map viewer's Jobs tool lists a farm's Agworld plans and work orders.
-- The stored Agworld key cannot write, so taking a job, or giving it to one
-- of the crew, is kept here: one row a job a map, saying who has it, who
-- gave it and when they said yes. Handing a job back clears the holder and
-- keeps the row.
--
-- job_id is the Agworld id (PLN-…, WOR-…). A row for a stand-in job used
-- for testing carries the id with a DEMO- prefix and demo = true, and is
-- only shown where the demo switch is on.
--
-- job_name, job_kind and due_at are the job as last seen in Agworld, so a
-- person given a job can see what it is even where they cannot read Agworld.
--
-- A trail can later be tied to a job by (master_map_id, job_id).
--
-- Additive. Safe to re-run.
-- ============================================================================

create table if not exists public.agworld_job_claims (
    id             uuid primary key default gen_random_uuid(),
    master_map_id  uuid not null references public.master_maps(id) on delete cascade,
    job_id         text not null check (char_length(job_id) between 1 and 80),
    demo           boolean not null default false,
    job_name       text not null default '' check (char_length(job_name) <= 200),
    job_kind       text not null default 'plan' check (job_kind in ('plan', 'work_order')),
    due_at         timestamptz,
    -- who has it now; null once it has been handed back
    holder_id      uuid,
    holder_name    text,
    given_by       uuid not null,
    given_by_name  text,
    -- when the holder said they are on it (at once, if they took it themselves)
    accepted_at    timestamptz,
    done_at        timestamptz,
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now(),
    constraint agworld_job_claims_one_per_job unique (master_map_id, job_id),
    constraint agworld_job_claims_demo_matches_id check (demo = (job_id like 'DEMO-%'))
);

create index if not exists agworld_job_claims_holder_idx
    on public.agworld_job_claims (master_map_id, holder_id);

drop trigger if exists agworld_job_claims_modtime on public.agworld_job_claims;
create trigger agworld_job_claims_modtime
    before update on public.agworld_job_claims
    for each row execute function public.update_modified_column();

alter table public.agworld_job_claims enable row level security;

-- Everyone on the map can see who has what.
drop policy if exists agworld_job_claims_select on public.agworld_job_claims;
create policy agworld_job_claims_select on public.agworld_job_claims
    for select to authenticated
    using (
        master_map_id = (select p.master_map_id from public.profiles p where p.id = auth.uid())
    );

-- The crew (not viewers) can take a job or give it away, on their own map,
-- signed as themselves.
drop policy if exists agworld_job_claims_insert on public.agworld_job_claims;
create policy agworld_job_claims_insert on public.agworld_job_claims
    for insert to authenticated
    with check (
        given_by = auth.uid()
        and master_map_id = (select p.master_map_id from public.profiles p where p.id = auth.uid())
        and coalesce((select p.map_role from public.profiles p where p.id = auth.uid()), 'member') <> 'viewer'
    );

-- A job is moved on by whoever has it, whoever gave it, the map's owner,
-- or (while nobody has it) any of the crew.
drop policy if exists agworld_job_claims_update on public.agworld_job_claims;
create policy agworld_job_claims_update on public.agworld_job_claims
    for update to authenticated
    using (
        master_map_id = (select p.master_map_id from public.profiles p where p.id = auth.uid())
        and coalesce((select p.map_role from public.profiles p where p.id = auth.uid()), 'member') <> 'viewer'
        and (
            holder_id is null
            or holder_id = auth.uid()
            or given_by = auth.uid()
            or exists (
                select 1 from public.master_maps m
                where m.id = agworld_job_claims.master_map_id
                  and m.master_user_id = auth.uid()
            )
        )
    )
    with check (
        master_map_id = (select p.master_map_id from public.profiles p where p.id = auth.uid())
    );

revoke all on public.agworld_job_claims from anon;
grant all on public.agworld_job_claims to service_role;
grant select, insert, update on public.agworld_job_claims to authenticated;

-- Realtime: the rest of the crew sees a job taken or given as it happens.
do $$
begin
    alter publication supabase_realtime add table public.agworld_job_claims;
exception
    when duplicate_object then null;
end
$$;
