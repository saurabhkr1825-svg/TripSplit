-- 0003_realtime_publication.sql
-- Enable Supabase Realtime CDC for collaborative trip tables

alter table public.trips replica identity full;
alter table public.trip_members replica identity full;
alter table public.trip_invites replica identity full;
alter table public.itinerary_stops replica identity full;
alter table public.travel_logistics replica identity full;
alter table public.checklist_items replica identity full;
alter table public.expenses replica identity full;
alter table public.expense_splits replica identity full;
alter table public.settlements replica identity full;
alter table public.activity_logs replica identity full;

do $$
declare
  v_table text;
  v_tables text[] := array[
    'trips',
    'trip_members',
    'trip_invites',
    'itinerary_stops',
    'travel_logistics',
    'checklist_items',
    'expenses',
    'expense_splits',
    'settlements',
    'activity_logs'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array v_tables loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end;
$$;
