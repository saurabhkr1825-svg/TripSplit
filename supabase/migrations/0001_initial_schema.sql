-- 0001_initial_schema.sql
-- Core relational schema for TripSplit on Supabase PostgreSQL

create extension if not exists "pgcrypto";

-- Shared updated_at trigger function
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. PROFILES
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  short_name text not null,
  email text not null unique,
  avatar_color text not null default '#3B5BDB',
  avatar_text text not null default 'TS',
  preferred_currency text not null default 'USD' check (
    preferred_currency in ('USD','EUR','JPY','CAD','GBP','INR','AUD','CHF','SGD','THB')
  ),
  language text not null default 'en',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Auto-create profile when a new auth user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_short text;
  v_initials text;
  v_palette text[] := array['#3B5BDB','#0D9488','#D97706','#E11D48','#7C3AED','#0284C7'];
  v_color text;
begin
  v_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    split_part(coalesce(new.email, 'traveler@tripsplit.app'), '@', 1)
  );
  v_short := split_part(v_name, ' ', 1);
  v_initials := upper(
    left(split_part(v_name, ' ', 1), 1) ||
    coalesce(nullif(left(split_part(v_name, ' ', 2), 1), ''), substring(v_name from 2 for 1), '')
  );
  if length(v_initials) = 0 then
    v_initials := 'TS';
  end if;
  v_color := v_palette[1 + (abs(hashtext(new.id::text)) % array_length(v_palette, 1))];

  insert into public.profiles (id, name, short_name, email, avatar_color, avatar_text)
  values (
    new.id,
    v_name,
    v_short,
    coalesce(new.email, new.id::text || '@tripsplit.local'),
    v_color,
    left(v_initials, 2)
  )
  on conflict (id) do update
    set email = excluded.email,
        name = coalesce(nullif(excluded.name, ''), public.profiles.name);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. TRIPS
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) > 0),
  subtitle text not null default '',
  region text not null default '',
  map_theme text not null default 'coastal' check (map_theme in ('coastal','metro','alpine')),
  start_date date not null,
  end_date date not null,
  status text not null default 'planning' check (status in ('active','upcoming','planning','settled','archived')),
  base_currency text not null default 'USD' check (
    base_currency in ('USD','EUR','JPY','CAD','GBP','INR','AUD','CHF','SGD','THB')
  ),
  budget_minor bigint not null default 0 check (budget_minor >= 0),
  accent_color text not null default '#3B5BDB',
  days jsonb not null default '[]'::jsonb,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trips_dates_valid check (end_date >= start_date)
);

create index if not exists idx_trips_created_by on public.trips(created_by);
create index if not exists idx_trips_status on public.trips(status);

drop trigger if exists trg_trips_updated_at on public.trips;
create trigger trg_trips_updated_at
  before update on public.trips
  for each row execute function public.set_updated_at();

-- 3. TRIP MEMBERS
create table if not exists public.trip_members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('admin','member')),
  status text not null default 'active' check (status in ('active','inactive','departed')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trip_members_unique unique (trip_id, user_id),
  constraint trip_members_left_after_join check (left_at is null or left_at >= joined_at)
);

create index if not exists idx_trip_members_trip on public.trip_members(trip_id);
create index if not exists idx_trip_members_user on public.trip_members(user_id);

drop trigger if exists trg_trip_members_updated_at on public.trip_members;
create trigger trg_trip_members_updated_at
  before update on public.trip_members
  for each row execute function public.set_updated_at();

-- 4. TRIP INVITES
create table if not exists public.trip_invites (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  code text not null unique check (char_length(trim(code)) >= 6),
  role text not null default 'member' check (role in ('admin','member')),
  created_by uuid not null references public.profiles(id),
  expires_at timestamptz not null,
  max_uses integer check (max_uses is null or max_uses > 0),
  use_count integer not null default 0 check (use_count >= 0),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_trip_invites_trip on public.trip_invites(trip_id);
create index if not exists idx_trip_invites_code on public.trip_invites(code);

-- 5. ITINERARY STOPS
create table if not exists public.itinerary_stops (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  day_index integer not null check (day_index >= 0),
  sort_order integer not null check (sort_order >= 0),
  title text not null check (char_length(trim(title)) > 0),
  category text not null check (category in ('stay','food','sightseeing','transit','activity')),
  address text not null default '',
  arrival_time text not null default '10:00',
  departure_time text not null default '12:00',
  notes text,
  confirmation_code text,
  lat double precision check (lat is null or (lat >= -90 and lat <= 90)),
  lng double precision check (lng is null or (lng >= -180 and lng <= 180)),
  transit_to_next jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint itinerary_stops_coords_pair check ((lat is null and lng is null) or (lat is not null and lng is not null))
);

create index if not exists idx_stops_trip_day_order on public.itinerary_stops(trip_id, day_index, sort_order);

drop trigger if exists trg_stops_updated_at on public.itinerary_stops;
create trigger trg_stops_updated_at
  before update on public.itinerary_stops
  for each row execute function public.set_updated_at();

-- 6. TRAVEL LOGISTICS
create table if not exists public.travel_logistics (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  type text not null check (type in ('flight','train','ferry','hotel','rental','other')),
  direction text not null check (direction in ('arrival','departure','stay','transfer')),
  title text not null check (char_length(trim(title)) > 0),
  provider text not null default '',
  code text not null default '',
  confirmation_number text not null default '',
  start_date_time text not null default '',
  end_date_time text not null default '',
  origin text,
  destination text,
  terminal_or_platform text,
  status text not null default 'Confirmed' check (status in ('Confirmed','Pending')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_logistics_trip on public.travel_logistics(trip_id);

drop trigger if exists trg_logistics_updated_at on public.travel_logistics;
create trigger trg_logistics_updated_at
  before update on public.travel_logistics
  for each row execute function public.set_updated_at();

-- 7. CHECKLIST ITEMS
create table if not exists public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  label text not null check (char_length(trim(label)) > 0),
  assigned_to uuid references public.profiles(id) on delete set null,
  completed boolean not null default false,
  group_name text not null default 'Packing' check (group_name in ('Documents','Packing','Bookings')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_checklist_trip on public.checklist_items(trip_id);

drop trigger if exists trg_checklist_updated_at on public.checklist_items;
create trigger trg_checklist_updated_at
  before update on public.checklist_items
  for each row execute function public.set_updated_at();

-- 8. EXPENSES
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  title text not null check (char_length(trim(title)) > 0),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (
    currency in ('USD','EUR','JPY','CAD','GBP','INR','AUD','CHF','SGD','THB')
  ),
  base_currency text not null check (
    base_currency in ('USD','EUR','JPY','CAD','GBP','INR','AUD','CHF','SGD','THB')
  ),
  exchange_rate_to_base numeric(16,8) not null default 1 check (exchange_rate_to_base > 0),
  amount_in_base_minor bigint not null check (amount_in_base_minor >= 0),
  expense_date date not null,
  category text not null check (category in ('Accommodation','Food & Dining','Transport','Activities','Groceries','Other')),
  paid_by uuid not null references public.profiles(id),
  split_type text not null check (split_type in ('equal','exact','percentage','shares')),
  linked_stop_id uuid references public.itinerary_stops(id) on delete set null,
  notes text,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_expenses_trip_date on public.expenses(trip_id, expense_date desc);
create index if not exists idx_expenses_paid_by on public.expenses(paid_by);
create index if not exists idx_expenses_linked_stop on public.expenses(linked_stop_id);

drop trigger if exists trg_expenses_updated_at on public.expenses;
create trigger trg_expenses_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

-- 9. EXPENSE SPLITS
create table if not exists public.expense_splits (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.expenses(id) on delete cascade,
  member_id uuid not null references public.profiles(id),
  amount_minor bigint not null check (amount_minor >= 0),
  raw_value numeric(14,4),
  created_at timestamptz not null default now(),
  constraint expense_splits_unique unique (expense_id, member_id)
);

create index if not exists idx_expense_splits_expense on public.expense_splits(expense_id);
create index if not exists idx_expense_splits_member on public.expense_splits(member_id);

-- 10. SETTLEMENTS
create table if not exists public.settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  from_member_id uuid not null references public.profiles(id),
  to_member_id uuid not null references public.profiles(id),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (
    currency in ('USD','EUR','JPY','CAD','GBP','INR','AUD','CHF','SGD','THB')
  ),
  base_currency text not null check (
    base_currency in ('USD','EUR','JPY','CAD','GBP','INR','AUD','CHF','SGD','THB')
  ),
  exchange_rate_to_base numeric(16,8) not null default 1 check (exchange_rate_to_base > 0),
  amount_in_base_minor bigint not null check (amount_in_base_minor >= 0),
  method text not null check (method in ('Bank Transfer','Venmo','Wise','Cash','Card')),
  settled_date date not null,
  status text not null default 'confirmed' check (status in ('pending','confirmed')),
  confirmed_at timestamptz,
  confirmed_by uuid references public.profiles(id),
  note text,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint settlements_distinct_members check (from_member_id <> to_member_id)
);

create index if not exists idx_settlements_trip on public.settlements(trip_id, settled_date desc);

drop trigger if exists trg_settlements_updated_at on public.settlements;
create trigger trg_settlements_updated_at
  before update on public.settlements
  for each row execute function public.set_updated_at();

-- 11. ACTIVITY LOGS
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  type text not null check (type in ('expense','itinerary','settlement','member')),
  message text not null,
  amount_minor bigint,
  currency text,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_logs_trip_created on public.activity_logs(trip_id, created_at desc);
