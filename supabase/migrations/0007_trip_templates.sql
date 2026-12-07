-- 0007_trip_templates.sql
-- Adds reusable custom trip templates, ordered template stops, strict RLS policies,
-- Realtime CDC publication, and atomic trip-from-template creation RPC.

-- 1. TRIP TEMPLATES
create table if not exists public.trip_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  source_trip_id uuid references public.trips(id) on delete set null,
  name text not null check (char_length(trim(name)) > 0),
  description text not null default '',
  destination text not null default '',
  category text not null default 'Custom',
  map_theme text not null default 'coastal' check (map_theme in ('coastal','metro','alpine')),
  base_currency text not null default 'USD' check (
    base_currency in ('USD','EUR','JPY','CAD','GBP','INR','AUD','CHF','SGD','THB')
  ),
  estimated_budget_minor bigint check (estimated_budget_minor is null or estimated_budget_minor >= 0),
  duration_days integer not null default 1 check (duration_days >= 1 and duration_days <= 60),
  visibility text not null default 'private' check (visibility in ('private','public')),
  days_meta jsonb not null default '[]'::jsonb,
  reusable_logistics jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_trip_templates_owner
  on public.trip_templates(owner_id, updated_at desc);
create index if not exists idx_trip_templates_public_visibility
  on public.trip_templates(visibility, updated_at desc)
  where visibility = 'public';

drop trigger if exists trg_trip_templates_updated_at on public.trip_templates;
create trigger trg_trip_templates_updated_at
  before update on public.trip_templates
  for each row execute function public.set_updated_at();

-- 2. TRIP TEMPLATE STOPS
create table if not exists public.trip_template_stops (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.trip_templates(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  address text not null default '',
  latitude double precision check (latitude is null or (latitude >= -90 and latitude <= 90)),
  longitude double precision check (longitude is null or (longitude >= -180 and longitude <= 180)),
  day_number integer not null check (day_number >= 1),
  sort_order integer not null check (sort_order >= 0),
  arrival_time text not null default '10:00',
  departure_time text not null default '12:00',
  stay_duration text not null default '',
  notes text,
  category text not null default 'sightseeing' check (
    category in ('stay','food','sightseeing','transit','activity')
  ),
  transit_to_next jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trip_template_stops_coords_pair check (
    (latitude is null and longitude is null)
    or (latitude is not null and longitude is not null)
  ),
  constraint trip_template_stops_unique_order unique (template_id, day_number, sort_order) deferrable initially deferred
);

create index if not exists idx_trip_template_stops_template_day_order
  on public.trip_template_stops(template_id, day_number, sort_order);

drop trigger if exists trg_trip_template_stops_updated_at on public.trip_template_stops;
create trigger trg_trip_template_stops_updated_at
  before update on public.trip_template_stops
  for each row execute function public.set_updated_at();

-- 3. ROW LEVEL SECURITY
alter table public.trip_templates enable row level security;
alter table public.trip_template_stops enable row level security;

drop policy if exists "trip_templates_select_owner_or_public" on public.trip_templates;
create policy "trip_templates_select_owner_or_public"
  on public.trip_templates for select
  to authenticated
  using (
    owner_id = (select auth.uid())
    or visibility = 'public'
  );

drop policy if exists "trip_templates_insert_owner" on public.trip_templates;
create policy "trip_templates_insert_owner"
  on public.trip_templates for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

drop policy if exists "trip_templates_update_owner" on public.trip_templates;
create policy "trip_templates_update_owner"
  on public.trip_templates for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "trip_templates_delete_owner" on public.trip_templates;
create policy "trip_templates_delete_owner"
  on public.trip_templates for delete
  to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists "trip_template_stops_select_accessible" on public.trip_template_stops;
create policy "trip_template_stops_select_accessible"
  on public.trip_template_stops for select
  to authenticated
  using (
    exists (
      select 1
      from public.trip_templates t
      where t.id = template_id
        and (t.owner_id = (select auth.uid()) or t.visibility = 'public')
    )
  );

drop policy if exists "trip_template_stops_insert_owner" on public.trip_template_stops;
create policy "trip_template_stops_insert_owner"
  on public.trip_template_stops for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.trip_templates t
      where t.id = template_id
        and t.owner_id = (select auth.uid())
    )
  );

drop policy if exists "trip_template_stops_update_owner" on public.trip_template_stops;
create policy "trip_template_stops_update_owner"
  on public.trip_template_stops for update
  to authenticated
  using (
    exists (
      select 1
      from public.trip_templates t
      where t.id = template_id
        and t.owner_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.trip_templates t
      where t.id = template_id
        and t.owner_id = (select auth.uid())
    )
  );

drop policy if exists "trip_template_stops_delete_owner" on public.trip_template_stops;
create policy "trip_template_stops_delete_owner"
  on public.trip_template_stops for delete
  to authenticated
  using (
    exists (
      select 1
      from public.trip_templates t
      where t.id = template_id
        and t.owner_id = (select auth.uid())
    )
  );

-- 4. REALTIME PUBLICATION
alter table public.trip_templates replica identity full;
alter table public.trip_template_stops replica identity full;

do $$
declare
  v_table text;
  v_tables text[] := array['trip_templates', 'trip_template_stops'];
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

-- 5. ATOMIC TRIP CREATION FROM TEMPLATE RPC
-- Creates a new trip, admin membership, recalculated day schedule, copied stops with fresh IDs,
-- reusable route-level logistics (without confirmation numbers), and initial activity in one transaction.
create or replace function public.create_trip_from_template(
  p_template_id uuid,
  p_title text,
  p_region text,
  p_start_date date,
  p_end_date date,
  p_base_currency text,
  p_budget_minor bigint default null,
  p_map_theme text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_template public.trip_templates%rowtype;
  v_trip_id uuid;
  v_num_days integer;
  v_days jsonb := '[]'::jsonb;
  v_day_idx integer;
  v_day_date date;
  v_day_meta jsonb;
  v_clean_title text;
  v_clean_region text;
  v_theme text;
  v_budget bigint;
  v_log_item jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  v_clean_title := trim(coalesce(p_title, ''));
  if char_length(v_clean_title) = 0 then
    raise exception 'Trip title is required';
  end if;

  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'End date cannot be earlier than start date';
  end if;

  select *
  into v_template
  from public.trip_templates t
  where t.id = p_template_id
    and (t.owner_id = v_uid or t.visibility = 'public');

  if not found then
    raise exception 'Template not found or access denied';
  end if;

  v_num_days := (p_end_date - p_start_date) + 1;
  if v_num_days < 1 or v_num_days > 60 then
    raise exception 'Trip duration must be between 1 and 60 days';
  end if;

  v_clean_region := coalesce(nullif(trim(p_region), ''), nullif(trim(v_template.destination), ''), 'Custom Destination');
  v_theme := coalesce(nullif(trim(p_map_theme), ''), v_template.map_theme, 'coastal');
  v_budget := coalesce(p_budget_minor, v_template.estimated_budget_minor, 0);
  if v_budget < 0 then
    raise exception 'Estimated budget cannot be negative';
  end if;

  for v_day_idx in 0 .. (v_num_days - 1) loop
    v_day_date := p_start_date + v_day_idx;
    v_day_meta := case
      when jsonb_typeof(v_template.days_meta) = 'array'
        and v_day_idx < jsonb_array_length(v_template.days_meta)
      then v_template.days_meta -> v_day_idx
      else '{}'::jsonb
    end;

    v_days := v_days || jsonb_build_array(
      jsonb_build_object(
        'date', to_char(v_day_date, 'YYYY-MM-DD'),
        'label', coalesce(nullif(trim(v_day_meta ->> 'label'), ''), 'Day ' || (v_day_idx + 1)),
        'summary', coalesce(nullif(trim(v_day_meta ->> 'summary'), ''), 'Day ' || (v_day_idx + 1) || ' itinerary')
      )
    );
  end loop;

  insert into public.trips (
    title,
    subtitle,
    region,
    map_theme,
    start_date,
    end_date,
    status,
    base_currency,
    budget_minor,
    accent_color,
    days,
    created_by
  ) values (
    v_clean_title,
    coalesce(nullif(trim(v_template.description), ''), 'Created from template "' || v_template.name || '"'),
    v_clean_region,
    v_theme,
    p_start_date,
    p_end_date,
    'planning',
    p_base_currency,
    v_budget,
    '#3B5BDB',
    v_days,
    v_uid
  )
  returning id into v_trip_id;

  insert into public.trip_members (trip_id, user_id, role, status, joined_at)
  values (v_trip_id, v_uid, 'admin', 'active', now());

  insert into public.itinerary_stops (
    trip_id,
    day_index,
    sort_order,
    title,
    category,
    address,
    arrival_time,
    departure_time,
    notes,
    confirmation_code,
    lat,
    lng,
    transit_to_next
  )
  select
    v_trip_id,
    least(greatest(s.day_number - 1, 0), v_num_days - 1),
    row_number() over (
      partition by least(greatest(s.day_number - 1, 0), v_num_days - 1)
      order by s.day_number asc, s.sort_order asc, s.created_at asc
    ) - 1,
    s.name,
    s.category,
    s.address,
    s.arrival_time,
    s.departure_time,
    s.notes,
    null,
    s.latitude,
    s.longitude,
    s.transit_to_next
  from public.trip_template_stops s
  where s.template_id = v_template.id
  order by s.day_number asc, s.sort_order asc, s.created_at asc;

  if jsonb_typeof(v_template.reusable_logistics) = 'array' then
    for v_log_item in select * from jsonb_array_elements(v_template.reusable_logistics) loop
      if coalesce(nullif(trim(v_log_item ->> 'title'), ''), '') <> '' then
        insert into public.travel_logistics (
          trip_id,
          type,
          direction,
          title,
          provider,
          code,
          confirmation_number,
          start_date_time,
          end_date_time,
          origin,
          destination,
          terminal_or_platform,
          status
        ) values (
          v_trip_id,
          coalesce(nullif(v_log_item ->> 'type', ''), 'other'),
          coalesce(nullif(v_log_item ->> 'direction', ''), 'transfer'),
          trim(v_log_item ->> 'title'),
          coalesce(v_log_item ->> 'provider', ''),
          '',
          '',
          '',
          '',
          nullif(v_log_item ->> 'origin', ''),
          nullif(v_log_item ->> 'destination', ''),
          null,
          'Pending'
        );
      end if;
    end loop;
  end if;

  insert into public.activity_logs (trip_id, actor_id, type, message)
  values (
    v_trip_id,
    v_uid,
    'itinerary',
    'created trip "' || v_clean_title || '" from template "' || v_template.name || '"'
  );

  return v_trip_id;
end;
$$;

revoke all on function public.create_trip_from_template(
  uuid, text, text, date, date, text, bigint, text
) from public, anon;
grant execute on function public.create_trip_from_template(
  uuid, text, text, date, date, text, bigint, text
) to authenticated, service_role;
