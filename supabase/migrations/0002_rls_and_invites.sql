-- 0002_rls_and_invites.sql
-- Row-Level Security policies, membership helpers, and invite RPCs

-- Security-definer membership helpers (prevents recursive RLS on trip_members)
create or replace function public.is_trip_member(p_trip_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.trip_members tm
    where tm.trip_id = p_trip_id
      and tm.user_id = p_user_id
  );
$$;

create or replace function public.is_active_trip_member(p_trip_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.trip_members tm
    where tm.trip_id = p_trip_id
      and tm.user_id = p_user_id
      and tm.status = 'active'
  );
$$;

create or replace function public.is_trip_admin(p_trip_id uuid, p_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.trip_members tm
    where tm.trip_id = p_trip_id
      and tm.user_id = p_user_id
      and tm.role = 'admin'
      and tm.status = 'active'
  );
$$;

-- Enable RLS on every table
alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.trip_invites enable row level security;
alter table public.itinerary_stops enable row level security;
alter table public.travel_logistics enable row level security;
alter table public.checklist_items enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;
alter table public.settlements enable row level security;
alter table public.activity_logs enable row level security;

-- PROFILES policies
drop policy if exists "profiles_select_self_or_co_member" on public.profiles;
create policy "profiles_select_self_or_co_member"
  on public.profiles for select
  to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1
      from public.trip_members tm_self
      join public.trip_members tm_other on tm_self.trip_id = tm_other.trip_id
      where tm_self.user_id = auth.uid()
        and tm_other.user_id = public.profiles.id
    )
  );

drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self"
  on public.profiles for insert
  to authenticated
  with check (id = auth.uid());

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- TRIPS policies
drop policy if exists "trips_select_member" on public.trips;
create policy "trips_select_member"
  on public.trips for select
  to authenticated
  using (public.is_trip_member(id, auth.uid()));

drop policy if exists "trips_insert_creator" on public.trips;
create policy "trips_insert_creator"
  on public.trips for insert
  to authenticated
  with check (created_by = auth.uid());

drop policy if exists "trips_update_admin" on public.trips;
create policy "trips_update_admin"
  on public.trips for update
  to authenticated
  using (public.is_trip_admin(id, auth.uid()))
  with check (public.is_trip_admin(id, auth.uid()));

drop policy if exists "trips_delete_admin" on public.trips;
create policy "trips_delete_admin"
  on public.trips for delete
  to authenticated
  using (public.is_trip_admin(id, auth.uid()));

-- TRIP MEMBERS policies
drop policy if exists "trip_members_select_member" on public.trip_members;
create policy "trip_members_select_member"
  on public.trip_members for select
  to authenticated
  using (public.is_trip_member(trip_id, auth.uid()));

drop policy if exists "trip_members_insert_admin_or_creator" on public.trip_members;
create policy "trip_members_insert_admin_or_creator"
  on public.trip_members for insert
  to authenticated
  with check (
    public.is_trip_admin(trip_id, auth.uid())
    or (
      user_id = auth.uid()
      and exists (
        select 1 from public.trips t
        where t.id = trip_id and t.created_by = auth.uid()
      )
    )
  );

drop policy if exists "trip_members_update_admin" on public.trip_members;
create policy "trip_members_update_admin"
  on public.trip_members for update
  to authenticated
  using (public.is_trip_admin(trip_id, auth.uid()))
  with check (public.is_trip_admin(trip_id, auth.uid()));

drop policy if exists "trip_members_delete_admin" on public.trip_members;
create policy "trip_members_delete_admin"
  on public.trip_members for delete
  to authenticated
  using (public.is_trip_admin(trip_id, auth.uid()));

-- TRIP INVITES policies (admin-only management; joining goes through accept_trip_invite RPC)
drop policy if exists "trip_invites_select_admin" on public.trip_invites;
create policy "trip_invites_select_admin"
  on public.trip_invites for select
  to authenticated
  using (public.is_trip_admin(trip_id, auth.uid()));

drop policy if exists "trip_invites_insert_admin" on public.trip_invites;
create policy "trip_invites_insert_admin"
  on public.trip_invites for insert
  to authenticated
  with check (
    public.is_trip_admin(trip_id, auth.uid())
    and created_by = auth.uid()
  );

drop policy if exists "trip_invites_update_admin" on public.trip_invites;
create policy "trip_invites_update_admin"
  on public.trip_invites for update
  to authenticated
  using (public.is_trip_admin(trip_id, auth.uid()))
  with check (public.is_trip_admin(trip_id, auth.uid()));

drop policy if exists "trip_invites_delete_admin" on public.trip_invites;
create policy "trip_invites_delete_admin"
  on public.trip_invites for delete
  to authenticated
  using (public.is_trip_admin(trip_id, auth.uid()));

-- ITINERARY STOPS policies
drop policy if exists "stops_select_member" on public.itinerary_stops;
create policy "stops_select_member"
  on public.itinerary_stops for select
  to authenticated
  using (public.is_trip_member(trip_id, auth.uid()));

drop policy if exists "stops_write_active_member" on public.itinerary_stops;
create policy "stops_write_active_member"
  on public.itinerary_stops for all
  to authenticated
  using (public.is_active_trip_member(trip_id, auth.uid()))
  with check (public.is_active_trip_member(trip_id, auth.uid()));

-- TRAVEL LOGISTICS policies
drop policy if exists "logistics_select_member" on public.travel_logistics;
create policy "logistics_select_member"
  on public.travel_logistics for select
  to authenticated
  using (public.is_trip_member(trip_id, auth.uid()));

drop policy if exists "logistics_write_active_member" on public.travel_logistics;
create policy "logistics_write_active_member"
  on public.travel_logistics for all
  to authenticated
  using (public.is_active_trip_member(trip_id, auth.uid()))
  with check (public.is_active_trip_member(trip_id, auth.uid()));

-- CHECKLIST ITEMS policies
drop policy if exists "checklist_select_member" on public.checklist_items;
create policy "checklist_select_member"
  on public.checklist_items for select
  to authenticated
  using (public.is_trip_member(trip_id, auth.uid()));

drop policy if exists "checklist_write_active_member" on public.checklist_items;
create policy "checklist_write_active_member"
  on public.checklist_items for all
  to authenticated
  using (public.is_active_trip_member(trip_id, auth.uid()))
  with check (public.is_active_trip_member(trip_id, auth.uid()));

-- EXPENSES policies (member-level expense permissions)
drop policy if exists "expenses_select_member" on public.expenses;
create policy "expenses_select_member"
  on public.expenses for select
  to authenticated
  using (public.is_trip_member(trip_id, auth.uid()));

drop policy if exists "expenses_insert_active_member" on public.expenses;
create policy "expenses_insert_active_member"
  on public.expenses for insert
  to authenticated
  with check (
    public.is_active_trip_member(trip_id, auth.uid())
    and created_by = auth.uid()
  );

drop policy if exists "expenses_update_owner_payer_or_admin" on public.expenses;
create policy "expenses_update_owner_payer_or_admin"
  on public.expenses for update
  to authenticated
  using (
    public.is_trip_admin(trip_id, auth.uid())
    or (
      public.is_active_trip_member(trip_id, auth.uid())
      and (created_by = auth.uid() or paid_by = auth.uid())
    )
  )
  with check (
    public.is_trip_admin(trip_id, auth.uid())
    or (
      public.is_active_trip_member(trip_id, auth.uid())
      and (created_by = auth.uid() or paid_by = auth.uid())
    )
  );

drop policy if exists "expenses_delete_owner_payer_or_admin" on public.expenses;
create policy "expenses_delete_owner_payer_or_admin"
  on public.expenses for delete
  to authenticated
  using (
    public.is_trip_admin(trip_id, auth.uid())
    or (
      public.is_active_trip_member(trip_id, auth.uid())
      and (created_by = auth.uid() or paid_by = auth.uid())
    )
  );

-- EXPENSE SPLITS policies
drop policy if exists "expense_splits_select_member" on public.expense_splits;
create policy "expense_splits_select_member"
  on public.expense_splits for select
  to authenticated
  using (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and public.is_trip_member(e.trip_id, auth.uid())
    )
  );

drop policy if exists "expense_splits_write_authorized" on public.expense_splits;
create policy "expense_splits_write_authorized"
  on public.expense_splits for all
  to authenticated
  using (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and (
          public.is_trip_admin(e.trip_id, auth.uid())
          or (
            public.is_active_trip_member(e.trip_id, auth.uid())
            and (e.created_by = auth.uid() or e.paid_by = auth.uid())
          )
        )
    )
  )
  with check (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and (
          public.is_trip_admin(e.trip_id, auth.uid())
          or (
            public.is_active_trip_member(e.trip_id, auth.uid())
            and (e.created_by = auth.uid() or e.paid_by = auth.uid())
          )
        )
    )
  );

-- SETTLEMENTS policies
drop policy if exists "settlements_select_member" on public.settlements;
create policy "settlements_select_member"
  on public.settlements for select
  to authenticated
  using (public.is_trip_member(trip_id, auth.uid()));

drop policy if exists "settlements_insert_active_member" on public.settlements;
create policy "settlements_insert_active_member"
  on public.settlements for insert
  to authenticated
  with check (
    public.is_active_trip_member(trip_id, auth.uid())
    and created_by = auth.uid()
  );

drop policy if exists "settlements_update_recipient_or_admin" on public.settlements;
create policy "settlements_update_recipient_or_admin"
  on public.settlements for update
  to authenticated
  using (
    public.is_trip_admin(trip_id, auth.uid())
    or (
      public.is_trip_member(trip_id, auth.uid())
      and to_member_id = auth.uid()
    )
  )
  with check (
    public.is_trip_admin(trip_id, auth.uid())
    or (
      public.is_trip_member(trip_id, auth.uid())
      and to_member_id = auth.uid()
    )
  );

drop policy if exists "settlements_delete_creator_payer_or_admin" on public.settlements;
create policy "settlements_delete_creator_payer_or_admin"
  on public.settlements for delete
  to authenticated
  using (
    public.is_trip_admin(trip_id, auth.uid())
    or (
      public.is_active_trip_member(trip_id, auth.uid())
      and (created_by = auth.uid() or from_member_id = auth.uid())
    )
  );

-- ACTIVITY LOGS policies
drop policy if exists "activity_logs_select_member" on public.activity_logs;
create policy "activity_logs_select_member"
  on public.activity_logs for select
  to authenticated
  using (public.is_trip_member(trip_id, auth.uid()));

drop policy if exists "activity_logs_insert_active_member" on public.activity_logs;
create policy "activity_logs_insert_active_member"
  on public.activity_logs for insert
  to authenticated
  with check (
    public.is_active_trip_member(trip_id, auth.uid())
    and actor_id = auth.uid()
  );

-- RPC: Atomically create a trip and assign caller as admin member
create or replace function public.create_trip_with_admin(
  p_title text,
  p_subtitle text,
  p_region text,
  p_map_theme text,
  p_start_date date,
  p_end_date date,
  p_status text,
  p_base_currency text,
  p_budget_minor bigint,
  p_accent_color text,
  p_days jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_trip_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  insert into public.trips (
    title, subtitle, region, map_theme, start_date, end_date,
    status, base_currency, budget_minor, accent_color, days, created_by
  ) values (
    p_title, p_subtitle, p_region, p_map_theme, p_start_date, p_end_date,
    p_status, p_base_currency, p_budget_minor, p_accent_color, p_days, v_uid
  )
  returning id into v_trip_id;

  insert into public.trip_members (trip_id, user_id, role, status, joined_at)
  values (v_trip_id, v_uid, 'admin', 'active', now());

  insert into public.activity_logs (trip_id, actor_id, type, message)
  values (v_trip_id, v_uid, 'itinerary', 'created new trip "' || p_title || '"');

  return v_trip_id;
end;
$$;

-- RPC: Validate invite code, check expiry/revocation/max_uses, and join trip
create or replace function public.accept_trip_invite(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.trip_invites%rowtype;
  v_existing public.trip_members%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select *
  into v_invite
  from public.trip_invites
  where upper(code) = upper(trim(p_code))
  for update;

  if not found then
    raise exception 'Invalid invite code';
  end if;

  if v_invite.revoked_at is not null then
    raise exception 'This invite link has been revoked';
  end if;

  if v_invite.expires_at <= now() then
    raise exception 'This invite link has expired';
  end if;

  if v_invite.max_uses is not null and v_invite.use_count >= v_invite.max_uses then
    raise exception 'This invite link has reached its usage limit';
  end if;

  select *
  into v_existing
  from public.trip_members
  where trip_id = v_invite.trip_id and user_id = v_uid;

  if found and v_existing.status = 'active' then
    return v_invite.trip_id;
  end if;

  insert into public.trip_members (trip_id, user_id, role, status, joined_at, left_at)
  values (v_invite.trip_id, v_uid, v_invite.role, 'active', now(), null)
  on conflict (trip_id, user_id) do update
    set status = 'active',
        joined_at = now(),
        left_at = null,
        role = case
          when public.trip_members.role = 'admin' then 'admin'
          else excluded.role
        end;

  update public.trip_invites
  set use_count = use_count + 1
  where id = v_invite.id;

  insert into public.activity_logs (trip_id, actor_id, type, message)
  values (v_invite.trip_id, v_uid, 'member', 'joined the trip via invite');

  return v_invite.trip_id;
end;
$$;
