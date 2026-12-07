-- 0006_fixed_trip_costs.sql
-- Adds dedicated fixed-cost marker to expenses so shared fixed trip expenses
-- (e.g. lodging deposits, rental vehicles, permits) remain allocated to all
-- explicitly selected participants regardless of arrival/departure dates.

alter table public.expenses
  add column if not exists is_fixed_cost boolean not null default false;
