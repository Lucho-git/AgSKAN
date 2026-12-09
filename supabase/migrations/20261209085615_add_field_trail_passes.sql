-- Every trail that crosses one field, with the timed points it laid inside
-- the field (plus a small margin), for replaying how the field was worked.
-- Read-only. Runs with the caller's own rights.
--
-- Points are thinned two ways and merged: the shape (2 m tolerance, so a
-- straight pass is two points) and one point in twelve by time (so a stop in
-- the middle of a straight pass is still a stop).
create or replace function public.field_trail_passes(
  p_field_id uuid,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_margin_m numeric default 25
) returns jsonb
language sql
stable
set search_path = public
as $$
with f as materialized (
  select fl.field_id, fl.map_id, fl.name, fl.area, fl.boundary as g,
         st_buffer(fl.boundary::geography, p_margin_m)::geometry as gb
  from fields fl
  where fl.field_id = p_field_id
),
cand as materialized (
  select t.id
  from f
  join operations o on o.master_map_id = f.map_id
  join trails t on t.operation_id = o.id
  where t.detailed_path is not null
    and t.path is not null
    and t.end_time is not null
    and (p_from is null or t.end_time >= p_from)
    and (p_to is null or t.start_time < p_to)
    and t.path::geometry && f.g
    and st_intersects(t.path::geometry, f.g)
),
picked as materialized (
  select c.id,
         case when array_length(dp.path, 1) > 1 then dp.path[1] else 1 end as part,
         dp.geom
  from cand c
  join trails t on t.id = c.id,
  lateral st_dumppoints(st_simplify(t.detailed_path::geometry, 0.00002)) dp
  union all
  select c.id,
         case when array_length(dp.path, 1) > 1 then dp.path[1] else 1 end,
         dp.geom
  from cand c
  join trails t on t.id = c.id,
  lateral st_dumppoints(t.detailed_path::geometry) with ordinality as dp(path, geom, n)
  where dp.n % 12 = 0
),
pts as materialized (
  select distinct on (r.id, r.part, st_m(r.geom))
         r.id, r.part, st_m(r.geom) as m, st_x(r.geom) as x, st_y(r.geom) as y,
         st_intersects(f.gb, r.geom) as inside
  from picked r
  cross join f
  where st_m(r.geom) is not null
  order by r.id, r.part, st_m(r.geom)
),
near as (
  select p.*,
         lag(p.inside) over w as prev_in,
         lead(p.inside) over w as next_in,
         row_number() over w as rn
  from pts p
  window w as (partition by p.id, p.part order by p.m)
),
kept as (
  -- Points inside, and the one point either side, so a pass reaches the fence.
  select n.id, n.part, n.m, n.x, n.y, n.inside,
         n.rn - row_number() over (partition by n.id, n.part order by n.m) as grp
  from near n
  where n.inside or coalesce(n.prev_in, false) or coalesce(n.next_in, false)
),
agg as (
  select k.id,
         jsonb_agg(
           jsonb_build_array(
             round(k.x::numeric, 6), round(k.y::numeric, 6), k.m::bigint,
             k.inside::int, k.part * 100000 + k.grp
           ) order by k.part, k.m
         ) as pts
  from kept k
  group by k.id
  having count(*) filter (where k.inside) > 0
)
select jsonb_build_object(
  'field', (select jsonb_build_object('id', f.field_id, 'name', f.name, 'area', f.area) from f),
  'trails', coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', t.id,
        'vehicle_id', t.vehicle_id,
        'operation_id', t.operation_id,
        'operation', o.name,
        'year', o.year,
        'start', t.start_time,
        'end', t.end_time,
        'color', t.trail_color,
        'width', t.trail_width,
        'operator', coalesce(t.operator_name, p.full_name),
        'operator_recorded', t.operator_name is not null,
        'machine', t.vehicle_marker->>'type',
        'machine_now', vs.vehicle_marker->>'type',
        'pts', a.pts
      ) order by t.start_time
    )
    from agg a
    join trails t on t.id = a.id
    join operations o on o.id = t.operation_id
    left join profiles p on p.id = t.vehicle_id
    left join vehicle_state vs on vs.vehicle_id = t.vehicle_id
  ), '[]'::jsonb)
)
$$;

comment on function public.field_trail_passes(uuid, timestamptz, timestamptz, numeric) is
  'Trails crossing a field with their timed points inside it, for the field replay. Read-only.';

revoke execute on function public.field_trail_passes(uuid, timestamptz, timestamptz, numeric) from public, anon;
grant execute on function public.field_trail_passes(uuid, timestamptz, timestamptz, numeric) to authenticated, service_role;
