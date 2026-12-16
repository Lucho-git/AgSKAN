-- ============================================================================
-- Detail behind "Live map data" on the Billing tab of the admin dashboard: how
-- much of each day was trail points, the most devices connected at once, and a
-- lookup for one client. Safe to re-run.
-- ============================================================================

ALTER TABLE public.realtime_usage_daily
    -- Part of messages. The rest is vehicle positions.
    ADD COLUMN IF NOT EXISTS trail_messages bigint NOT NULL DEFAULT 0,
    -- Most connected at once. Null where it wasn't measured.
    ADD COLUMN IF NOT EXISTS devices integer;

-- Same as before, but fills in the two new columns.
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
        SELECT v.master_map_id AS map_id,
               -- Broadcasts plus saved rows in 5 minutes.
               sum(CASE WHEN v.speed >= 1
                        THEN least(300, 350 / coalesce(u.gps_interval_seconds, 2)) + 30
                        ELSE 75 + 20 END) AS sends
        FROM public.vehicle_state v
        LEFT JOIN public.user_settings u ON u.user_id = v.vehicle_id
        WHERE v.last_update BETWEEN now() - interval '30 seconds' AND now() + interval '1 minute'
          AND EXISTS (SELECT 1 FROM devices d
                      WHERE d.map_id = v.master_map_id AND d.person = v.vehicle_id::text)
        GROUP BY v.master_map_id
    ),
    positions AS (
        SELECT s.map_id, s.sends * c.devices AS messages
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
        SELECT u.map_id, sum(u.messages)::bigint AS messages, sum(u.trail)::bigint AS trail
        FROM (
            SELECT p.map_id, p.messages, 0 AS trail FROM positions p
            UNION ALL
            SELECT tp.map_id, tp.messages, tp.messages FROM trail_points tp
        ) u
        GROUP BY u.map_id
    )
    INSERT INTO public.realtime_usage_daily AS r (master_map_id, day, messages, trail_messages, devices)
    SELECT t.map_id, (now() AT TIME ZONE 'UTC')::date, t.messages, t.trail, c.devices
    FROM total t
    JOIN public.master_maps m ON m.id = t.map_id
    LEFT JOIN connected c ON c.map_id = t.map_id
    WHERE t.messages > 0
    ON CONFLICT (master_map_id, day) DO UPDATE SET
        messages = r.messages + EXCLUDED.messages,
        trail_messages = r.trail_messages + EXCLUDED.trail_messages,
        devices = greatest(r.devices, EXCLUDED.devices);
$fn$;

REVOKE ALL ON FUNCTION public.sample_realtime_usage() FROM PUBLIC, anon, authenticated;

-- One client's past year, a row per map per day. People is everyone who used the
-- map that day, which can be more than the seats paid for. JSON so the row limit
-- on API calls can't cut it short.
CREATE OR REPLACE FUNCTION public.admin_realtime_usage_detail(p_user_id uuid)
 RETURNS json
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

    RETURN (
        SELECT COALESCE(json_agg(json_build_object(
                   'map_id', m.id,
                   'map_name', m.map_name,
                   'day', r.day,
                   'messages', r.messages,
                   'trail_messages', r.trail_messages,
                   'people', COALESCE(p.people, r.devices)) ORDER BY r.day), '[]'::json)
        FROM realtime_usage_daily r
        JOIN master_maps m ON m.id = r.master_map_id
        LEFT JOIN LATERAL (
            SELECT NULLIF(count(DISTINCT pa.profile_id), 0) AS people
            FROM profile_activity pa
            WHERE pa.master_map_id = r.master_map_id AND pa.activity_date = r.day
        ) p ON true
        WHERE m.master_user_id = p_user_id AND r.day > CURRENT_DATE - 365
    );
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_realtime_usage_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_realtime_usage_detail(uuid) TO authenticated;
