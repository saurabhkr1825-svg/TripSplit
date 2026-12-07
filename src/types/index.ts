export type CurrencyCode =
  | 'USD'
  | 'EUR'
  | 'JPY'
  | 'CAD'
  | 'GBP'
  | 'INR'
  | 'AUD'
  | 'CHF'
  | 'SGD'
  | 'THB';

export type SettlementStatus = 'pending' | 'confirmed';

export type TripStatus = 'active' | 'upcoming' | 'planning' | 'settled' | 'archived';

export type TravelMode = 'flight' | 'train' | 'ferry' | 'drive' | 'walk' | 'transit';

export type StopCategory = 'stay' | 'food' | 'sightseeing' | 'transit' | 'activity';

export type ExpenseCategory =
  | 'Accommodation'
  | 'Food & Dining'
  | 'Transport'
  | 'Activities'
  | 'Groceries'
  | 'Other';

export type SplitType = 'equal' | 'exact' | 'percentage' | 'shares';

export type TripMemberRole = 'admin' | 'member';

export type TripMemberStatus = 'active' | 'inactive' | 'departed';

export interface TripMember {
  id: string;
  tripId: string;
  memberId: string;
  role: TripMemberRole;
  status: TripMemberStatus;
  joinedAt: string; // ISO timestamp or YYYY-MM-DD
  leftAt?: string | null; // ISO timestamp or YYYY-MM-DD
}

export type InviteStatus =
  | 'active'
  | 'expired'
  | 'revoked'
  | 'exhausted'
  | 'invalid';

export interface TripInvite {
  id: string;
  tripId: string;
  code: string;
  role: TripMemberRole;
  createdBy: string;
  expiresAt: string;
  maxUses?: number | null;
  useCount: number;
  revokedAt?: string | null;
  createdAt: string;
}

export interface TripInvitePreview {
  valid: boolean;
  status: InviteStatus;
  tripId?: string;
  tripTitle?: string;
  tripRegion?: string;
  tripStartDate?: string;
  tripEndDate?: string;
  tripBaseCurrency?: CurrencyCode;
  inviterName?: string;
  role?: TripMemberRole;
  expiresAt?: string;
  maxUses?: number | null;
  useCount?: number;
  alreadyMember?: boolean;
  errorReason?: string;
}

export interface Member {
  id: string;
  name: string;
  shortName: string;
  email: string;
  avatarColor: string;
  avatarText: string;
  role: 'Organizer' | 'Editor' | 'Member';
}

export interface TransitSegment {
  mode: TravelMode;
  durationLabel: string;
  distanceLabel: string;
  notes?: string;
  isEstimate?: boolean;
  source?: 'osrm' | 'straight-line' | 'manual';
}

export interface ItineraryStop {
  id: string;
  dayIndex: number; // 0-based
  order: number;
  title: string;
  category: StopCategory;
  address: string;
  arrivalTime: string;
  departureTime: string;
  notes?: string;
  confirmationCode?: string;
  /** Geographical WGS84 latitude & longitude */
  lat?: number;
  lng?: number;
  /** Legacy normalized 0-100 coordinates kept optional for backward compatibility */
  mapX?: number;
  mapY?: number;
  transitToNext?: TransitSegment;
}

export interface TravelLogistics {
  id: string;
  type: 'flight' | 'train' | 'ferry' | 'hotel' | 'rental' | 'other';
  direction: 'arrival' | 'departure' | 'stay' | 'transfer';
  title: string;
  provider: string;
  code: string;
  confirmationNumber: string;
  startDateTime: string;
  endDateTime: string;
  origin?: string;
  destination?: string;
  terminalOrPlatform?: string;
  status: 'Confirmed' | 'Pending';
}

export interface ChecklistItem {
  id: string;
  label: string;
  assignedTo?: string;
  completed: boolean;
  group: 'Documents' | 'Packing' | 'Bookings';
}

export interface Trip {
  id: string;
  title: string;
  subtitle: string;
  region: string;
  mapTheme: 'coastal' | 'metro' | 'alpine';
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: TripStatus;
  baseCurrency: CurrencyCode;
  budget: number;
  memberIds: string[];
  tripMembers?: TripMember[];
  createdBy?: string;
  accentColor: string;
  days: {
    date: string;
    label: string;
    summary: string;
  }[];
  stops: ItineraryStop[];
  logistics: TravelLogistics[];
  checklist: ChecklistItem[];
}

export interface ExpenseSplit {
  memberId: string;
  /** Share value in original currency */
  amount: number;
  /** Raw input used for percentage or shares mode */
  rawValue?: number;
}

export interface Expense {
  id: string;
  tripId: string;
  title: string;
  amount: number; // in original currency
  currency: CurrencyCode;
  baseCurrency?: CurrencyCode; // trip base currency at time of entry
  exchangeRateToBase?: number; // snapshot: 1 unit of `currency` = rate units of `baseCurrency`
  amountInBase: number; // normalized to trip base currency (or USD for global view)
  date: string; // YYYY-MM-DD
  category: ExpenseCategory;
  paidById: string;
  splitType: SplitType;
  splits: ExpenseSplit[];
  isFixedCost?: boolean;
  linkedStopId?: string;
  notes?: string;
  createdBy?: string;
  createdAt: string;
}

export interface Settlement {
  id: string;
  tripId: string;
  fromMemberId: string;
  toMemberId: string;
  amount: number; // in settlement currency
  currency: CurrencyCode;
  baseCurrency?: CurrencyCode;
  exchangeRateToBase?: number;
  amountInBase?: number;
  method: 'Bank Transfer' | 'Venmo' | 'Wise' | 'Cash' | 'Card';
  date: string;
  status?: SettlementStatus;
  confirmedAt?: string;
  confirmedById?: string;
  note?: string;
  createdBy?: string;
}

export interface ActivityItem {
  id: string;
  tripId: string;
  actorId: string;
  type: 'expense' | 'itinerary' | 'settlement' | 'member';
  message: string;
  timestamp: string;
  amount?: number;
  currency?: CurrencyCode;
}

export interface NotificationItem {
  id: string;
  title: string;
  description: string;
  timeAgo: string;
  read: boolean;
  tripId?: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'warning' | 'error';
  title: string;
  description?: string;
  undoLabel?: string;
  onUndo?: () => void;
}

export type TemplateVisibility = 'private' | 'public';

export interface TemplateReusableLogisticsItem {
  type: TravelLogistics['type'];
  direction: TravelLogistics['direction'];
  title: string;
  provider: string;
  origin?: string;
  destination?: string;
}

export interface TripTemplateStop {
  id: string;
  templateId: string;
  dayNumber: number; // 1-based
  order: number; // 0-based within day
  name: string;
  category: StopCategory;
  address: string;
  arrivalTime: string;
  departureTime: string;
  stayDuration: string;
  notes?: string;
  lat?: number;
  lng?: number;
  transitToNext?: TransitSegment;
}

export interface TripTemplate {
  id: string;
  ownerId: string;
  sourceTripId?: string | null;
  name: string;
  description: string;
  destination: string;
  category: string;
  mapTheme: Trip['mapTheme'];
  baseCurrency: CurrencyCode;
  estimatedBudget?: number | null;
  durationDays: number;
  visibility: TemplateVisibility;
  daysMeta: { label: string; summary: string }[];
  reusableLogistics: TemplateReusableLogisticsItem[];
  stops: TripTemplateStop[];
  createdAt: string;
  updatedAt: string;
}

export interface TripTemplateDraft {
  sourceTripId?: string | null;
  name: string;
  description: string;
  destination: string;
  category: string;
  mapTheme: Trip['mapTheme'];
  baseCurrency: CurrencyCode;
  estimatedBudget?: number | null;
  durationDays: number;
  visibility: TemplateVisibility;
  daysMeta: { label: string; summary: string }[];
  reusableLogistics: TemplateReusableLogisticsItem[];
  stops: Omit<TripTemplateStop, 'id' | 'templateId'>[];
}
