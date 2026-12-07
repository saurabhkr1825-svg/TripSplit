-- 0005_invite_preview_rpc.sql
-- Adds read-only invite validation & trip preview RPC for authenticated recipients
-- opening /join/:code without loosening RLS on trips or trip_invites.

create or replace function public.preview_trip_invite(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.trip_invites%rowtype;
  v_trip public.trips%rowtype;
  v_inviter_name text;
  v_existing public.trip_members%rowtype;
  v_already_member boolean := false;
  v_status text;
  v_valid boolean := false;
  v_reason text := null;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_code is null or trim(p_code) = '' then
    return jsonb_build_object(
      'valid', false,
      'status', 'invalid',
      'already_member', false,
      'error_reason', 'Enter an invite code to validate your invitation.'
    );
  end if;

  select *
  into v_invite
  from public.trip_invites
  where upper(code) = upper(trim(p_code));

  if not found then
    return jsonb_build_object(
      'valid', false,
      'status', 'invalid',
      'already_member', false,
      'error_reason', 'Invalid invite code. Verify the code with your trip organizer.'
    );
  end if;

  select *
  into v_trip
  from public.trips
  where id = v_invite.trip_id;

  select p.name
  into v_inviter_name
  from public.profiles p
  where p.id = v_invite.created_by;

  select *
  into v_existing
  from public.trip_members
  where trip_id = v_invite.trip_id
    and user_id = v_uid;

  if found and v_existing.status = 'active' then
    v_already_member := true;
  end if;

  if v_invite.revoked_at is not null then
    v_status := 'revoked';
    v_reason := 'This invite link has been revoked by a trip organizer.';
  elsif v_invite.expires_at <= now() then
    v_status := 'expired';
    v_reason := 'This invite link has expired.';
  elsif v_invite.max_uses is not null and v_invite.use_count >= v_invite.max_uses then
    v_status := 'exhausted';
    v_reason := 'This invite link has reached its usage limit.';
  else
    v_status := 'active';
    v_valid := true;
  end if;

  return jsonb_build_object(
    'valid', v_valid,
    'status', v_status,
    'trip_id', v_trip.id,
    'trip_title', v_trip.title,
    'trip_region', v_trip.region,
    'trip_start_date', v_trip.start_date,
    'trip_end_date', v_trip.end_date,
    'trip_base_currency', v_trip.base_currency,
    'inviter_name', coalesce(v_inviter_name, 'Trip organizer'),
    'role', v_invite.role,
    'expires_at', v_invite.expires_at,
    'max_uses', v_invite.max_uses,
    'use_count', v_invite.use_count,
    'already_member', v_already_member,
    'error_reason', v_reason
  );
end;
$$;

revoke all on function public.preview_trip_invite(text) from public, anon;
grant execute on function public.preview_trip_invite(text) to authenticated, service_role;
