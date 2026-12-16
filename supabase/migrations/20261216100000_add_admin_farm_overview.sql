-- Every farm map, who owns it, when it was used and which maps share paddocks,
-- for the Cleanup tab and the win-back lists on the Activity tab.
-- Read only, admin only.
CREATE OR REPLACE FUNCTION public.admin_farm_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
    caller_id uuid;
    is_dev boolean;
    result jsonb;
BEGIN
    caller_id := auth.uid();
    IF caller_id IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    SELECT us.dev_tools_enabled INTO is_dev
    FROM user_settings us
    WHERE us.user_id = caller_id;

    IF is_dev IS NOT TRUE THEN
        RAISE EXCEPTION 'Forbidden - developer mode not enabled';
    END IF;

    WITH people AS MATERIALIZED (
        SELECT p.*,
               -- Last 9 digits, so 0400... and +61400... match.
               CASE WHEN length(regexp_replace(COALESCE(p.mobile, ''), '\D', '', 'g')) >= 9
                    THEN right(regexp_replace(p.mobile, '\D', '', 'g'), 9) END AS phone_key,
               -- Names like "Tablet 1" are devices, not people.
               CASE WHEN p.full_name ~ '\S\s+\S' AND p.full_name !~ '\d'
                    THEN lower(regexp_replace(btrim(p.full_name, E' \r\n\t'), '\s+', ' ', 'g')) END AS name_key,
               EXISTS (SELECT 1 FROM user_settings s WHERE s.user_id = p.id AND s.dev_tools_enabled) AS dev,
               EXISTS (SELECT 1 FROM master_maps m WHERE m.master_user_id = p.id) AS owns_map
        FROM profiles p
    ),
    accounts AS MATERIALIZED (
        SELECT q.*,
               -- Our own and test accounts.
               (q.dev OR q.full_name ~* '\magskan\M'
                OR COALESCE(q.phone_key IN (SELECT d.phone_key FROM people d WHERE d.dev AND d.phone_key IS NOT NULL), false)) AS staff,
               count(q.phone_key) OVER (PARTITION BY q.phone_key) AS same_phone,
               count(q.name_key) OVER (PARTITION BY q.name_key) AS same_name
        FROM people q
    ),
    events AS MATERIALIZED (
        -- Dates are UTC throughout, to match profile_activity.
        SELECT pa.master_map_id AS map_id, pa.profile_id AS person, pa.activity_date AS day
        FROM profile_activity pa
        UNION
        SELECT o.master_map_id, t.vehicle_id, (t.start_time AT TIME ZONE 'UTC')::date
        FROM trails t
        JOIN operations o ON o.id = t.operation_id
        WHERE t.vehicle_id IS NOT NULL AND t.start_time IS NOT NULL
        UNION
        SELECT mk.master_map_id, mk.update_user_id, (mk.created_at AT TIME ZONE 'UTC')::date
        FROM map_markers mk
        WHERE mk.update_user_id IS NOT NULL
    ),
    map_days AS (
        -- Staff helping on a client's map don't count.
        SELECT x.map_id, jsonb_object_agg(x.day::text, x.people) AS days
        FROM (
            SELECT e.map_id, e.day, count(DISTINCT e.person) AS people
            FROM events e
            JOIN master_maps m ON m.id = e.map_id
            LEFT JOIN accounts a ON a.id = e.person
            WHERE e.day <= CURRENT_DATE
              AND (e.person = m.master_user_id OR a.staff IS NOT TRUE)
            GROUP BY e.map_id, e.day
        ) x
        GROUP BY x.map_id
    ),
    person_last AS (
        SELECT e.person, max(e.day) AS last_used
        FROM events e
        WHERE e.day <= CURRENT_DATE
        GROUP BY e.person
    ),
    centres AS MATERIALIZED (
        SELECT f.field_id, f.map_id, COALESCE(f.area, 0) AS area,
               st_x(st_centroid(f.boundary::geometry)) AS x,
               st_y(st_centroid(f.boundary::geometry)) AS y
        FROM fields f
        WHERE f.boundary IS NOT NULL
    ),
    same_paddock AS (
        -- Same paddock: centres within about 100 m and a similar size.
        SELECT a.map_id AS map_a, b.map_id AS map_b, a.field_id AS field_a, b.field_id AS field_b
        FROM centres a
        CROSS JOIN generate_series(-1, 1) dx
        CROSS JOIN generate_series(-1, 1) dy
        JOIN centres b
          ON round(b.x * 1000) = round(a.x * 1000) + dx
         AND round(b.y * 1000) = round(a.y * 1000) + dy
         AND b.map_id > a.map_id
        WHERE abs(a.x - b.x) < 0.001 AND abs(a.y - b.y) < 0.001
          AND least(a.area, b.area) >= 0.75 * greatest(a.area, b.area)
    ),
    shared AS (
        SELECT s.map_a, s.map_b,
               least(count(DISTINCT s.field_a), count(DISTINCT s.field_b)) AS paddocks
        FROM same_paddock s
        GROUP BY s.map_a, s.map_b
    )
    SELECT jsonb_build_object(
        'accounts', (
            SELECT jsonb_agg(jsonb_build_object(
                'id', a.id, 'name', a.full_name, 'company', a.company_name,
                'email', a.email, 'phone', a.mobile,
                'phoneKey', a.phone_key, 'nameKey', a.name_key,
                'joined', a.created_at, 'lastSignIn', a.last_sign_in, 'lastUsed', pl.last_used,
                'currentMapId', a.master_map_id, 'staff', a.staff,
                'paid', COALESCE(us.subscription, 'FREE') <> 'FREE'))
            FROM accounts a
            LEFT JOIN person_last pl ON pl.person = a.id
            LEFT JOIN user_subscriptions us ON us.user_id = a.id
            WHERE a.owns_map OR a.same_phone > 1 OR a.same_name > 1),
        'maps', (
            SELECT jsonb_agg(jsonb_build_object(
                'id', m.id, 'name', m.map_name, 'ownerId', m.master_user_id, 'createdAt', m.created_at,
                'paddocks', COALESCE(f.n, 0), 'hectares', COALESCE(f.ha, 0),
                'markers', COALESCE(mk.n, 0), 'trails', COALESCE(t.n, 0),
                'records', COALESCE(sr.n, 0) + COALESCE(gl.n, 0),
                'overlays', COALESCE(em.n, 0) + COALESCE(kmz.n, 0) + COALESCE(dr.n, 0),
                'members', COALESCE(mem.n, 0),
                'days', COALESCE(md.days, '{}'::jsonb)))
            FROM master_maps m
            LEFT JOIN map_days md ON md.map_id = m.id
            LEFT JOIN (SELECT map_id, count(*) n, round(sum(area)) ha FROM fields GROUP BY 1) f ON f.map_id = m.id
            LEFT JOIN (SELECT master_map_id, count(*) n FROM map_markers WHERE deleted IS NOT TRUE GROUP BY 1) mk ON mk.master_map_id = m.id
            LEFT JOIN (SELECT o.master_map_id, count(*) n FROM trails tr JOIN operations o ON o.id = tr.operation_id GROUP BY 1) t ON t.master_map_id = m.id
            LEFT JOIN (SELECT master_map_id, count(*) n FROM spray_records GROUP BY 1) sr ON sr.master_map_id = m.id
            LEFT JOIN (SELECT master_map_id, count(*) n FROM grain_log GROUP BY 1) gl ON gl.master_map_id = m.id
            LEFT JOIN (SELECT map_id, count(*) n FROM em_overlays GROUP BY 1) em ON em.map_id = m.id
            LEFT JOIN (SELECT map_id, count(*) n FROM kmz_overlays GROUP BY 1) kmz ON kmz.map_id = m.id
            LEFT JOIN (SELECT master_map_id, count(*) n FROM marker_drawings GROUP BY 1) dr ON dr.master_map_id = m.id
            LEFT JOIN (SELECT master_map_id, count(*) n FROM profiles GROUP BY 1) mem ON mem.master_map_id = m.id),
        'shared', (
            SELECT COALESCE(jsonb_agg(jsonb_build_array(s.map_a, s.map_b, s.paddocks)), '[]'::jsonb)
            FROM shared s
            WHERE s.paddocks >= 3)
    ) INTO result;

    RETURN result;
END;
$fn$;

-- New functions default to EXECUTE for PUBLIC, and Supabase grants anon too.
REVOKE ALL ON FUNCTION public.admin_farm_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_farm_overview() TO authenticated;
