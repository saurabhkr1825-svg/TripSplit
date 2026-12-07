import {
  ActivityItem,
  ChecklistItem,
  CurrencyCode,
  Expense,
  ExpenseCategory,
  ExpenseSplit,
  ItineraryStop,
  Member,
  Settlement,
  SettlementStatus,
  SplitType,
  StopCategory,
  TemplateReusableLogisticsItem,
  TemplateVisibility,
  TransitSegment,
  TravelLogistics,
  Trip,
  TripInvite,
  TripMember,
  TripMemberRole,
  TripMemberStatus,
  TripStatus,
  TripTemplate,
  TripTemplateStop,
} from './index';
import { fromMinorUnits } from '../utils/currency';

export interface DbProfileRow {
  id: string;
  name: string;
  short_name: string;
  email: string;
  avatar_color: string;
  avatar_text: string;
  preferred_currency: CurrencyCode;
  language: string;
  created_at: string;
  updated_at: string;
}

export interface DbTripRow {
  id: string;
  title: string;
  subtitle: string;
  region: string;
  map_theme: Trip['mapTheme'];
  start_date: string;
  end_date: string;
  status: TripStatus;
  base_currency: CurrencyCode;
  budget_minor: number;
  accent_color: string;
  days: Trip['days'];
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface DbTripMemberRow {
  id: string;
  trip_id: string;
  user_id: string;
  role: TripMemberRole;
  status: TripMemberStatus;
  joined_at: string;
  left_at: string | null;
}

export interface DbTripInviteRow {
  id: string;
  trip_id: string;
  code: string;
  role: TripMemberRole;
  created_by: string;
  expires_at: string;
  max_uses: number | null;
  use_count: number;
  revoked_at: string | null;
  created_at: string;
}

export interface DbItineraryStopRow {
  id: string;
  trip_id: string;
  day_index: number;
  sort_order: number;
  title: string;
  category: StopCategory;
  address: string;
  arrival_time: string;
  departure_time: string;
  notes: string | null;
  confirmation_code: string | null;
  lat: number | null;
  lng: number | null;
  transit_to_next: TransitSegment | null;
}

export interface DbTravelLogisticsRow {
  id: string;
  trip_id: string;
  type: TravelLogistics['type'];
  direction: TravelLogistics['direction'];
  title: string;
  provider: string;
  code: string;
  confirmation_number: string;
  start_date_time: string;
  end_date_time: string;
  origin: string | null;
  destination: string | null;
  terminal_or_platform: string | null;
  status: TravelLogistics['status'];
}

export interface DbChecklistItemRow {
  id: string;
  trip_id: string;
  label: string;
  assigned_to: string | null;
  completed: boolean;
  group_name: ChecklistItem['group'];
}

export interface DbExpenseSplitRow {
  id?: string;
  expense_id: string;
  member_id: string;
  amount_minor: number;
  raw_value: number | null;
}

export interface DbExpenseRow {
  id: string;
  trip_id: string;
  title: string;
  amount_minor: number;
  currency: CurrencyCode;
  base_currency: CurrencyCode;
  exchange_rate_to_base: number;
  amount_in_base_minor: number;
  expense_date: string;
  category: ExpenseCategory;
  paid_by: string;
  split_type: SplitType;
  is_fixed_cost?: boolean;
  linked_stop_id: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
  expense_splits?: DbExpenseSplitRow[];
}

export interface DbSettlementRow {
  id: string;
  trip_id: string;
  from_member_id: string;
  to_member_id: string;
  amount_minor: number;
  currency: CurrencyCode;
  base_currency: CurrencyCode;
  exchange_rate_to_base: number;
  amount_in_base_minor: number;
  method: Settlement['method'];
  settled_date: string;
  status: SettlementStatus;
  confirmed_at: string | null;
  confirmed_by: string | null;
  note: string | null;
  created_by: string;
}

export interface DbActivityLogRow {
  id: string;
  trip_id: string;
  actor_id: string;
  type: ActivityItem['type'];
  message: string;
  amount_minor: number | null;
  currency: CurrencyCode | null;
  created_at: string;
}

export function mapProfileToMember(
  row: DbProfileRow,
  tripRole?: TripMemberRole
): Member {
  return {
    id: row.id,
    name: row.name,
    shortName: row.short_name,
    email: row.email,
    avatarColor: row.avatar_color,
    avatarText: row.avatar_text,
    role: tripRole === 'admin' ? 'Organizer' : 'Member',
  };
}

export function mapDbTripMember(row: DbTripMemberRow): TripMember {
  return {
    id: row.id,
    tripId: row.trip_id,
    memberId: row.user_id,
    role: row.role,
    status: row.status,
    joinedAt: row.joined_at,
    leftAt: row.left_at,
  };
}

export function mapDbInvite(row: DbTripInviteRow): TripInvite {
  return {
    id: row.id,
    tripId: row.trip_id,
    code: row.code,
    role: row.role,
    createdBy: row.created_by,
    expiresAt: row.expires_at,
    maxUses: row.max_uses,
    useCount: row.use_count,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
  };
}

export function mapDbStopToStop(row: DbItineraryStopRow): ItineraryStop {
  return {
    id: row.id,
    dayIndex: row.day_index,
    order: row.sort_order,
    title: row.title,
    category: row.category,
    address: row.address,
    arrivalTime: row.arrival_time,
    departureTime: row.departure_time,
    notes: row.notes ?? undefined,
    confirmationCode: row.confirmation_code ?? undefined,
    lat: row.lat ?? undefined,
    lng: row.lng ?? undefined,
    transitToNext: row.transit_to_next ?? undefined,
  };
}

export function mapDbLogisticsToLogistics(
  row: DbTravelLogisticsRow
): TravelLogistics {
  return {
    id: row.id,
    type: row.type,
    direction: row.direction,
    title: row.title,
    provider: row.provider,
    code: row.code,
    confirmationNumber: row.confirmation_number,
    startDateTime: row.start_date_time,
    endDateTime: row.end_date_time,
    origin: row.origin ?? undefined,
    destination: row.destination ?? undefined,
    terminalOrPlatform: row.terminal_or_platform ?? undefined,
    status: row.status,
  };
}

export function mapDbChecklistToChecklist(
  row: DbChecklistItemRow
): ChecklistItem {
  return {
    id: row.id,
    label: row.label,
    assignedTo: row.assigned_to ?? undefined,
    completed: row.completed,
    group: row.group_name,
  };
}

export function mapDbTripToTrip(
  row: DbTripRow,
  tripMembers: TripMember[],
  stops: ItineraryStop[],
  logistics: TravelLogistics[],
  checklist: ChecklistItem[]
): Trip {
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    region: row.region,
    mapTheme: row.map_theme,
    startDate: row.start_date,
    endDate: row.end_date,
    status: row.status,
    baseCurrency: row.base_currency,
    budget: fromMinorUnits(row.budget_minor, row.base_currency),
    memberIds: tripMembers.map((tm) => tm.memberId),
    tripMembers,
    createdBy: row.created_by,
    accentColor: row.accent_color,
    days: Array.isArray(row.days) ? row.days : [],
    stops,
    logistics,
    checklist,
  };
}

export function mapDbExpenseToExpense(row: DbExpenseRow): Expense {
  const splits: ExpenseSplit[] = (row.expense_splits ?? []).map((sp) => ({
    memberId: sp.member_id,
    amount: fromMinorUnits(sp.amount_minor, row.currency),
    rawValue: sp.raw_value ?? undefined,
  }));

  return {
    id: row.id,
    tripId: row.trip_id,
    title: row.title,
    amount: fromMinorUnits(row.amount_minor, row.currency),
    currency: row.currency,
    baseCurrency: row.base_currency,
    exchangeRateToBase: Number(row.exchange_rate_to_base),
    amountInBase: fromMinorUnits(row.amount_in_base_minor, row.base_currency),
    date: row.expense_date,
    category: row.category,
    paidById: row.paid_by,
    splitType: row.split_type,
    splits,
    isFixedCost: Boolean(row.is_fixed_cost),
    linkedStopId: row.linked_stop_id ?? undefined,
    notes: row.notes ?? undefined,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

export function mapDbSettlementToSettlement(row: DbSettlementRow): Settlement {
  return {
    id: row.id,
    tripId: row.trip_id,
    fromMemberId: row.from_member_id,
    toMemberId: row.to_member_id,
    amount: fromMinorUnits(row.amount_minor, row.currency),
    currency: row.currency,
    baseCurrency: row.base_currency,
    exchangeRateToBase: Number(row.exchange_rate_to_base),
    amountInBase: fromMinorUnits(row.amount_in_base_minor, row.base_currency),
    method: row.method,
    date: row.settled_date,
    status: row.status,
    confirmedAt: row.confirmed_at ?? undefined,
    confirmedById: row.confirmed_by ?? undefined,
    note: row.note ?? undefined,
    createdBy: row.created_by,
  };
}

export function mapDbActivityToActivity(row: DbActivityLogRow): ActivityItem {
  const created = new Date(row.created_at);
  const formattedTime = Number.isNaN(created.getTime())
    ? 'Recently'
    : created.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });

  return {
    id: row.id,
    tripId: row.trip_id,
    actorId: row.actor_id,
    type: row.type,
    message: row.message,
    timestamp: formattedTime,
    amount:
      row.amount_minor !== null && row.currency
        ? fromMinorUnits(row.amount_minor, row.currency)
        : undefined,
    currency: row.currency ?? undefined,
  };
}

export interface DbTripTemplateRow {
  id: string;
  owner_id: string;
  source_trip_id: string | null;
  name: string;
  description: string;
  destination: string;
  category: string;
  map_theme: Trip['mapTheme'];
  base_currency: CurrencyCode;
  estimated_budget_minor: number | null;
  duration_days: number;
  visibility: TemplateVisibility;
  days_meta: { label: string; summary: string }[];
  reusable_logistics: TemplateReusableLogisticsItem[];
  created_at: string;
  updated_at: string;
}

export interface DbTripTemplateStopRow {
  id: string;
  template_id: string;
  name: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  day_number: number;
  sort_order: number;
  arrival_time: string;
  departure_time: string;
  stay_duration: string;
  notes: string | null;
  category: StopCategory;
  transit_to_next: TransitSegment | null;
}

export function mapDbTemplateStopToStop(
  row: DbTripTemplateStopRow
): TripTemplateStop {
  return {
    id: row.id,
    templateId: row.template_id,
    dayNumber: row.day_number,
    order: row.sort_order,
    name: row.name,
    category: row.category,
    address: row.address,
    arrivalTime: row.arrival_time,
    departureTime: row.departure_time,
    stayDuration: row.stay_duration ?? '',
    notes: row.notes ?? undefined,
    lat: row.latitude ?? undefined,
    lng: row.longitude ?? undefined,
    transitToNext: row.transit_to_next ?? undefined,
  };
}

export function mapDbTemplateToTemplate(
  row: DbTripTemplateRow,
  stops: TripTemplateStop[]
): TripTemplate {
  return {
    id: row.id,
    ownerId: row.owner_id,
    sourceTripId: row.source_trip_id,
    name: row.name,
    description: row.description,
    destination: row.destination,
    category: row.category,
    mapTheme: row.map_theme,
    baseCurrency: row.base_currency,
    estimatedBudget:
      row.estimated_budget_minor !== null &&
      row.estimated_budget_minor !== undefined
        ? fromMinorUnits(row.estimated_budget_minor, row.base_currency)
        : null,
    durationDays: row.duration_days,
    visibility: row.visibility,
    daysMeta: Array.isArray(row.days_meta) ? row.days_meta : [],
    reusableLogistics: Array.isArray(row.reusable_logistics)
      ? row.reusable_logistics
      : [],
    stops: [...stops].sort(
      (a, b) => a.dayNumber - b.dayNumber || a.order - b.order
    ),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
