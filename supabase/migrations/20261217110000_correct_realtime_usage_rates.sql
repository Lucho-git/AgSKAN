-- ============================================================================
-- Corrects sample_realtime_usage(), which assumed every vehicle sends its
-- position once a second. Measured from trail_stream on 16 Dec 2026 (one trail
-- point is saved per send): about 35 a minute when moving on the default 2
-- second GPS interval, 59 on a 1 second interval, and 15 on average when parked.
-- Only the rates change. Safe to re-run.
-- ============================================================================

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
