-- ============================================================================
-- Estimates how many Supabase Realtime messages each map uses, for the Billing
-- tab of the admin dashboard. Supabase only reports a total for the project.
--
-- Every 5 minutes this looks at who is connected and who is sending positions,
-- and assumes the last 5 minutes were the same. It only reads the live tables,
-- so it can't slow down or break the map. Safe to re-run.
--
-- Supabase counts a broadcast once for the sender and once per device that
-- receives it, and a table change once per device listening. Left out because
-- they are tiny: markers, messages, presence, joins and trail starts and ends.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.realtime_usage_daily (
    master_map_id uuid NOT NULL REFERENCES public.master_maps(id) ON DELETE CASCADE,
    day           date NOT NULL,
    messages      bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (master_map_id, day)
);

-- No policies on purpose: read through admin_realtime_usage() only.
ALTER TABLE public.realtime_usage_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.realtime_usage_daily FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.sample_realtime_usage()
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $fn$
    WITH devices AS (
        SELECT f.value::uuid AS map_id, s.claims->>'sub' AS person
        FROM realtime.subscription s
        CROSS JOIN LATERAL unnest(s.filters) f
        WHERE s.entity = 'public.vehicle_state'::regclass
          AND f.column_name = 'master_map_id'
    ),
    connected AS (
        SELECT d.map_id, count(*) AS devices FROM devices d GROUP BY d.map_id
    ),
    -- Positions are saved every 10 seconds while a device is sending them.
    senders AS (
        SELECT v.master_map_id AS map_id, count(*) AS vehicles
        FROM public.vehicle_state v
        WHERE v.last_update BETWEEN now() - interval '30 seconds' AND now() + interval '1 minute'
          AND EXISTS (SELECT 1 FROM devices d
                      WHERE d.map_id = v.master_map_id AND d.person = v.vehicle_id::text)
        GROUP BY v.master_map_id
    ),
    positions AS (
        -- 300 broadcasts (one a second) and 30 saved rows per vehicle.
        SELECT s.map_id, s.vehicles * c.devices * (300 + 30) AS messages
        FROM senders s
        JOIN connected c ON c.map_id = s.map_id
    ),
    trail_listeners AS (
        SELECT op.id::uuid AS operation_id, count(*) AS devices
        FROM realtime.subscription s
        CROSS JOIN LATERAL unnest(s.filters) f
        CROSS JOIN LATERAL unnest(string_to_array(btrim(f.value, '{}'), ',')) AS op(id)
        WHERE s.entity = 'public.trail_stream'::regclass
          AND f.column_name = 'operation_id'
          AND op.id <> ''
        GROUP BY op.id::uuid
    ),
    trail_points AS (
        SELECT o.master_map_id AS map_id, sum(l.devices * p.points) AS messages
        FROM trail_listeners l
        JOIN public.operations o ON o.id = l.operation_id
        JOIN public.trails t ON t.operation_id = o.id AND t.end_time IS NULL
        CROSS JOIN LATERAL (
            SELECT count(*) AS points
            FROM public.trail_stream x
            WHERE x.trail_id = t.id AND x."timestamp" BETWEEN now() - interval '5 minutes' AND now()
        ) p
        GROUP BY o.master_map_id
    ),
    total AS (
        SELECT u.map_id, sum(u.messages)::bigint AS messages
        FROM (SELECT * FROM positions UNION ALL SELECT * FROM trail_points) u
        GROUP BY u.map_id
    )
    INSERT INTO public.realtime_usage_daily AS r (master_map_id, day, messages)
    SELECT t.map_id, (now() AT TIME ZONE 'UTC')::date, t.messages
    FROM total t
    JOIN public.master_maps m ON m.id = t.map_id
    WHERE t.messages > 0
    ON CONFLICT (master_map_id, day) DO UPDATE SET messages = r.messages + EXCLUDED.messages;
$fn$;

REVOKE ALL ON FUNCTION public.sample_realtime_usage() FROM PUBLIC, anon, authenticated;

-- One row per client with any use in the past year, across the maps they own.
CREATE OR REPLACE FUNCTION public.admin_realtime_usage()
 RETURNS TABLE(user_id uuid, messages_year bigint, messages_30_days bigint, measured_since date)
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
    is_dev boolean;
BEGIN
    SELECT us.dev_tools_enabled INTO is_dev
    FROM user_settings us
    WHERE us.user_id = auth.uid();

    IF is_dev IS NOT TRUE THEN
        RAISE EXCEPTION 'Forbidden - developer mode not enabled';
    END IF;

    RETURN QUERY
    SELECT m.master_user_id,
           sum(r.messages)::bigint,
           COALESCE(sum(r.messages) FILTER (WHERE r.day > CURRENT_DATE - 30), 0)::bigint,
           (SELECT min(x.day) FROM realtime_usage_daily x)
    FROM realtime_usage_daily r
    JOIN master_maps m ON m.id = r.master_map_id
    WHERE r.day > CURRENT_DATE - 365
    GROUP BY m.master_user_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_realtime_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_realtime_usage() TO authenticated;

SELECT cron.schedule('sample-realtime-usage', '*/5 * * * *', 'select public.sample_realtime_usage();');
