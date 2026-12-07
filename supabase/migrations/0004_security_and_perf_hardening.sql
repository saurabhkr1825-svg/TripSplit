-- 0004_security_and_perf_hardening.sql
-- Hardens function search_path and execute privileges, optimizes RLS policies
-- with (select auth.uid()) and split write policies, and indexes remaining FKs.

-- ============================================================================
-- PHASE 1: FUNCTION SEARCH PATH & EXECUTION PRIVILEGES
-- ============================================================================

alter function public.set_updated_at() set search_path = public;
alter function public.handle_new_user() set search_path = public;
alter function public.create_trip_with_admin(
  text, text, text, text, date, date, text, text, bigint, text, jsonb
) set search_path = public;
alter function public.accept_trip_invite(text) set search_path = public;
alter function public.is_trip_member(uuid, uuid) set search_path = public;
alter function public.is_active_trip_member(uuid, uuid) set search_path = public;
alter function public.is_trip_admin(uuid, uuid) set search_path = public;

-- Trigger functions: disallow direct PostgREST/API execution by anon & authenticated
revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to supabase_auth_admin;

revoke all on function public.set_updated_at() from public, anon;
grant execute on function public.set_updated_at() to authenticated, service_role;

-- Application RPCs & RLS helpers: authenticated callers only (no PUBLIC or anon)
revoke all on function public.create_trip_with_admin(
  text, text, text, text, date, date, text, text, bigint, text, jsonb
) from public, anon;
grant execute on function public.create_trip_with_admin(
  text, text, text, text, date, date, text, text, bigint, text, jsonb
) to authenticated, service_role;

revoke all on function public.accept_trip_invite(text) from public, anon;
grant execute on function public.accept_trip_invite(text) to authenticated, service_role;

revoke all on function public.is_trip_member(uuid, uuid) from public, anon;
grant execute on function public.is_trip_member(uuid, uuid) to authenticated, service_role;

revoke all on function public.is_active_trip_member(uuid, uuid) from public, anon;
grant execute on function public.is_active_trip_member(uuid, uuid) to authenticated, service_role;

revoke all on function public.is_trip_admin(uuid, uuid) from public, anon;
grant execute on function public.is_trip_admin(uuid, uuid) to authenticated, service_role;

-- ============================================================================
-- PHASE 2: RLS PERFORMANCE ((select auth.uid()) & NON-OVERLAPPING POLICIES)
-- ============================================================================

-- PROFILES
drop policy if exists "profiles_select_self_or_co_member" on public.profiles;
create policy "profiles_select_self_or_co_member"
  on public.profiles for select
  to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.trip_members tm_self
      join public.trip_members tm_other on tm_self.trip_id = tm_other.trip_id
      where tm_self.user_id = (select auth.uid())
        and tm_other.user_id = public.profiles.id
    )
  );

drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self"
  on public.profiles for insert
  to authenticated
  with check (id = (select auth.uid()));

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self"
  on public.profiles for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- TRIPS
drop policy if exists "trips_select_member" on public.trips;
create policy "trips_select_member"
  on public.trips for select
  to authenticated
  using (public.is_trip_member(id, (select auth.uid())));

drop policy if exists "trips_insert_creator" on public.trips;
create policy "trips_insert_creator"
  on public.trips for insert
  to authenticated
  with check (created_by = (select auth.uid()));

drop policy if exists "trips_update_admin" on public.trips;
create policy "trips_update_admin"
  on public.trips for update
  to authenticated
  using (public.is_trip_admin(id, (select auth.uid())))
  with check (public.is_trip_admin(id, (select auth.uid())));

drop policy if exists "trips_delete_admin" on public.trips;
create policy "trips_delete_admin"
  on public.trips for delete
  to authenticated
  using (public.is_trip_admin(id, (select auth.uid())));

-- TRIP MEMBERS
drop policy if exists "trip_members_select_member" on public.trip_members;
create policy "trip_members_select_member"
  on public.trip_members for select
  to authenticated
  using (public.is_trip_member(trip_id, (select auth.uid())));

drop policy if exists "trip_members_insert_admin_or_creator" on public.trip_members;
create policy "trip_members_insert_admin_or_creator"
  on public.trip_members for insert
  to authenticated
  with check (
    public.is_trip_admin(trip_id, (select auth.uid()))
    or (
      user_id = (select auth.uid())
      and exists (
        select 1 from public.trips t
        where t.id = trip_id and t.created_by = (select auth.uid())
      )
    )
  );

drop policy if exists "trip_members_update_admin" on public.trip_members;
create policy "trip_members_update_admin"
  on public.trip_members for update
  to authenticated
  using (public.is_trip_admin(trip_id, (select auth.uid())))
  with check (public.is_trip_admin(trip_id, (select auth.uid())));

drop policy if exists "trip_members_delete_admin" on public.trip_members;
create policy "trip_members_delete_admin"
  on public.trip_members for delete
  to authenticated
  using (public.is_trip_admin(trip_id, (select auth.uid())));

-- TRIP INVITES
drop policy if exists "trip_invites_select_admin" on public.trip_invites;
create policy "trip_invites_select_admin"
  on public.trip_invites for select
  to authenticated
  using (public.is_trip_admin(trip_id, (select auth.uid())));

drop policy if exists "trip_invites_insert_admin" on public.trip_invites;
create policy "trip_invites_insert_admin"
  on public.trip_invites for insert
  to authenticated
  with check (
    public.is_trip_admin(trip_id, (select auth.uid()))
    and created_by = (select auth.uid())
  );

drop policy if exists "trip_invites_update_admin" on public.trip_invites;
create policy "trip_invites_update_admin"
  on public.trip_invites for update
  to authenticated
  using (public.is_trip_admin(trip_id, (select auth.uid())))
  with check (public.is_trip_admin(trip_id, (select auth.uid())));

drop policy if exists "trip_invites_delete_admin" on public.trip_invites;
create policy "trip_invites_delete_admin"
  on public.trip_invites for delete
  to authenticated
  using (public.is_trip_admin(trip_id, (select auth.uid())));

-- ITINERARY STOPS (split FOR ALL into INSERT/UPDATE/DELETE to avoid overlapping SELECT)
drop policy if exists "stops_select_member" on public.itinerary_stops;
create policy "stops_select_member"
  on public.itinerary_stops for select
  to authenticated
  using (public.is_trip_member(trip_id, (select auth.uid())));

drop policy if exists "stops_write_active_member" on public.itinerary_stops;
drop policy if exists "stops_insert_active_member" on public.itinerary_stops;
create policy "stops_insert_active_member"
  on public.itinerary_stops for insert
  to authenticated
  with check (public.is_active_trip_member(trip_id, (select auth.uid())));

drop policy if exists "stops_update_active_member" on public.itinerary_stops;
create policy "stops_update_active_member"
  on public.itinerary_stops for update
  to authenticated
  using (public.is_active_trip_member(trip_id, (select auth.uid())))
  with check (public.is_active_trip_member(trip_id, (select auth.uid())));

drop policy if exists "stops_delete_active_member" on public.itinerary_stops;
create policy "stops_delete_active_member"
  on public.itinerary_stops for delete
  to authenticated
  using (public.is_active_trip_member(trip_id, (select auth.uid())));

-- TRAVEL LOGISTICS (split FOR ALL into INSERT/UPDATE/DELETE)
drop policy if exists "logistics_select_member" on public.travel_logistics;
create policy "logistics_select_member"
  on public.travel_logistics for select
  to authenticated
  using (public.is_trip_member(trip_id, (select auth.uid())));

drop policy if exists "logistics_write_active_member" on public.travel_logistics;
drop policy if exists "logistics_insert_active_member" on public.travel_logistics;
create policy "logistics_insert_active_member"
  on public.travel_logistics for insert
  to authenticated
  with check (public.is_active_trip_member(trip_id, (select auth.uid())));

drop policy if exists "logistics_update_active_member" on public.travel_logistics;
create policy "logistics_update_active_member"
  on public.travel_logistics for update
  to authenticated
  using (public.is_active_trip_member(trip_id, (select auth.uid())))
  with check (public.is_active_trip_member(trip_id, (select auth.uid())));

drop policy if exists "logistics_delete_active_member" on public.travel_logistics;
create policy "logistics_delete_active_member"
  on public.travel_logistics for delete
  to authenticated
  using (public.is_active_trip_member(trip_id, (select auth.uid())));

-- CHECKLIST ITEMS (split FOR ALL into INSERT/UPDATE/DELETE)
drop policy if exists "checklist_select_member" on public.checklist_items;
create policy "checklist_select_member"
  on public.checklist_items for select
  to authenticated
  using (public.is_trip_member(trip_id, (select auth.uid())));

drop policy if exists "checklist_write_active_member" on public.checklist_items;
drop policy if exists "checklist_insert_active_member" on public.checklist_items;
create policy "checklist_insert_active_member"
  on public.checklist_items for insert
  to authenticated
  with check (public.is_active_trip_member(trip_id, (select auth.uid())));

drop policy if exists "checklist_update_active_member" on public.checklist_items;
create policy "checklist_update_active_member"
  on public.checklist_items for update
  to authenticated
  using (public.is_active_trip_member(trip_id, (select auth.uid())))
  with check (public.is_active_trip_member(trip_id, (select auth.uid())));

drop policy if exists "checklist_delete_active_member" on public.checklist_items;
create policy "checklist_delete_active_member"
  on public.checklist_items for delete
  to authenticated
  using (public.is_active_trip_member(trip_id, (select auth.uid())));

-- EXPENSES
drop policy if exists "expenses_select_member" on public.expenses;
create policy "expenses_select_member"
  on public.expenses for select
  to authenticated
  using (public.is_trip_member(trip_id, (select auth.uid())));

drop policy if exists "expenses_insert_active_member" on public.expenses;
create policy "expenses_insert_active_member"
  on public.expenses for insert
  to authenticated
  with check (
    public.is_active_trip_member(trip_id, (select auth.uid()))
    and created_by = (select auth.uid())
  );

drop policy if exists "expenses_update_owner_payer_or_admin" on public.expenses;
create policy "expenses_update_owner_payer_or_admin"
  on public.expenses for update
  to authenticated
  using (
    public.is_trip_admin(trip_id, (select auth.uid()))
    or (
      public.is_active_trip_member(trip_id, (select auth.uid()))
      and (created_by = (select auth.uid()) or paid_by = (select auth.uid()))
    )
  )
  with check (
    public.is_trip_admin(trip_id, (select auth.uid()))
    or (
      public.is_active_trip_member(trip_id, (select auth.uid()))
      and (created_by = (select auth.uid()) or paid_by = (select auth.uid()))
    )
  );

drop policy if exists "expenses_delete_owner_payer_or_admin" on public.expenses;
create policy "expenses_delete_owner_payer_or_admin"
  on public.expenses for delete
  to authenticated
  using (
    public.is_trip_admin(trip_id, (select auth.uid()))
    or (
      public.is_active_trip_member(trip_id, (select auth.uid()))
      and (created_by = (select auth.uid()) or paid_by = (select auth.uid()))
    )
  );

-- EXPENSE SPLITS (split FOR ALL into INSERT/UPDATE/DELETE)
drop policy if exists "expense_splits_select_member" on public.expense_splits;
create policy "expense_splits_select_member"
  on public.expense_splits for select
  to authenticated
  using (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and public.is_trip_member(e.trip_id, (select auth.uid()))
    )
  );

drop policy if exists "expense_splits_write_authorized" on public.expense_splits;
drop policy if exists "expense_splits_insert_authorized" on public.expense_splits;
create policy "expense_splits_insert_authorized"
  on public.expense_splits for insert
  to authenticated
  with check (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and (
          public.is_trip_admin(e.trip_id, (select auth.uid()))
          or (
            public.is_active_trip_member(e.trip_id, (select auth.uid()))
            and (e.created_by = (select auth.uid()) or e.paid_by = (select auth.uid()))
          )
        )
    )
  );

drop policy if exists "expense_splits_update_authorized" on public.expense_splits;
create policy "expense_splits_update_authorized"
  on public.expense_splits for update
  to authenticated
  using (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and (
          public.is_trip_admin(e.trip_id, (select auth.uid()))
          or (
            public.is_active_trip_member(e.trip_id, (select auth.uid()))
            and (e.created_by = (select auth.uid()) or e.paid_by = (select auth.uid()))
          )
        )
    )
  )
  with check (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and (
          public.is_trip_admin(e.trip_id, (select auth.uid()))
          or (
            public.is_active_trip_member(e.trip_id, (select auth.uid()))
            and (e.created_by = (select auth.uid()) or e.paid_by = (select auth.uid()))
          )
        )
    )
  );

drop policy if exists "expense_splits_delete_authorized" on public.expense_splits;
create policy "expense_splits_delete_authorized"
  on public.expense_splits for delete
  to authenticated
  using (
    exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and (
          public.is_trip_admin(e.trip_id, (select auth.uid()))
          or (
            public.is_active_trip_member(e.trip_id, (select auth.uid()))
            and (e.created_by = (select auth.uid()) or e.paid_by = (select auth.uid()))
          )
        )
    )
  );

-- SETTLEMENTS
drop policy if exists "settlements_select_member" on public.settlements;
create policy "settlements_select_member"
  on public.settlements for select
  to authenticated
  using (public.is_trip_member(trip_id, (select auth.uid())));

drop policy if exists "settlements_insert_active_member" on public.settlements;
create policy "settlements_insert_active_member"
  on public.settlements for insert
  to authenticated
  with check (
    public.is_active_trip_member(trip_id, (select auth.uid()))
    and created_by = (select auth.uid())
  );

drop policy if exists "settlements_update_recipient_or_admin" on public.settlements;
create policy "settlements_update_recipient_or_admin"
  on public.settlements for update
  to authenticated
  using (
    public.is_trip_admin(trip_id, (select auth.uid()))
    or (
      public.is_trip_member(trip_id, (select auth.uid()))
      and to_member_id = (select auth.uid())
    )
  )
  with check (
    public.is_trip_admin(trip_id, (select auth.uid()))
    or (
      public.is_trip_member(trip_id, (select auth.uid()))
      and to_member_id = (select auth.uid())
    )
  );

drop policy if exists "settlements_delete_creator_payer_or_admin" on public.settlements;
create policy "settlements_delete_creator_payer_or_admin"
  on public.settlements for delete
  to authenticated
  using (
    public.is_trip_admin(trip_id, (select auth.uid()))
    or (
      public.is_active_trip_member(trip_id, (select auth.uid()))
      and (created_by = (select auth.uid()) or from_member_id = (select auth.uid()))
    )
  );

-- ACTIVITY LOGS
drop policy if exists "activity_logs_select_member" on public.activity_logs;
create policy "activity_logs_select_member"
  on public.activity_logs for select
  to authenticated
  using (public.is_trip_member(trip_id, (select auth.uid())));

drop policy if exists "activity_logs_insert_active_member" on public.activity_logs;
create policy "activity_logs_insert_active_member"
  on public.activity_logs for insert
  to authenticated
  with check (
    public.is_active_trip_member(trip_id, (select auth.uid()))
    and actor_id = (select auth.uid())
  );

-- ============================================================================
-- PHASE 3: FOREIGN-KEY COVERING INDEXES
-- ============================================================================

create index if not exists idx_activity_logs_actor_id on public.activity_logs(actor_id);
create index if not exists idx_checklist_items_assigned_to on public.checklist_items(assigned_to);
create index if not exists idx_expenses_created_by on public.expenses(created_by);
create index if not exists idx_settlements_confirmed_by on public.settlements(confirmed_by);
create index if not exists idx_settlements_created_by on public.settlements(created_by);
create index if not exists idx_settlements_from_member_id on public.settlements(from_member_id);
create index if not exists idx_settlements_to_member_id on public.settlements(to_member_id);
create index if not exists idx_trip_invites_created_by on public.trip_invites(created_by);
