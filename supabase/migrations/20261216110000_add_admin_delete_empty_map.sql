-- Deletes one farm map from the admin Cleanup tab, only if it is empty and nobody
-- is on it. Admin only. The checks live here so a stale page can't delete data.
CREATE OR REPLACE FUNCTION public.admin_delete_empty_map(p_map_id uuid, p_map_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
    is_dev boolean;
    current_name text;
BEGIN
    SELECT us.dev_tools_enabled INTO is_dev
    FROM user_settings us
    WHERE us.user_id = auth.uid();

    IF is_dev IS NOT TRUE THEN
        RAISE EXCEPTION 'Forbidden - developer mode not enabled';
    END IF;

    -- The lock stops anyone adding to the map or joining it until this is done.
    SELECT COALESCE(m.map_name, '') INTO current_name
    FROM master_maps m
    WHERE m.id = p_map_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'This map no longer exists. Refresh the page.';
    END IF;
    IF current_name IS DISTINCT FROM COALESCE(p_map_name, '') THEN
        RAISE EXCEPTION 'This map has been renamed. Refresh the page and check it again.';
    END IF;
    IF EXISTS (SELECT 1 FROM profiles p WHERE p.master_map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM map_operators x WHERE x.map_id = p_map_id) THEN
        RAISE EXCEPTION 'Someone is on this map, so it was not deleted.';
    END IF;
    IF EXISTS (SELECT 1 FROM fields x WHERE x.map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM trails x JOIN operations o ON o.id = x.operation_id WHERE o.master_map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM map_markers x WHERE x.master_map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM marker_archive x WHERE x.master_map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM marker_drawings x WHERE x.master_map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM spray_records x WHERE x.master_map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM grain_log x WHERE x.master_map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM chaser_loads x WHERE x.master_map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM em_overlays x WHERE x.map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM kmz_overlays x WHERE x.map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM map_jobs x WHERE x.master_map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM map_messages x WHERE x.master_map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM agworld_fields x WHERE x.map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM agworld_records x WHERE x.master_map_id = p_map_id)
       OR EXISTS (SELECT 1 FROM agworld_job_claims x WHERE x.master_map_id = p_map_id) THEN
        RAISE EXCEPTION 'This map has data on it, so it was not deleted.';
    END IF;

    DELETE FROM master_maps m WHERE m.id = p_map_id;
END;
$fn$;

-- New functions default to EXECUTE for PUBLIC, and Supabase grants anon too.
REVOKE ALL ON FUNCTION public.admin_delete_empty_map(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_empty_map(uuid, text) TO authenticated;
