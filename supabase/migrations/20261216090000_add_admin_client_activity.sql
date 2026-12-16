-- ============================================================================
-- Admin dashboard: a year of daily usage for the given clients, for the
-- Activity tab. Read only. Only callers with user_settings.dev_tools_enabled
-- get through, the same gate admin_dashboard_query() uses. Safe to re-run.
--
-- A client's usage is anyone active on a map they own, plus the client
-- themselves on any map. SKAN staff (dev tools on) helping out on a client's
-- map don't count. GPS use is only logged daily from 2026-06-08 (see
-- 20260608000000_add_profile_activity.sql); before that only trails and
-- markers show.
--
-- days: { "2026-06-08": [1, 4], ... }, where the numbers stand for people and
-- only mean something within one client.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_client_activity(p_user_ids uuid[])
 RETURNS TABLE(user_id uuid, joined_at timestamptz, last_sign_in timestamptz, last_used date, days jsonb)
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
    caller_id uuid;
    is_dev boolean;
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

    RETURN QUERY
    WITH events AS (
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
    usage AS (
        SELECT mm.master_user_id AS client, e.person, e.day
        FROM events e
        JOIN master_maps mm ON mm.id = e.map_id
        WHERE mm.master_user_id = ANY (p_user_ids)
          AND (e.person = mm.master_user_id OR NOT EXISTS (
              SELECT 1 FROM user_settings s
              WHERE s.user_id = e.person AND s.dev_tools_enabled))
        UNION
        SELECT e.person, e.person, e.day
        FROM events e
        WHERE e.person = ANY (p_user_ids)
    ),
    numbered AS (
        SELECT u.client, u.day, dense_rank() OVER (PARTITION BY u.client ORDER BY u.person) AS person_no
        FROM usage u
    ),
    daily AS (
        SELECT n.client, n.day, jsonb_agg(n.person_no) AS people
        FROM numbered n
        GROUP BY n.client, n.day
    ),
    per_client AS (
        SELECT d.client, max(d.day) AS last_used,
               jsonb_object_agg(d.day::text, d.people) FILTER (WHERE d.day > CURRENT_DATE - 372) AS days
        FROM daily d
        WHERE d.day <= CURRENT_DATE
        GROUP BY d.client
    )
    SELECT p.id, p.created_at, p.last_sign_in, c.last_used, COALESCE(c.days, '{}'::jsonb)
    FROM profiles p
    LEFT JOIN per_client c ON c.client = p.id
    WHERE p.id = ANY (p_user_ids);
END;
$fn$;

-- New functions default to EXECUTE for PUBLIC, and Supabase grants anon too.
REVOKE ALL ON FUNCTION public.admin_client_activity(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_client_activity(uuid[]) TO authenticated;
