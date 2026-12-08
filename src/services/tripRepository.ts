import { getSupabaseClient } from '../lib/supabase';
import {
  ActivityItem,
  ChecklistItem,
  CurrencyCode,
  Expense,
  ItineraryStop,
  Member,
  Settlement,
  TravelLogistics,
  Trip,
  TripInvite,
  TripInvitePreview,
  TripMember,
  TripMemberRole,
  TripMemberStatus,
} from '../types';
import {
  DbActivityLogRow,
  DbChecklistItemRow,
  DbExpenseRow,
  DbItineraryStopRow,
  DbProfileRow,
  DbSettlementRow,
  DbTravelLogisticsRow,
  DbTripInviteRow,
  DbTripMemberRow,
  DbTripRow,
  mapDbActivityToActivity,
  mapDbChecklistToChecklist,
  mapDbExpenseToExpense,
  mapDbInvite,
  mapDbLogisticsToLogistics,
  mapDbSettlementToSettlement,
  mapDbStopToStop,
  mapDbTripMember,
  mapDbTripToTrip,
  mapProfileToMember,
} from '../types/database';
import { toMinorUnits } from '../utils/currency';
import { generateSecureInviteCode } from '../utils/invites';

export interface WorkspaceDataset {
  members: Member[];
  trips: Trip[];
  expenses: Expense[];
  settlements: Settlement[];
  activities: ActivityItem[];
}

export async function fetchWorkspaceData(
  currentUserId: string
): Promise<WorkspaceDataset> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase client not configured');
  }

  const { data: tripRows, error: tripsErr } = await supabase
    .from('trips')
    .select('*')
    .order('created_at', { ascending: false });

  if (tripsErr) throw new Error(tripsErr.message);

  const typedTrips = (tripRows ?? []) as DbTripRow[];
  const tripIds = typedTrips.map((t) => t.id);

  if (tripIds.length === 0) {
    const { data: selfProfile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', currentUserId)
      .maybeSingle();

    return {
      members: selfProfile ? [mapProfileToMember(selfProfile as DbProfileRow)] : [],
      trips: [],
      expenses: [],
      settlements: [],
      activities: [],
    };
  }

  const [
    membersRes,
    stopsRes,
    logisticsRes,
    checklistRes,
    expensesRes,
    settlementsRes,
    activitiesRes,
  ] = await Promise.all([
    supabase.from('trip_members').select('*').in('trip_id', tripIds),
    supabase
      .from('itinerary_stops')
      .select('*')
      .in('trip_id', tripIds)
      .order('day_index', { ascending: true })
      .order('sort_order', { ascending: true }),
    supabase.from('travel_logistics').select('*').in('trip_id', tripIds),
    supabase.from('checklist_items').select('*').in('trip_id', tripIds),
    supabase
      .from('expenses')
      .select('*, expense_splits(*)')
      .in('trip_id', tripIds)
      .order('expense_date', { ascending: false }),
    supabase
      .from('settlements')
      .select('*')
      .in('trip_id', tripIds)
      .order('settled_date', { ascending: false }),
    supabase
      .from('activity_logs')
      .select('*')
      .in('trip_id', tripIds)
      .order('created_at', { ascending: false })
      .limit(40),
  ]);

  if (membersRes.error) throw new Error(membersRes.error.message);
  if (stopsRes.error) throw new Error(stopsRes.error.message);
  if (logisticsRes.error) throw new Error(logisticsRes.error.message);
  if (checklistRes.error) throw new Error(checklistRes.error.message);
  if (expensesRes.error) throw new Error(expensesRes.error.message);
  if (settlementsRes.error) throw new Error(settlementsRes.error.message);
  if (activitiesRes.error) throw new Error(activitiesRes.error.message);

  const dbTripMembers = (membersRes.data ?? []) as DbTripMemberRow[];
  const userIds = Array.from(
    new Set([currentUserId, ...dbTripMembers.map((m) => m.user_id)])
  );

  const { data: profileRows, error: profilesErr } = await supabase
    .from('profiles')
    .select('*')
    .in('id', userIds);

  if (profilesErr) throw new Error(profilesErr.message);

  const roleByUser = new Map<string, TripMemberRole>();
  for (const tm of dbTripMembers) {
    if (tm.role === 'admin' || !roleByUser.has(tm.user_id)) {
      roleByUser.set(tm.user_id, tm.role);
    }
  }

  const members: Member[] = ((profileRows ?? []) as DbProfileRow[]).map((p) =>
    mapProfileToMember(p, roleByUser.get(p.id))
  );

  const tmByTrip = new Map<string, TripMember[]>();
  for (const row of dbTripMembers) {
    const list = tmByTrip.get(row.trip_id) ?? [];
    list.push(mapDbTripMember(row));
    tmByTrip.set(row.trip_id, list);
  }

  const stopsByTrip = new Map<string, ItineraryStop[]>();
  for (const row of (stopsRes.data ?? []) as DbItineraryStopRow[]) {
    const list = stopsByTrip.get(row.trip_id) ?? [];
    list.push(mapDbStopToStop(row));
    stopsByTrip.set(row.trip_id, list);
  }

  const logByTrip = new Map<string, TravelLogistics[]>();
  for (const row of (logisticsRes.data ?? []) as DbTravelLogisticsRow[]) {
    const list = logByTrip.get(row.trip_id) ?? [];
    list.push(mapDbLogisticsToLogistics(row));
    logByTrip.set(row.trip_id, list);
  }

  const chkByTrip = new Map<string, ChecklistItem[]>();
  for (const row of (checklistRes.data ?? []) as DbChecklistItemRow[]) {
    const list = chkByTrip.get(row.trip_id) ?? [];
    list.push(mapDbChecklistToChecklist(row));
    chkByTrip.set(row.trip_id, list);
  }

  const trips: Trip[] = typedTrips.map((row) =>
    mapDbTripToTrip(
      row,
      tmByTrip.get(row.id) ?? [],
      stopsByTrip.get(row.id) ?? [],
      logByTrip.get(row.id) ?? [],
      chkByTrip.get(row.id) ?? []
    )
  );

  const expenses = ((expensesRes.data ?? []) as DbExpenseRow[]).map(
    mapDbExpenseToExpense
  );
  const settlements = ((settlementsRes.data ?? []) as DbSettlementRow[]).map(
    mapDbSettlementToSettlement
  );
  const activities = ((activitiesRes.data ?? []) as DbActivityLogRow[]).map(
    mapDbActivityToActivity
  );

  return { members, trips, expenses, settlements, activities };
}

export async function createTripInDb(
  trip: Omit<Trip, 'id'>
): Promise<string> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase.rpc('create_trip_with_admin', {
    p_title: trip.title,
    p_subtitle: trip.subtitle,
    p_region: trip.region,
    p_map_theme: trip.mapTheme,
    p_start_date: trip.startDate,
    p_end_date: trip.endDate,
    p_status: trip.status,
    p_base_currency: trip.baseCurrency,
    p_budget_minor: toMinorUnits(trip.budget, trip.baseCurrency),
    p_accent_color: trip.accentColor,
    p_days: trip.days,
  });

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to create trip');
  }
  return String(data);
}

export async function updateTripInDb(
  tripId: string,
  updates: Partial<Trip> & { baseCurrency: CurrencyCode }
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const patch: Record<string, unknown> = {};
  if (updates.title !== undefined) patch.title = updates.title;
  if (updates.subtitle !== undefined) patch.subtitle = updates.subtitle;
  if (updates.region !== undefined) patch.region = updates.region;
  if (updates.mapTheme !== undefined) patch.map_theme = updates.mapTheme;
  if (updates.startDate !== undefined) patch.start_date = updates.startDate;
  if (updates.endDate !== undefined) patch.end_date = updates.endDate;
  if (updates.status !== undefined) patch.status = updates.status;
  if (updates.baseCurrency !== undefined) {
    patch.base_currency = updates.baseCurrency;
  }
  if (updates.budget !== undefined) {
    patch.budget_minor = toMinorUnits(updates.budget, updates.baseCurrency);
  }
  if (updates.accentColor !== undefined) patch.accent_color = updates.accentColor;
  if (updates.days !== undefined) patch.days = updates.days;

  const { data, error } = await supabase
    .from('trips')
    .update(patch)
    .eq('id', tripId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Trip not found or only trip admins can update trip settings.');
  }
}

export async function deleteTripInDb(tripId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('trips')
    .delete()
    .eq('id', tripId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Trip not found or only trip admins can delete this trip.');
  }
}

export async function updateTripMemberRoleInDb(
  tripId: string,
  userId: string,
  role: TripMemberRole
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('trip_members')
    .update({ role })
    .eq('trip_id', tripId)
    .eq('user_id', userId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Member not found or only trip admins can update roles.');
  }
}

export async function updateTripMemberStatusInDb(
  tripId: string,
  userId: string,
  status: TripMemberStatus
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const patch: Record<string, unknown> = { status };
  if (status === 'active') {
    patch.left_at = null;
  } else {
    patch.left_at = new Date().toISOString();
  }

  const { data, error } = await supabase
    .from('trip_members')
    .update(patch)
    .eq('trip_id', tripId)
    .eq('user_id', userId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Member not found or only trip admins can update member status.');
  }
}

export async function removeTripMemberFromDb(
  tripId: string,
  userId: string
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('trip_members')
    .delete()
    .eq('trip_id', tripId)
    .eq('user_id', userId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Member not found or only trip admins can remove members.');
  }
}

export async function fetchTripInvitesFromDb(
  tripId: string
): Promise<TripInvite[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from('trip_invites')
    .select('*')
    .eq('trip_id', tripId)
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return ((data ?? []) as DbTripInviteRow[]).map(mapDbInvite);
}

export async function createTripInviteInDb(
  tripId: string,
  createdBy: string,
  opts: { role?: TripMemberRole; expiresInDays?: number; maxUses?: number | null }
): Promise<TripInvite> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const code = generateSecureInviteCode(8);
  const expiresAt = new Date(
    Date.now() + (opts.expiresInDays ?? 7) * 86400000
  ).toISOString();

  const { data, error } = await supabase
    .from('trip_invites')
    .insert({
      trip_id: tripId,
      code,
      role: opts.role ?? 'member',
      created_by: createdBy,
      expires_at: expiresAt,
      max_uses: opts.maxUses ?? null,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to create invite');
  }
  return mapDbInvite(data as DbTripInviteRow);
}

interface RawInvitePreviewRow {
  valid?: boolean;
  status?: TripInvitePreview['status'];
  trip_id?: string | null;
  trip_title?: string | null;
  trip_region?: string | null;
  trip_start_date?: string | null;
  trip_end_date?: string | null;
  trip_base_currency?: CurrencyCode | null;
  inviter_name?: string | null;
  role?: TripMemberRole | null;
  expires_at?: string | null;
  max_uses?: number | null;
  use_count?: number | null;
  already_member?: boolean | null;
  error_reason?: string | null;
}

export async function previewTripInviteFromDb(
  code: string
): Promise<TripInvitePreview | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const clean = code.trim();
  if (!clean) {
    return {
      valid: false,
      status: 'invalid',
      errorReason: 'Enter an invite code to validate your invitation.',
    };
  }

  const { data, error } = await supabase.rpc('preview_trip_invite', {
    p_code: clean,
  });

  if (error) {
    const msg = error.message.toLowerCase();
    // Graceful fallback if optional 0005 preview RPC has not been applied yet
    if (
      error.code === 'PGRST202' ||
      msg.includes('preview_trip_invite') ||
      msg.includes('schema cache')
    ) {
      return null;
    }
    throw new Error(error.message);
  }

  const row = (data ?? {}) as RawInvitePreviewRow;
  return {
    valid: Boolean(row.valid),
    status: row.status ?? 'invalid',
    tripId: row.trip_id ?? undefined,
    tripTitle: row.trip_title ?? undefined,
    tripRegion: row.trip_region ?? undefined,
    tripStartDate: row.trip_start_date ?? undefined,
    tripEndDate: row.trip_end_date ?? undefined,
    tripBaseCurrency: row.trip_base_currency ?? undefined,
    inviterName: row.inviter_name ?? undefined,
    role: row.role ?? undefined,
    expiresAt: row.expires_at ?? undefined,
    maxUses: row.max_uses ?? null,
    useCount: row.use_count ?? undefined,
    alreadyMember: Boolean(row.already_member),
    errorReason: row.error_reason ?? undefined,
  };
}

export async function revokeTripInviteInDb(inviteId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('trip_invites')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', inviteId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Invite not found or only trip admins can revoke invitations.');
  }
}

export async function acceptTripInviteInDb(code: string): Promise<string> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase.rpc('accept_trip_invite', {
    p_code: code.trim(),
  });
  if (error || !data) {
    throw new Error(error?.message ?? 'Invalid or expired invite code');
  }
  return String(data);
}

export async function insertStopInDb(
  tripId: string,
  stop: Omit<ItineraryStop, 'id'>
): Promise<ItineraryStop> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('itinerary_stops')
    .insert({
      trip_id: tripId,
      day_index: stop.dayIndex,
      sort_order: stop.order,
      title: stop.title,
      category: stop.category,
      address: stop.address,
      arrival_time: stop.arrivalTime,
      departure_time: stop.departureTime,
      notes: stop.notes ?? null,
      confirmation_code: stop.confirmationCode ?? null,
      lat: stop.lat ?? null,
      lng: stop.lng ?? null,
      transit_to_next: stop.transitToNext ?? null,
    })
    .select('*')
    .single();

  if (error || !data) throw new Error(error?.message ?? 'Failed to add stop');
  return mapDbStopToStop(data as DbItineraryStopRow);
}

export async function updateStopInDb(
  stopId: string,
  updates: Partial<ItineraryStop>
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const patch: Record<string, unknown> = {};
  if (updates.dayIndex !== undefined) patch.day_index = updates.dayIndex;
  if (updates.order !== undefined) patch.sort_order = updates.order;
  if (updates.title !== undefined) patch.title = updates.title;
  if (updates.category !== undefined) patch.category = updates.category;
  if (updates.address !== undefined) patch.address = updates.address;
  if (updates.arrivalTime !== undefined) patch.arrival_time = updates.arrivalTime;
  if (updates.departureTime !== undefined) {
    patch.departure_time = updates.departureTime;
  }
  if ('notes' in updates) patch.notes = updates.notes ?? null;
  if ('confirmationCode' in updates) {
    patch.confirmation_code = updates.confirmationCode ?? null;
  }
  if ('lat' in updates) patch.lat = updates.lat ?? null;
  if ('lng' in updates) patch.lng = updates.lng ?? null;
  if ('transitToNext' in updates) {
    patch.transit_to_next = updates.transitToNext ?? null;
  }

  const { data, error } = await supabase
    .from('itinerary_stops')
    .update(patch)
    .eq('id', stopId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Itinerary stop not found or active trip membership is required.');
  }
}

export async function deleteStopInDb(stopId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('itinerary_stops')
    .delete()
    .eq('id', stopId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Itinerary stop not found or active trip membership is required.');
  }
}

export async function insertLogisticsInDb(
  tripId: string,
  item: Omit<TravelLogistics, 'id'>
): Promise<TravelLogistics> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('travel_logistics')
    .insert({
      trip_id: tripId,
      type: item.type,
      direction: item.direction,
      title: item.title,
      provider: item.provider,
      code: item.code,
      confirmation_number: item.confirmationNumber,
      start_date_time: item.startDateTime,
      end_date_time: item.endDateTime,
      origin: item.origin ?? null,
      destination: item.destination ?? null,
      terminal_or_platform: item.terminalOrPlatform ?? null,
      status: item.status,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to add booking');
  }
  return mapDbLogisticsToLogistics(data as DbTravelLogisticsRow);
}

export async function updateLogisticsInDb(
  itemId: string,
  updates: Partial<TravelLogistics>
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const patch: Record<string, unknown> = {};
  if (updates.type !== undefined) patch.type = updates.type;
  if (updates.direction !== undefined) patch.direction = updates.direction;
  if (updates.title !== undefined) patch.title = updates.title;
  if (updates.provider !== undefined) patch.provider = updates.provider;
  if (updates.code !== undefined) patch.code = updates.code;
  if (updates.confirmationNumber !== undefined) {
    patch.confirmation_number = updates.confirmationNumber;
  }
  if (updates.startDateTime !== undefined) {
    patch.start_date_time = updates.startDateTime;
  }
  if (updates.endDateTime !== undefined) {
    patch.end_date_time = updates.endDateTime;
  }
  if ('origin' in updates) patch.origin = updates.origin ?? null;
  if ('destination' in updates) patch.destination = updates.destination ?? null;
  if ('terminalOrPlatform' in updates) {
    patch.terminal_or_platform = updates.terminalOrPlatform ?? null;
  }
  if (updates.status !== undefined) patch.status = updates.status;

  const { data, error } = await supabase
    .from('travel_logistics')
    .update(patch)
    .eq('id', itemId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Booking not found or active trip membership is required.');
  }
}

export async function deleteLogisticsInDb(itemId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('travel_logistics')
    .delete()
    .eq('id', itemId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Booking not found or active trip membership is required.');
  }
}

export async function insertChecklistInDb(
  tripId: string,
  item: Omit<ChecklistItem, 'id'>
): Promise<ChecklistItem> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('checklist_items')
    .insert({
      trip_id: tripId,
      label: item.label,
      assigned_to: item.assignedTo ?? null,
      completed: item.completed,
      group_name: item.group,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to add checklist item');
  }
  return mapDbChecklistToChecklist(data as DbChecklistItemRow);
}

export async function updateChecklistInDb(
  itemId: string,
  updates: Partial<ChecklistItem>
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const patch: Record<string, unknown> = {};
  if (updates.label !== undefined) patch.label = updates.label;
  if ('assignedTo' in updates) patch.assigned_to = updates.assignedTo ?? null;
  if (updates.completed !== undefined) patch.completed = updates.completed;
  if (updates.group !== undefined) patch.group_name = updates.group;

  const { data, error } = await supabase
    .from('checklist_items')
    .update(patch)
    .eq('id', itemId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Checklist item not found or active trip membership is required.');
  }
}

export async function deleteChecklistInDb(itemId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('checklist_items')
    .delete()
    .eq('id', itemId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Checklist item not found or active trip membership is required.');
  }
}

export async function logActivityInDb(
  tripId: string,
  actorId: string,
  type: ActivityItem['type'],
  message: string,
  amount?: number,
  currency?: CurrencyCode
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) return;

  await supabase.from('activity_logs').insert({
    trip_id: tripId,
    actor_id: actorId,
    type,
    message,
    amount_minor:
      amount !== undefined && currency ? toMinorUnits(amount, currency) : null,
    currency: currency ?? null,
  });
}
