-- Whether the crew on the linked map may read this account's Agworld jobs
-- through the agworld-read function. Off unless turned on for the account:
-- the key belongs to whoever saved it, and sharing what it reads is a choice.
alter table public.agworld_accounts
    add column if not exists crew_can_read boolean not null default false;

comment on column public.agworld_accounts.crew_can_read is
    'When true, crew (not viewers) on linked_map_id may read this account''s Agworld jobs through the agworld-read edge function. The key itself is never handed out.';
