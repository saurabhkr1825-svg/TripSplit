import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { User } from '@supabase/supabase-js';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ActivityItem,
  ChecklistItem,
  CurrencyCode,
  Expense,
  ItineraryStop,
  Member,
  NotificationItem,
  Settlement,
  ToastMessage,
  TravelLogistics,
  TravelMode,
  Trip,
  TripInvite,
  TripInvitePreview,
  TripMember,
  TripMemberRole,
  TripMemberStatus,
  TripTemplate,
  TripTemplateDraft,
} from '../types';
import {
  INITIAL_ACTIVITIES,
  INITIAL_EXPENSES,
  INITIAL_MEMBERS,
  INITIAL_NOTIFICATIONS,
  INITIAL_SETTLEMENTS,
  INITIAL_TRIPS,
} from '../data/mockData';
import {
  convertCurrency,
  convertWithRate,
  formatCurrency,
  getExchangeRate,
  rebaseExpenseCurrency,
  rebaseSettlementCurrency,
} from '../utils/currency';
import { generateTripDays } from '../utils/dates';
import { generateSecureInviteCode, getInviteStatus } from '../utils/invites';
import {
  computeRouteLeg,
  estimateStraightLineRoute,
  hasValidCoordinates,
  migrateStopsWithSeedGeo,
  transitSegmentFromRoute,
} from '../utils/geo';
import {
  formatUserFriendlySupabaseError,
  getSupabaseClient,
  getSupabaseConfigStatus,
  isProductionBuild,
  isSupabaseActive,
} from '../lib/supabase';
import {
  AuthResult,
  ensureProfileForUser,
  fetchProfilePreferences,
  signInWithEmail,
  signOutUser,
  signUpWithEmail,
  updateProfilePreferences,
} from '../services/authService';
import {
  acceptTripInviteInDb,
  createTripInDb,
  createTripInviteInDb,
  deleteChecklistInDb,
  deleteLogisticsInDb,
  deleteStopInDb,
  deleteTripInDb,
  fetchTripInvitesFromDb,
  fetchWorkspaceData,
  insertChecklistInDb,
  insertLogisticsInDb,
  insertStopInDb,
  logActivityInDb,
  previewTripInviteFromDb,
  removeTripMemberFromDb,
  revokeTripInviteInDb,
  updateChecklistInDb,
  updateLogisticsInDb,
  updateStopInDb,
  updateTripInDb,
  updateTripMemberRoleInDb,
  updateTripMemberStatusInDb,
} from '../services/tripRepository';
import {
  confirmSettlementInDb,
  createExpenseInDb,
  createSettlementInDb,
  deleteExpenseInDb,
  deleteSettlementInDb,
  updateExpenseBaseSnapshotInDb,
  updateExpenseInDb,
  updateSettlementBaseSnapshotInDb,
} from '../services/expenseRepository';
import { subscribeToWorkspaceRealtime } from '../services/realtimeService';
import {
  importLocalTripsToSupabase,
  MigrationSummary,
  readLocalTripsForMigration,
} from '../services/migrationService';
import {
  createCustomTemplateInDb,
  createTripFromTemplateInDb,
  deleteCustomTemplateInDb,
  fetchCustomTemplatesFromDb,
  updateCustomTemplateInDb,
} from '../services/templateRepository';
import {
  buildTripPayloadFromTemplate,
  UseTemplateTripInput,
  validateTemplateDraft,
} from '../utils/templates';

export type NavSection =
  | 'dashboard'
  | 'trips'
  | 'expenses'
  | 'balances'
  | 'settlement'
  | 'analytics'
  | 'templates'
  | 'stays'
  | 'settings'
  | 'login'
  | 'register'
  | 'auth-callback'
  | 'join'
  | 'not-found';

function navFromPathname(pathname: string): NavSection {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/') return 'dashboard';
  if (clean === '/trips' || clean.startsWith('/trips/')) return 'trips';
  if (clean === '/expenses') return 'expenses';
  if (clean === '/balances') return 'balances';
  if (clean === '/settlement') return 'settlement';
  if (clean === '/analytics') return 'analytics';
  if (clean === '/templates' || clean === '/guides') return 'templates';
  if (clean === '/stays' || clean === '/hotels') return 'stays';
  if (clean === '/settings') return 'settings';
  if (clean === '/login') return 'login';
  if (clean === '/register') return 'register';
  if (clean === '/auth/callback') return 'auth-callback';
  if (clean === '/join' || clean.startsWith('/join/')) return 'join';
  return 'not-found';
}

function tripIdFromPathname(pathname: string): string | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const match = /^\/trips\/([^/]+)$/.exec(clean);
  return match ? decodeURIComponent(match[1]) : null;
}

function pathnameFromNav(nav: NavSection): string {
  switch (nav) {
    case 'dashboard':
      return '/';
    case 'not-found':
      return '/404';
    default:
      return `/${nav}`;
  }
}

function ensureTripMembers(trip: Trip): Trip {
  if (trip.tripMembers && trip.tripMembers.length > 0) {
    return trip;
  }
  const adminId = trip.createdBy ?? trip.memberIds[0] ?? 'm1';
  const memberships: TripMember[] = trip.memberIds.map((memberId) => ({
    id: `tm-${trip.id}-${memberId}`,
    tripId: trip.id,
    memberId,
    role: memberId === adminId ? 'admin' : 'member',
    status: 'active',
    joinedAt: `${trip.startDate}T00:00:00Z`,
    leftAt: null,
  }));
  return {
    ...trip,
    createdBy: adminId,
    tripMembers: memberships,
  };
}

export interface ConfirmState {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'danger' | 'primary';
  onConfirm: () => void;
}

interface AppState {
  isCloudMode: boolean;
  isDemoMode: boolean;
  configError: string | null;
  authLoading: boolean;
  isAuthenticated: boolean;
  dataLoading: boolean;
  workspaceError: string | null;
  hasPendingLocalMigration: boolean;
  currentUserId: string;
  preferredCurrency: CurrencyCode;
  language: string;
  activeNav: NavSection;
  selectedTripId: string | null;
  members: Member[];
  trips: Trip[];
  expenses: Expense[];
  settlements: Settlement[];
  invites: TripInvite[];
  activities: ActivityItem[];
  notifications: NotificationItem[];
  customTemplates: TripTemplate[];
  templatesLoading: boolean;
  templatesError: string | null;
  saveAsTemplateTrip: Trip | null;
  toasts: ToastMessage[];
  isSyncing: boolean;
  quickExpenseModal: {
    open: boolean;
    defaultTripId?: string;
    defaultStopId?: string;
    editingExpense?: Expense | null;
  };
  createTripModalOpen: boolean;
  editingTrip: Trip | null;
  inviteModalTripId: string | null;
  confirmDialog: ConfirmState;
}

interface AppContextValue extends AppState {
  currentUser: Member;
  isCurrentUserTripAdmin: (trip: Trip) => boolean;
  canCurrentUserEditExpense: (trip: Trip, expense: Expense) => boolean;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (
    name: string,
    email: string,
    password: string,
    redirectPath?: string
  ) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  completeAuthSession: (user: User) => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  importLocalTrips: () => Promise<MigrationSummary>;
  setActiveNav: (nav: NavSection) => void;
  openTripWorkspace: (
    tripId: string,
    tab?: 'itinerary' | 'expenses' | 'logistics'
  ) => void;
  closeTripWorkspace: () => void;
  switchCurrentUser: (memberId: string) => void;
  setPreferredCurrency: (currency: CurrencyCode) => void;
  setLanguage: (code: string, label: string) => void;
  openQuickExpense: (opts?: {
    tripId?: string;
    stopId?: string;
    editingExpense?: Expense | null;
  }) => void;
  closeQuickExpense: () => void;
  setCreateTripModalOpen: (open: boolean) => void;
  openTripModal: (trip?: Trip | null) => void;
  closeTripModal: () => void;
  openInviteModal: (tripId: string) => void;
  closeInviteModal: () => void;
  openSaveAsTemplateModal: (trip: Trip) => void;
  closeSaveAsTemplateModal: () => void;
  refreshCustomTemplates: () => Promise<void>;
  saveCustomTemplate: (draft: TripTemplateDraft) => Promise<TripTemplate>;
  updateCustomTemplate: (
    templateId: string,
    draft: TripTemplateDraft
  ) => Promise<TripTemplate>;
  deleteCustomTemplate: (templateId: string) => Promise<void>;
  createTripFromCustomTemplate: (
    template: TripTemplate,
    input: Omit<UseTemplateTripInput, 'currentUserId'>,
    opts?: { openInviteModal?: boolean }
  ) => Promise<string>;
  addOrUpdateExpense: (
    expense: Omit<Expense, 'id' | 'createdAt'>,
    editingId?: string
  ) => Promise<boolean>;
  deleteExpense: (expenseId: string) => void;
  addSettlement: (settlement: Omit<Settlement, 'id'>) => Promise<boolean>;
  confirmSettlement: (settlementId: string) => void;
  deleteSettlement: (settlementId: string) => void;
  addTrip: (trip: Trip, opts?: { openInviteModal?: boolean }) => Promise<boolean>;
  updateTrip: (
    tripId: string,
    updates: Partial<
      Pick<
        Trip,
        | 'title'
        | 'subtitle'
        | 'region'
        | 'mapTheme'
        | 'startDate'
        | 'endDate'
        | 'status'
        | 'baseCurrency'
        | 'budget'
        | 'memberIds'
        | 'accentColor'
      >
    >
  ) => Promise<boolean>;
  archiveTrip: (tripId: string) => void;
  deleteTrip: (tripId: string) => void;
  loadTripInvites: (tripId: string) => Promise<TripInvite[]>;
  createTripInvite: (
    tripId: string,
    opts?: { role?: TripMemberRole; expiresInDays?: number; maxUses?: number | null }
  ) => Promise<TripInvite>;
  revokeTripInvite: (inviteId: string) => Promise<void>;
  previewTripInvite: (code: string) => Promise<TripInvitePreview | null>;
  joinTripByCode: (code: string) => Promise<string>;
  updateTripMemberRole: (
    tripId: string,
    memberId: string,
    role: TripMemberRole
  ) => Promise<void>;
  updateTripMemberStatus: (
    tripId: string,
    memberId: string,
    status: TripMemberStatus
  ) => Promise<void>;
  removeTripMember: (tripId: string, memberId: string) => Promise<void>;
  addItineraryStop: (
    tripId: string,
    stop: Omit<ItineraryStop, 'id' | 'order'>
  ) => Promise<ItineraryStop | null>;
  updateItineraryStop: (
    tripId: string,
    stopId: string,
    updates: Partial<Omit<ItineraryStop, 'id'>>
  ) => Promise<boolean>;
  deleteItineraryStop: (tripId: string, stopId: string) => void;
  moveItineraryStop: (
    tripId: string,
    stopId: string,
    direction: 'up' | 'down'
  ) => void;
  moveStopToDay: (
    tripId: string,
    stopId: string,
    targetDayIndex: number
  ) => void;
  updateStopTravelMode: (
    tripId: string,
    stopId: string,
    mode: TravelMode
  ) => void;
  addLogisticsItem: (
    tripId: string,
    item: Omit<TravelLogistics, 'id'>
  ) => void;
  updateLogisticsItem: (
    tripId: string,
    itemId: string,
    updates: Partial<Omit<TravelLogistics, 'id'>>
  ) => void;
  deleteLogisticsItem: (tripId: string, itemId: string) => void;
  toggleChecklistItem: (tripId: string, itemId: string) => void;
  addChecklistItem: (
    tripId: string,
    label: string,
    group: 'Documents' | 'Packing' | 'Bookings',
    assignedTo?: string
  ) => void;
  deleteChecklistItem: (tripId: string, itemId: string) => void;
  updateChecklistItemAssignee: (
    tripId: string,
    itemId: string,
    assignedTo?: string
  ) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  showConfirm: (opts: Omit<ConfirmState, 'open'>) => void;
  closeConfirm: () => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  triggerSyncPreview: () => void;
  resetDemoData: () => void;
}

const STORAGE_KEY = 'tripsplit_state_v1';

const AppContext = createContext<AppContextValue | null>(null);

interface PersistedPayload {
  currentUserId: string;
  preferredCurrency: CurrencyCode;
  language: string;
  trips: Trip[];
  expenses: Expense[];
  settlements: Settlement[];
  invites: TripInvite[];
  activities: ActivityItem[];
  notifications: NotificationItem[];
  customTemplates: TripTemplate[];
}

function loadPersisted(): Partial<PersistedPayload> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<PersistedPayload>;
    if (Array.isArray(parsed.trips)) {
      const seedStopsByTrip = new Map(
        INITIAL_TRIPS.map((t) => [t.id, t.stops])
      );
      parsed.trips = parsed.trips.map((trip) => {
        const seedStops = seedStopsByTrip.get(trip.id) ?? [];
        return ensureTripMembers({
          ...trip,
          stops: migrateStopsWithSeedGeo(trip.stops ?? [], seedStops),
        });
      });
    }
    return parsed;
  } catch {
    return {};
  }
}

const SEED_TRIPS_WITH_MEMBERS = INITIAL_TRIPS.map(ensureTripMembers);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const isProduction = isProductionBuild();
  const isCloudMode = isSupabaseActive();
  const isDemoMode = !isProduction && !isCloudMode;
  const configStatus = getSupabaseConfigStatus();
  const configError =
    isProduction && !isCloudMode
      ? configStatus.error ??
        'Missing or invalid Supabase configuration. Production builds require VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
      : null;
  const persisted = isDemoMode ? loadPersisted() : {};

  const [authLoading, setAuthLoading] = useState<boolean>(isCloudMode);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [hasPendingLocalMigration, setHasPendingLocalMigration] =
    useState<boolean>(false);

  const [currentUserId, setCurrentUserId] = useState<string>(
    isDemoMode ? persisted.currentUserId ?? 'm1' : ''
  );
  const [preferredCurrency, setPreferredCurrencyState] =
    useState<CurrencyCode>(persisted.preferredCurrency ?? 'USD');
  const [language, setLanguageState] = useState<string>(
    persisted.language ?? 'en'
  );
  const activeNav: NavSection = navFromPathname(location.pathname);
  const selectedTripId: string | null = tripIdFromPathname(location.pathname);

  const [members, setMembers] = useState<Member[]>(
    isDemoMode ? INITIAL_MEMBERS : []
  );
  const [trips, setTrips] = useState<Trip[]>(
    isDemoMode ? persisted.trips ?? SEED_TRIPS_WITH_MEMBERS : []
  );
  const [expenses, setExpenses] = useState<Expense[]>(
    isDemoMode ? persisted.expenses ?? INITIAL_EXPENSES : []
  );
  const [settlements, setSettlements] = useState<Settlement[]>(
    isDemoMode ? persisted.settlements ?? INITIAL_SETTLEMENTS : []
  );
  const [invites, setInvites] = useState<TripInvite[]>(
    isDemoMode ? persisted.invites ?? [] : []
  );
  const [activities, setActivities] = useState<ActivityItem[]>(
    isDemoMode ? persisted.activities ?? INITIAL_ACTIVITIES : []
  );
  const [notifications, setNotifications] = useState<NotificationItem[]>(
    isDemoMode ? persisted.notifications ?? INITIAL_NOTIFICATIONS : []
  );
  const [customTemplates, setCustomTemplates] = useState<TripTemplate[]>(
    isDemoMode ? persisted.customTemplates ?? [] : []
  );
  const [templatesLoading, setTemplatesLoading] = useState<boolean>(false);
  const [templatesError, setTemplatesError] = useState<string | null>(null);
  const [saveAsTemplateTrip, setSaveAsTemplateTrip] = useState<Trip | null>(
    null
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);

  const [quickExpenseModal, setQuickExpenseModal] = useState<
    AppState['quickExpenseModal']
  >({ open: false, editingExpense: null });
  const [createTripModalOpen, setCreateTripModalOpenState] = useState(false);
  const [editingTrip, setEditingTrip] = useState<Trip | null>(null);
  const [inviteModalTripId, setInviteModalTripId] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmState>({
    open: false,
    title: '',
    description: '',
    confirmLabel: 'Confirm',
    onConfirm: () => {},
  });

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      setTimeout(() => {
        dismissToast(id);
      }, 4800);
    },
    [dismissToast]
  );

  const loadCloudWorkspace = useCallback(
    async (userId: string) => {
      setDataLoading(true);
      setWorkspaceError(null);
      try {
        const data = await fetchWorkspaceData(userId);
        setMembers(data.members);
        setTrips(data.trips);
        setExpenses(data.expenses);
        setSettlements(data.settlements);
        setActivities(data.activities);

        setTemplatesLoading(true);
        setTemplatesError(null);
        try {
          const loadedTemplates = await fetchCustomTemplatesFromDb();
          setCustomTemplates(loadedTemplates);
        } catch (tplErr) {
          setTemplatesError(
            tplErr instanceof Error
              ? tplErr.message
              : 'Unable to load custom templates.'
          );
        } finally {
          setTemplatesLoading(false);
        }

        const localBackup = readLocalTripsForMigration();
        const existingTitles = new Set(
          data.trips.map((t) => t.title.trim().toLowerCase())
        );
        const unmigrated =
          localBackup?.trips.filter(
            (t) => !existingTitles.has(t.title.trim().toLowerCase())
          ) ?? [];
        setHasPendingLocalMigration(unmigrated.length > 0);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load your workspace. Please try refreshing.';
        setWorkspaceError(message);
        pushToast({
          type: 'error',
          title: 'Failed to load cloud workspace',
          description: message,
        });
      } finally {
        setDataLoading(false);
      }
    },
    [pushToast]
  );

  const hydratedUserIdRef = useRef<string | null>(null);
  const inFlightHydrationRef = useRef<{
    userId: string | null;
    promise: Promise<void>;
  } | null>(null);
  const unsubscribeRealtimeRef = useRef<(() => void) | null>(null);

  const hydrateUserSession = useCallback(
    async (user: User | null): Promise<void> => {
      if (!user) {
        if (unsubscribeRealtimeRef.current) {
          unsubscribeRealtimeRef.current();
          unsubscribeRealtimeRef.current = null;
        }
        hydratedUserIdRef.current = null;
        inFlightHydrationRef.current = null;
        setAuthUserId(null);
        setCurrentUserId('');
        setPreferredCurrencyState('USD');
        setLanguageState('en');
        setMembers([]);
        setTrips([]);
        setExpenses([]);
        setSettlements([]);
        setInvites([]);
        setActivities([]);
        setNotifications([]);
        setCustomTemplates([]);
        setTemplatesLoading(false);
        setTemplatesError(null);
        setSaveAsTemplateTrip(null);
        setInviteModalTripId(null);
        setEditingTrip(null);
        setCreateTripModalOpenState(false);
        setQuickExpenseModal({ open: false, editingExpense: null });
        setWorkspaceError(null);
        setHasPendingLocalMigration(false);
        setAuthLoading(false);
        return;
      }

      if (inFlightHydrationRef.current?.userId === user.id) {
        await inFlightHydrationRef.current.promise;
        return;
      }

      if (hydratedUserIdRef.current === user.id) {
        setAuthLoading(false);
        return;
      }

      if (unsubscribeRealtimeRef.current) {
        unsubscribeRealtimeRef.current();
        unsubscribeRealtimeRef.current = null;
      }

      hydratedUserIdRef.current = user.id;
      setMembers([]);
      setTrips([]);
      setExpenses([]);
      setSettlements([]);
      setInvites([]);
      setActivities([]);
      setNotifications([]);
      setCustomTemplates([]);
      setTemplatesError(null);
      setSaveAsTemplateTrip(null);
      setInviteModalTripId(null);
      setWorkspaceError(null);

      const task = (async () => {
        try {
          await ensureProfileForUser(user);
          const prefs = await fetchProfilePreferences(user.id);
          if (prefs) {
            setPreferredCurrencyState(prefs.preferredCurrency);
            setLanguageState(prefs.language);
          }
          setAuthUserId(user.id);
          setCurrentUserId(user.id);
          await loadCloudWorkspace(user.id);

          if (hydratedUserIdRef.current === user.id) {
            unsubscribeRealtimeRef.current = subscribeToWorkspaceRealtime(
              user.id,
              () => {
                void loadCloudWorkspace(user.id);
              }
            );
          }
        } catch (err) {
          hydratedUserIdRef.current = null;
          setAuthUserId(null);
          setCurrentUserId('');
          const message =
            err instanceof Error
              ? err.message
              : 'Unable to initialize your profile.';
          setWorkspaceError(message);
          pushToast({
            type: 'error',
            title: 'Profile initialization failed',
            description: message,
          });
        } finally {
          setAuthLoading(false);
        }
      })();

      inFlightHydrationRef.current = { userId: user.id, promise: task };
      try {
        await task;
      } finally {
        if (inFlightHydrationRef.current?.promise === task) {
          inFlightHydrationRef.current = null;
        }
      }
    },
    [loadCloudWorkspace, pushToast]
  );

  // Supabase Auth session restoration & Realtime subscription (single deduplicated lifecycle)
  useEffect(() => {
    if (!isCloudMode) {
      setAuthLoading(false);
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    let active = true;
    let handledInitial = false;

    const { data: authSub } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        if (!active) return;
        handledInitial = true;

        if (event === 'TOKEN_REFRESHED') {
          return;
        }

        if (event === 'SIGNED_OUT' || !session?.user) {
          await hydrateUserSession(null);
          return;
        }

        await hydrateUserSession(session.user);
      }
    );

    // Fallback for test mocks or adapters that do not emit INITIAL_SESSION automatically
    void supabase.auth.getSession().then(async ({ data }) => {
      if (!active || handledInitial) return;
      handledInitial = true;
      await hydrateUserSession(data.session?.user ?? null);
    });

    return () => {
      active = false;
      authSub.subscription.unsubscribe();
      if (unsubscribeRealtimeRef.current) {
        unsubscribeRealtimeRef.current();
        unsubscribeRealtimeRef.current = null;
      }
      hydratedUserIdRef.current = null;
      inFlightHydrationRef.current = null;
    };
  }, [isCloudMode, hydrateUserSession]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // Persist local demo state ONLY when running in non-production local demo mode
  useEffect(() => {
    if (!isDemoMode) return;
    try {
      const payload: PersistedPayload = {
        currentUserId,
        preferredCurrency,
        language,
        trips,
        expenses,
        settlements,
        invites,
        activities,
        notifications,
        customTemplates,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota issues
    }
  }, [
    isDemoMode,
    currentUserId,
    preferredCurrency,
    language,
    trips,
    expenses,
    settlements,
    invites,
    activities,
    notifications,
    customTemplates,
  ]);

  // Keyboard shortcut 'e' for quick expense when not typing in an input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isDemoMode && !authUserId) return;
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isInput) return;

      if (e.key === 'e' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setQuickExpenseModal({
          open: true,
          defaultTripId: selectedTripId ?? trips[0]?.id,
          editingExpense: null,
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDemoMode, authUserId, selectedTripId, trips]);

  const fallbackMember: Member = {
    id: currentUserId,
    name: 'Traveler',
    shortName: 'Traveler',
    email: '',
    avatarColor: '#3B5BDB',
    avatarText: 'TR',
    role: 'Member',
  };

  const currentUser =
    members.find((m) => m.id === currentUserId) ??
    members[0] ??
    fallbackMember;

  const isCurrentUserTripAdmin = useCallback(
    (trip: Trip): boolean => {
      if (trip.tripMembers && trip.tripMembers.length > 0) {
        return trip.tripMembers.some(
          (tm) =>
            tm.memberId === currentUserId &&
            tm.role === 'admin' &&
            tm.status === 'active'
        );
      }
      return trip.createdBy === currentUserId || currentUser.role === 'Organizer';
    },
    [currentUserId, currentUser.role]
  );

  const canCurrentUserEditExpense = useCallback(
    (trip: Trip, expense: Expense): boolean => {
      if (isCurrentUserTripAdmin(trip)) return true;
      if (trip.tripMembers && trip.tripMembers.length > 0) {
        const myMembership = trip.tripMembers.find(
          (tm) => tm.memberId === currentUserId
        );
        if (!myMembership || myMembership.status !== 'active') return false;
      }
      return (
        expense.createdBy === currentUserId || expense.paidById === currentUserId
      );
    },
    [currentUserId, isCurrentUserTripAdmin]
  );

  const signIn = async (email: string, password: string): Promise<AuthResult> => {
    const res = await signInWithEmail(email, password);
    if (!res.error && res.user && res.session) {
      await hydrateUserSession(res.user);
    }
    return res;
  };

  const signUp = async (
    name: string,
    email: string,
    password: string,
    redirectPath?: string
  ): Promise<AuthResult> => {
    const res = await signUpWithEmail(name, email, password, redirectPath);
    if (!res.error && res.user && res.session) {
      await hydrateUserSession(res.user);
    }
    return res;
  };

  const signOut = async (): Promise<void> => {
    const res = await signOutUser();
    if (res.error) {
      pushToast({
        type: 'error',
        title: 'Sign out failed',
        description: res.error,
      });
      return;
    }
    await hydrateUserSession(null);
    navigate('/login');
    pushToast({
      type: 'info',
      title: 'Signed out',
      description: 'Your session has ended.',
    });
  };

  const refreshWorkspace = async (): Promise<void> => {
    if (!isCloudMode || !authUserId) return;
    await loadCloudWorkspace(authUserId);
  };

  const importLocalTrips = async (): Promise<MigrationSummary> => {
    if (!isCloudMode || !authUserId) {
      return {
        importedTrips: 0,
        importedStops: 0,
        importedExpenses: 0,
        errors: ['Sign in to a Supabase account first.'],
      };
    }
    const summary = await importLocalTripsToSupabase(
      authUserId,
      trips.map((t) => t.title)
    );
    await loadCloudWorkspace(authUserId);
    if (summary.importedTrips > 0) {
      pushToast({
        type: 'success',
        title: `Imported ${summary.importedTrips} local trip(s)`,
        description: `${summary.importedStops} stops & ${summary.importedExpenses} expenses synced to Supabase.`,
      });
    }
    return summary;
  };

  const setActiveNav = (nav: NavSection) => {
    const targetPath = pathnameFromNav(nav);
    const preserveAuthSearch =
      (nav === 'login' || nav === 'register') &&
      (location.pathname === '/login' || location.pathname === '/register')
        ? location.search
        : '';
    if (location.pathname !== targetPath) {
      navigate(`${targetPath}${preserveAuthSearch}`);
    }
  };

  const openTripWorkspace = (
    tripId: string,
    tab?: 'itinerary' | 'expenses' | 'logistics'
  ) => {
    const base = `/trips/${encodeURIComponent(tripId)}`;
    const target = tab ? `${base}?tab=${tab}` : base;
    navigate(target);
  };

  const setPreferredCurrency = (currency: CurrencyCode) => {
    setPreferredCurrencyState(currency);
    if (isCloudMode && authUserId) {
      void updateProfilePreferences(authUserId, { preferredCurrency: currency });
    }
  };

  const setLanguage = (code: string, label: string) => {
    setLanguageState(code);
    if (isCloudMode && authUserId) {
      void updateProfilePreferences(authUserId, { language: code });
    }
    pushToast({
      type: 'info',
      title: `Language set to ${label}`,
      description: 'Interface language preference saved.',
    });
  };

  const closeTripWorkspace = () => {
    navigate('/trips');
  };

  const setCreateTripModalOpen = (open: boolean) => {
    setEditingTrip(null);
    setCreateTripModalOpenState(open);
  };

  const openTripModal = (trip?: Trip | null) => {
    setEditingTrip(trip ?? null);
    setCreateTripModalOpenState(true);
  };

  const closeTripModal = () => {
    setCreateTripModalOpenState(false);
    setEditingTrip(null);
  };

  const switchCurrentUser = (memberId: string) => {
    if (!isDemoMode) return;
    setCurrentUserId(memberId);
    const member = members.find((m) => m.id === memberId);
    if (member) {
      pushToast({
        type: 'info',
        title: `Switched view to ${member.name}`,
        description: 'Balances and permissions now reflect this traveler.',
      });
    }
  };

  const openQuickExpense: AppContextValue['openQuickExpense'] = (opts) => {
    setQuickExpenseModal({
      open: true,
      defaultTripId: opts?.tripId ?? selectedTripId ?? trips[0]?.id,
      defaultStopId: opts?.stopId,
      editingExpense: opts?.editingExpense ?? null,
    });
  };

  const closeQuickExpense = () => {
    setQuickExpenseModal({ open: false, editingExpense: null });
  };

  const addOrUpdateExpense: AppContextValue['addOrUpdateExpense'] = async (
    payload,
    editingId
  ) => {
    const trip = trips.find((t) => t.id === payload.tripId);
    const resolvedBaseCurrency =
      payload.baseCurrency ?? trip?.baseCurrency ?? 'USD';
    const resolvedRate =
      payload.exchangeRateToBase && payload.exchangeRateToBase > 0
        ? payload.exchangeRateToBase
        : getExchangeRate(payload.currency, resolvedBaseCurrency);
    const resolvedAmountInBase =
      payload.currency === resolvedBaseCurrency
        ? payload.amount
        : payload.amountInBase > 0 && payload.exchangeRateToBase
        ? payload.amountInBase
        : convertWithRate(payload.amount, resolvedRate, resolvedBaseCurrency);

    const normalizedPayload: Omit<Expense, 'id' | 'createdAt'> = {
      ...payload,
      baseCurrency: resolvedBaseCurrency,
      exchangeRateToBase: resolvedRate,
      amountInBase: resolvedAmountInBase,
      createdBy: payload.createdBy ?? currentUserId,
    };

    if (isCloudMode) {
      if (!authUserId) {
        pushToast({
          type: 'error',
          title: 'Sign in required',
          description: 'Please sign in to save expenses.',
        });
        return false;
      }
      if (editingId) {
        try {
          const saved = await updateExpenseInDb(editingId, normalizedPayload);
          setExpenses((prev) =>
            prev.map((e) => (e.id === editingId ? saved : e))
          );
          pushToast({
            type: 'success',
            title: 'Expense updated',
            description: `${saved.title} (${formatCurrency(
              saved.amount,
              saved.currency
            )})`,
          });
          return true;
        } catch (err) {
          pushToast({
            type: 'error',
            title: 'Failed to update expense',
            description: formatUserFriendlySupabaseError(
              err,
              'Permission denied.'
            ),
          });
          return false;
        }
      } else {
        try {
          const saved = await createExpenseInDb(normalizedPayload, authUserId);
          setExpenses((prev) =>
            prev.some((e) => e.id === saved.id) ? prev : [saved, ...prev]
          );
          try {
            await logActivityInDb(
              normalizedPayload.tripId,
              normalizedPayload.paidById,
              'expense',
              `added "${normalizedPayload.title}"`,
              normalizedPayload.amount,
              normalizedPayload.currency
            );
          } catch {
            // Non-fatal once expense is persisted
          }
          void loadCloudWorkspace(authUserId);
          pushToast({
            type: 'success',
            title: 'Expense added',
            description: `${saved.title} · ${formatCurrency(
              saved.amount,
              saved.currency
            )}`,
          });
          return true;
        } catch (err) {
          pushToast({
            type: 'error',
            title: 'Failed to save expense',
            description: formatUserFriendlySupabaseError(
              err,
              'Error saving expense.'
            ),
          });
          return false;
        }
      }
    }

    if (editingId) {
      setExpenses((prev) =>
        prev.map((e) =>
          e.id === editingId ? { ...e, ...normalizedPayload, id: editingId } : e
        )
      );
      pushToast({
        type: 'success',
        title: 'Expense updated',
        description: `${normalizedPayload.title} (${formatCurrency(
          normalizedPayload.amount,
          normalizedPayload.currency
        )})`,
      });
    } else {
      const newExpense: Expense = {
        ...normalizedPayload,
        id: `exp-${Date.now()}`,
        createdAt: new Date().toISOString(),
      };
      setExpenses((prev) => [newExpense, ...prev]);
      setActivities((prev) => [
        {
          id: `act-${Date.now()}`,
          tripId: normalizedPayload.tripId,
          actorId: normalizedPayload.paidById,
          type: 'expense',
          message: `added "${normalizedPayload.title}"`,
          timestamp: 'Just now',
          amount: normalizedPayload.amount,
          currency: normalizedPayload.currency,
        },
        ...prev,
      ]);
      pushToast({
        type: 'success',
        title: 'Expense added',
        description: `${normalizedPayload.title} · ${formatCurrency(
          normalizedPayload.amount,
          normalizedPayload.currency
        )}`,
      });
    }
    return true;
  };

  const deleteExpense = (expenseId: string) => {
    const target = expenses.find((e) => e.id === expenseId);
    if (!target) return;

    if (isCloudMode && authUserId) {
      void deleteExpenseInDb(expenseId)
        .then(() => {
          setExpenses((prev) => prev.filter((e) => e.id !== expenseId));
          pushToast({
            type: 'info',
            title: 'Expense deleted',
            description: target.title,
          });
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Could not delete expense',
            description: err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      return;
    }

    setExpenses((prev) => prev.filter((e) => e.id !== expenseId));
    pushToast({
      type: 'info',
      title: 'Expense deleted',
      description: target.title,
      undoLabel: 'Undo',
      onUndo: () => {
        setExpenses((prev) => [target, ...prev]);
      },
    });
  };

  const addSettlement: AppContextValue['addSettlement'] = async (payload) => {
    const trip = trips.find((t) => t.id === payload.tripId);
    const resolvedBaseCurrency =
      payload.baseCurrency ?? trip?.baseCurrency ?? payload.currency;
    const resolvedRate =
      payload.exchangeRateToBase && payload.exchangeRateToBase > 0
        ? payload.exchangeRateToBase
        : getExchangeRate(payload.currency, resolvedBaseCurrency);
    const resolvedAmountInBase =
      payload.amountInBase ??
      convertWithRate(payload.amount, resolvedRate, resolvedBaseCurrency);
    const status = payload.status ?? 'confirmed';

    const normalized: Omit<Settlement, 'id'> = {
      ...payload,
      baseCurrency: resolvedBaseCurrency,
      exchangeRateToBase: resolvedRate,
      amountInBase: resolvedAmountInBase,
      status,
      confirmedAt:
        status === 'confirmed'
          ? payload.confirmedAt ?? new Date().toISOString()
          : undefined,
      confirmedById:
        status === 'confirmed'
          ? payload.confirmedById ?? currentUserId
          : undefined,
      createdBy: payload.createdBy ?? currentUserId,
    };

    if (isCloudMode) {
      if (!authUserId) {
        pushToast({
          type: 'error',
          title: 'Sign in required',
          description: 'Please sign in to record settlements.',
        });
        return false;
      }
      const toMember = members.find((m) => m.id === payload.toMemberId);
      try {
        const saved = await createSettlementInDb(normalized, authUserId);
        setSettlements((prev) =>
          prev.some((s) => s.id === saved.id) ? prev : [saved, ...prev]
        );
        try {
          await logActivityInDb(
            payload.tripId,
            payload.fromMemberId,
            'settlement',
            status === 'pending'
              ? `recorded a pending payment of ${formatCurrency(
                  payload.amount,
                  payload.currency
                )} to ${toMember?.shortName ?? 'member'} via ${payload.method}`
              : `settled ${formatCurrency(payload.amount, payload.currency)} with ${
                  toMember?.shortName ?? 'member'
                } via ${payload.method}`,
            payload.amount,
            payload.currency
          );
        } catch {
          // Non-fatal once settlement is persisted
        }
        void loadCloudWorkspace(authUserId);
        pushToast({
          type: status === 'pending' ? 'info' : 'success',
          title:
            status === 'pending'
              ? 'Pending settlement recorded'
              : 'Settlement confirmed',
          description: `${formatCurrency(payload.amount, payload.currency)} via ${
            payload.method
          }`,
        });
        return true;
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Failed to record settlement',
          description: formatUserFriendlySupabaseError(
            err,
            'Unable to record settlement.'
          ),
        });
        return false;
      }
    }

    const newSettlement: Settlement = {
      ...normalized,
      id: `set-${Date.now()}`,
    };
    setSettlements((prev) => [newSettlement, ...prev]);
    const toMember = members.find((m) => m.id === payload.toMemberId);
    setActivities((prev) => [
      {
        id: `act-${Date.now()}`,
        tripId: payload.tripId,
        actorId: payload.fromMemberId,
        type: 'settlement',
        message:
          status === 'pending'
            ? `recorded a pending payment of ${formatCurrency(
                payload.amount,
                payload.currency
              )} to ${toMember?.shortName ?? 'member'} via ${payload.method}`
            : `settled ${formatCurrency(payload.amount, payload.currency)} with ${
                toMember?.shortName ?? 'member'
              } via ${payload.method}`,
        timestamp: 'Just now',
        amount: payload.amount,
        currency: payload.currency,
      },
      ...prev,
    ]);
    pushToast({
      type: status === 'pending' ? 'info' : 'success',
      title:
        status === 'pending'
          ? 'Pending settlement recorded'
          : 'Settlement confirmed',
      description: `${formatCurrency(payload.amount, payload.currency)} via ${
        payload.method
      }`,
    });
    return true;
  };

  const confirmSettlement = (settlementId: string) => {
    const target = settlements.find((s) => s.id === settlementId);
    if (!target || target.status === 'confirmed') return;

    if (isCloudMode && authUserId) {
      void confirmSettlementInDb(settlementId, authUserId)
        .then(async () => {
          setSettlements((prev) =>
            prev.map((s) =>
              s.id === settlementId
                ? {
                    ...s,
                    status: 'confirmed',
                    confirmedAt: new Date().toISOString(),
                    confirmedById: authUserId,
                  }
                : s
            )
          );
          await logActivityInDb(
            target.tripId,
            authUserId,
            'settlement',
            `confirmed ${formatCurrency(target.amount, target.currency)} settlement`,
            target.amount,
            target.currency
          );
          pushToast({
            type: 'success',
            title: 'Settlement confirmed',
            description: `${formatCurrency(
              target.amount,
              target.currency
            )} applied to group balances.`,
          });
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Cannot confirm settlement',
            description: err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      return;
    }

    setSettlements((prev) =>
      prev.map((s) =>
        s.id === settlementId
          ? {
              ...s,
              status: 'confirmed',
              confirmedAt: new Date().toISOString(),
              confirmedById: currentUserId,
            }
          : s
      )
    );
    const fromMember = members.find((m) => m.id === target.fromMemberId);
    const toMember = members.find((m) => m.id === target.toMemberId);
    setActivities((prev) => [
      {
        id: `act-${Date.now()}`,
        tripId: target.tripId,
        actorId: currentUserId,
        type: 'settlement',
        message: `confirmed ${formatCurrency(
          target.amount,
          target.currency
        )} settlement from ${fromMember?.shortName ?? 'member'} to ${
          toMember?.shortName ?? 'member'
        }`,
        timestamp: 'Just now',
        amount: target.amount,
        currency: target.currency,
      },
      ...prev,
    ]);
    pushToast({
      type: 'success',
      title: 'Settlement confirmed',
      description: `${formatCurrency(
        target.amount,
        target.currency
      )} applied to group balances.`,
    });
  };

  const deleteSettlement = (settlementId: string) => {
    const target = settlements.find((s) => s.id === settlementId);
    if (!target) return;

    if (isCloudMode && authUserId) {
      void deleteSettlementInDb(settlementId)
        .then(() => {
          setSettlements((prev) => prev.filter((s) => s.id !== settlementId));
          pushToast({
            type: 'info',
            title: 'Settlement removed',
            description: `${formatCurrency(target.amount, target.currency)} (${
              target.method
            })`,
          });
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Could not remove settlement',
            description: err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      return;
    }

    setSettlements((prev) => prev.filter((s) => s.id !== settlementId));
    pushToast({
      type: 'info',
      title: 'Settlement removed',
      description: `${formatCurrency(target.amount, target.currency)} (${
        target.method
      })`,
      undoLabel: 'Undo',
      onUndo: () => {
        setSettlements((prev) => [target, ...prev]);
      },
    });
  };

  const addTrip: AppContextValue['addTrip'] = async (
    trip,
    opts
  ) => {
    if (isCloudMode) {
      if (!authUserId) {
        pushToast({
          type: 'error',
          title: 'Sign in required',
          description: 'Please sign in to create a trip.',
        });
        return false;
      }
      try {
        const newId = await createTripInDb(trip);
        for (const st of trip.stops) {
          await insertStopInDb(newId, st);
        }
        for (const lg of trip.logistics) {
          await insertLogisticsInDb(newId, lg);
        }
        for (const chk of trip.checklist) {
          await insertChecklistInDb(newId, chk);
        }
        await loadCloudWorkspace(authUserId);
        pushToast({
          type: 'success',
          title: 'Trip created',
          description: `${trip.title} is ready for itinerary planning.`,
        });
        openTripWorkspace(newId);
        if (opts?.openInviteModal) {
          setInviteModalTripId(newId);
        }
        return true;
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Failed to create trip',
          description: formatUserFriendlySupabaseError(
            err,
            'Error creating trip.'
          ),
        });
        return false;
      }
    }

    const hydrated = ensureTripMembers({
      ...trip,
      createdBy: trip.createdBy ?? currentUserId,
    });
    setTrips((prev) => [hydrated, ...prev]);
    setActivities((prev) => [
      {
        id: `act-${Date.now()}`,
        tripId: hydrated.id,
        actorId: currentUserId,
        type: 'itinerary',
        message: `created new trip "${hydrated.title}"`,
        timestamp: 'Just now',
      },
      ...prev,
    ]);
    pushToast({
      type: 'success',
      title: 'Trip created',
      description: `${hydrated.title} is ready for itinerary planning.`,
    });
    openTripWorkspace(hydrated.id);
    if (opts?.openInviteModal) {
      setInviteModalTripId(hydrated.id);
    }
    return true;
  };

  const updateTrip: AppContextValue['updateTrip'] = async (
    tripId,
    updates
  ) => {
    const existing = trips.find((t) => t.id === tripId);
    if (!existing) return false;

    const nextStart = updates.startDate ?? existing.startDate;
    const nextEnd = updates.endDate ?? existing.endDate;
    const datesChanged =
      nextStart !== existing.startDate || nextEnd !== existing.endDate;

    const nextDays = datesChanged
      ? generateTripDays(nextStart, nextEnd, existing.days)
      : existing.days;

    const maxDayIdx = Math.max(0, nextDays.length - 1);
    const nextStops = datesChanged
      ? existing.stops.map((s) =>
          s.dayIndex > maxDayIdx ? { ...s, dayIndex: maxDayIdx } : s
        )
      : existing.stops;

    const nextBaseCurrency = updates.baseCurrency ?? existing.baseCurrency;
    const baseCurrencyChanged = nextBaseCurrency !== existing.baseCurrency;
    const resolvedBudget =
      updates.budget !== undefined
        ? updates.budget
        : baseCurrencyChanged
        ? convertCurrency(
            existing.budget,
            existing.baseCurrency,
            nextBaseCurrency
          )
        : existing.budget;

    const rebasedExpenses = baseCurrencyChanged
      ? expenses
          .filter((e) => e.tripId === tripId)
          .map((e) =>
            rebaseExpenseCurrency(e, existing.baseCurrency, nextBaseCurrency)
          )
      : [];
    const rebasedSettlements = baseCurrencyChanged
      ? settlements
          .filter((s) => s.tripId === tripId)
          .map((s) =>
            rebaseSettlementCurrency(s, existing.baseCurrency, nextBaseCurrency)
          )
      : [];

    if (isCloudMode) {
      if (!authUserId) {
        pushToast({
          type: 'error',
          title: 'Sign in required',
          description: 'Please sign in to update trip settings.',
        });
        return false;
      }
      try {
        await updateTripInDb(tripId, {
          ...updates,
          baseCurrency: nextBaseCurrency,
          budget: resolvedBudget,
          days: nextDays,
        });
        if (baseCurrencyChanged) {
          await Promise.all([
            ...rebasedExpenses.map((e) =>
              updateExpenseBaseSnapshotInDb(e.id, {
                baseCurrency: nextBaseCurrency,
                exchangeRateToBase: e.exchangeRateToBase ?? 1,
                amountInBase: e.amountInBase,
              })
            ),
            ...rebasedSettlements.map((s) =>
              updateSettlementBaseSnapshotInDb(s.id, {
                baseCurrency: nextBaseCurrency,
                exchangeRateToBase: s.exchangeRateToBase ?? 1,
                amountInBase: s.amountInBase ?? s.amount,
              })
            ),
          ]);
        }
        try {
          await logActivityInDb(
            tripId,
            authUserId,
            'itinerary',
            `updated trip details for "${updates.title ?? existing.title}"`
          );
        } catch {
          // Non-fatal once trip is updated
        }
        await loadCloudWorkspace(authUserId);
        pushToast({
          type: 'success',
          title: 'Trip updated',
          description: `${updates.title ?? existing.title} changes saved.`,
        });
        return true;
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Only trip admins can update trip settings',
          description: formatUserFriendlySupabaseError(
            err,
            'Permission denied.'
          ),
        });
        return false;
      }
    }

    setTrips((prev) =>
      prev.map((t) =>
        t.id === tripId
          ? {
              ...t,
              ...updates,
              baseCurrency: nextBaseCurrency,
              budget: resolvedBudget,
              days: nextDays,
              stops: nextStops,
            }
          : t
      )
    );

    if (baseCurrencyChanged) {
      const rebasedExpById = new Map(rebasedExpenses.map((e) => [e.id, e]));
      const rebasedSetById = new Map(rebasedSettlements.map((s) => [s.id, s]));
      setExpenses((prev) =>
        prev.map((e) => rebasedExpById.get(e.id) ?? e)
      );
      setSettlements((prev) =>
        prev.map((s) => rebasedSetById.get(s.id) ?? s)
      );
    }

    setActivities((prev) => [
      {
        id: `act-${Date.now()}`,
        tripId,
        actorId: currentUserId,
        type: 'itinerary',
        message: `updated trip details for "${updates.title ?? existing.title}"`,
        timestamp: 'Just now',
      },
      ...prev,
    ]);
    pushToast({
      type: 'success',
      title: 'Trip updated',
      description: `${updates.title ?? existing.title} changes saved.`,
    });
    return true;
  };

  const archiveTrip = (tripId: string) => {
    const target = trips.find((t) => t.id === tripId);
    if (!target) return;
    const isArchived = target.status === 'archived';
    const nextStatus: Trip['status'] = isArchived ? 'planning' : 'archived';

    if (isCloudMode && authUserId) {
      void updateTripInDb(tripId, {
        status: nextStatus,
        baseCurrency: target.baseCurrency,
      })
        .then(() => {
          setTrips((prev) =>
            prev.map((t) => (t.id === tripId ? { ...t, status: nextStatus } : t))
          );
          pushToast({
            type: 'info',
            title: isArchived ? 'Trip restored' : 'Trip archived',
            description: target.title,
          });
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Only trip admins can archive trips',
            description: err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      return;
    }

    setTrips((prev) =>
      prev.map((t) => (t.id === tripId ? { ...t, status: nextStatus } : t))
    );
    pushToast({
      type: 'info',
      title: isArchived ? 'Trip restored' : 'Trip archived',
      description: target.title,
    });
  };

  const deleteTrip = (tripId: string) => {
    const target = trips.find((t) => t.id === tripId);
    if (!target) return;

    if (isCloudMode && authUserId) {
      void deleteTripInDb(tripId)
        .then(() => {
          setTrips((prev) => prev.filter((t) => t.id !== tripId));
          setExpenses((prev) => prev.filter((e) => e.tripId !== tripId));
          setSettlements((prev) => prev.filter((s) => s.tripId !== tripId));
          if (selectedTripId === tripId) navigate('/trips');
          pushToast({
            type: 'info',
            title: 'Trip deleted',
            description: target.title,
          });
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Only trip admins can delete trips',
            description: err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      return;
    }

    const targetExpenses = expenses.filter((e) => e.tripId === tripId);
    const targetSettlements = settlements.filter((s) => s.tripId === tripId);

    setTrips((prev) => prev.filter((t) => t.id !== tripId));
    setExpenses((prev) => prev.filter((e) => e.tripId !== tripId));
    setSettlements((prev) => prev.filter((s) => s.tripId !== tripId));

    if (selectedTripId === tripId) {
      navigate('/trips');
    }

    pushToast({
      type: 'info',
      title: 'Trip deleted',
      description: target.title,
      undoLabel: 'Undo',
      onUndo: () => {
        setTrips((prev) => [target, ...prev]);
        if (targetExpenses.length > 0) {
          setExpenses((prev) => [...targetExpenses, ...prev]);
        }
        if (targetSettlements.length > 0) {
          setSettlements((prev) => [...targetSettlements, ...prev]);
        }
      },
    });
  };

  const loadTripInvites = async (tripId: string): Promise<TripInvite[]> => {
    if (isCloudMode) {
      const rows = await fetchTripInvitesFromDb(tripId);
      setInvites((prev) => [
        ...prev.filter((i) => i.tripId !== tripId),
        ...rows,
      ]);
      return rows;
    }
    return invites.filter((i) => i.tripId === tripId);
  };

  const createTripInvite: AppContextValue['createTripInvite'] = async (
    tripId,
    opts = {}
  ) => {
    const trip = trips.find((t) => t.id === tripId);
    if (trip && !isCurrentUserTripAdmin(trip)) {
      throw new Error('Only trip admins can generate invitation links');
    }

    if (isCloudMode && authUserId) {
      const created = await createTripInviteInDb(tripId, authUserId, opts);
      setInvites((prev) => [created, ...prev]);
      pushToast({
        type: 'success',
        title: 'Invite link ready',
        description: `Code: ${created.code}`,
      });
      return created;
    }

    const code = generateSecureInviteCode(8);
    const created: TripInvite = {
      id: `inv-${Date.now()}`,
      tripId,
      code,
      role: opts.role ?? 'member',
      createdBy: currentUserId,
      expiresAt: new Date(
        Date.now() + (opts.expiresInDays ?? 7) * 86400000
      ).toISOString(),
      maxUses: opts.maxUses ?? null,
      useCount: 0,
      revokedAt: null,
      createdAt: new Date().toISOString(),
    };
    setInvites((prev) => [created, ...prev]);
    pushToast({
      type: 'success',
      title: 'Invite link ready',
      description: `Code: ${created.code}`,
    });
    return created;
  };

  const revokeTripInvite = async (inviteId: string): Promise<void> => {
    const targetInvite = invites.find((i) => i.id === inviteId);
    if (targetInvite) {
      const trip = trips.find((t) => t.id === targetInvite.tripId);
      if (trip && !isCurrentUserTripAdmin(trip)) {
        throw new Error('Only trip admins can revoke invitations');
      }
    }
    if (isCloudMode) {
      await revokeTripInviteInDb(inviteId);
    }
    setInvites((prev) =>
      prev.map((inv) =>
        inv.id === inviteId
          ? { ...inv, revokedAt: new Date().toISOString() }
          : inv
      )
    );
    pushToast({
      type: 'info',
      title: 'Invite revoked',
    });
  };

  const previewTripInvite = async (
    code: string
  ): Promise<TripInvitePreview | null> => {
    const normalized = code.trim().toUpperCase();
    if (!normalized) {
      return {
        valid: false,
        status: 'invalid',
        alreadyMember: false,
        errorReason: 'Enter an invite code to validate your invitation.',
      };
    }

    if (isCloudMode && authUserId) {
      return previewTripInviteFromDb(normalized);
    }

    const found = invites.find((i) => i.code.toUpperCase() === normalized);
    if (!found) {
      return {
        valid: false,
        status: 'invalid',
        alreadyMember: false,
        errorReason:
          'Invalid invite code. Verify the code with your trip organizer.',
      };
    }

    const trip = trips.find((t) => t.id === found.tripId);
    const inviter = members.find((m) => m.id === found.createdBy);
    const hydrated = trip ? ensureTripMembers(trip) : null;
    const alreadyMember = Boolean(
      hydrated?.tripMembers?.some(
        (tm) => tm.memberId === currentUserId && tm.status === 'active'
      )
    );

    const status = getInviteStatus(found);
    const errorReason =
      status === 'revoked'
        ? 'This invite link has been revoked by a trip organizer.'
        : status === 'expired'
        ? 'This invite link has expired.'
        : status === 'exhausted'
        ? 'This invite link has reached its usage limit.'
        : undefined;

    return {
      valid: status === 'active',
      status,
      tripId: trip?.id,
      tripTitle: trip?.title,
      tripRegion: trip?.region,
      tripStartDate: trip?.startDate,
      tripEndDate: trip?.endDate,
      tripBaseCurrency: trip?.baseCurrency,
      inviterName: inviter?.name ?? 'Trip organizer',
      role: found.role,
      expiresAt: found.expiresAt,
      maxUses: found.maxUses ?? null,
      useCount: found.useCount,
      alreadyMember,
      errorReason,
    };
  };

  const joinTripByCode = async (code: string): Promise<string> => {
    if (isCloudMode && authUserId) {
      const tripId = await acceptTripInviteInDb(code);
      const alreadyActive = trips.some(
        (t) =>
          t.id === tripId &&
          ensureTripMembers(t).tripMembers?.some(
            (tm) => tm.memberId === authUserId && tm.status === 'active'
          )
      );
      await loadCloudWorkspace(authUserId);
      pushToast({
        type: alreadyActive ? 'info' : 'success',
        title: alreadyActive ? 'Already a trip member' : 'Joined trip!',
        description: alreadyActive
          ? 'Opening your existing collaborative workspace.'
          : 'Welcome to the collaborative workspace.',
      });
      return tripId;
    }

    const found = invites.find(
      (i) => i.code.toUpperCase() === code.trim().toUpperCase()
    );
    if (!found) {
      throw new Error('Invalid invite code');
    }
    if (found.revokedAt) {
      throw new Error('This invite link has been revoked');
    }
    if (new Date(found.expiresAt).getTime() <= Date.now()) {
      throw new Error('This invite link has expired');
    }
    if (found.maxUses && found.useCount >= found.maxUses) {
      throw new Error('This invite link has reached its usage limit');
    }

    const targetTrip = trips.find((t) => t.id === found.tripId);
    const alreadyActive = targetTrip
      ? ensureTripMembers(targetTrip).tripMembers?.some(
          (tm) => tm.memberId === currentUserId && tm.status === 'active'
        )
      : false;

    if (alreadyActive) {
      pushToast({
        type: 'info',
        title: 'Already a trip member',
        description: 'Opening your collaborative workspace.',
      });
      return found.tripId;
    }

    const nowIso = new Date().toISOString();
    setTrips((prev) =>
      prev.map((t) => {
        if (t.id !== found.tripId) return t;
        const hydrated = ensureTripMembers(t);
        const existingTm = hydrated.tripMembers?.find(
          (tm) => tm.memberId === currentUserId
        );
        const nextMembers = existingTm
          ? (hydrated.tripMembers ?? []).map((tm) =>
              tm.memberId === currentUserId
                ? { ...tm, status: 'active' as const, leftAt: null, joinedAt: nowIso }
                : tm
            )
          : [
              ...(hydrated.tripMembers ?? []),
              {
                id: `tm-${Date.now()}`,
                tripId: t.id,
                memberId: currentUserId,
                role: found.role,
                status: 'active' as const,
                joinedAt: nowIso,
                leftAt: null,
              },
            ];
        return {
          ...hydrated,
          memberIds: Array.from(new Set([...hydrated.memberIds, currentUserId])),
          tripMembers: nextMembers,
        };
      })
    );
    setInvites((prev) =>
      prev.map((i) =>
        i.id === found.id ? { ...i, useCount: i.useCount + 1 } : i
      )
    );
    pushToast({
      type: 'success',
      title: 'Joined trip!',
    });
    return found.tripId;
  };

  const updateTripMemberRole = async (
    tripId: string,
    memberId: string,
    role: TripMemberRole
  ): Promise<void> => {
    if (isCloudMode) {
      await updateTripMemberRoleInDb(tripId, memberId, role);
    }
    setTrips((prev) =>
      prev.map((t) => {
        if (t.id !== tripId) return t;
        const hydrated = ensureTripMembers(t);
        return {
          ...hydrated,
          tripMembers: (hydrated.tripMembers ?? []).map((tm) =>
            tm.memberId === memberId ? { ...tm, role } : tm
          ),
        };
      })
    );
    pushToast({
      type: 'success',
      title: `Member role updated to ${role}`,
    });
  };

  const updateTripMemberStatus = async (
    tripId: string,
    memberId: string,
    status: TripMemberStatus
  ): Promise<void> => {
    if (isCloudMode) {
      await updateTripMemberStatusInDb(tripId, memberId, status);
    }
    const leftAt = status === 'active' ? null : new Date().toISOString();
    setTrips((prev) =>
      prev.map((t) => {
        if (t.id !== tripId) return t;
        const hydrated = ensureTripMembers(t);
        return {
          ...hydrated,
          tripMembers: (hydrated.tripMembers ?? []).map((tm) =>
            tm.memberId === memberId ? { ...tm, status, leftAt } : tm
          ),
        };
      })
    );
    pushToast({
      type: 'info',
      title: `Member marked as ${status}`,
      description:
        status === 'active'
          ? 'Member can participate in new shared expenses.'
          : 'Excluded from new splits while preserving historical balances.',
    });
  };

  const removeTripMember = async (
    tripId: string,
    memberId: string
  ): Promise<void> => {
    const targetTrip = trips.find((t) => t.id === tripId);
    if (!targetTrip) return;
    if (!isCurrentUserTripAdmin(targetTrip)) {
      throw new Error('Only trip admins can remove members');
    }
    if (targetTrip.createdBy === memberId) {
      throw new Error('Trip creator cannot be removed');
    }

    if (isCloudMode) {
      await removeTripMemberFromDb(tripId, memberId);
    }

    setTrips((prev) =>
      prev.map((t) => {
        if (t.id !== tripId) return t;
        const hydrated = ensureTripMembers(t);
        return {
          ...hydrated,
          memberIds: hydrated.memberIds.filter((id) => id !== memberId),
          tripMembers: (hydrated.tripMembers ?? []).filter(
            (tm) => tm.memberId !== memberId
          ),
        };
      })
    );
    pushToast({
      type: 'info',
      title: 'Member removed from trip',
      description:
        'Historical expense records remain preserved for audit consistency.',
    });
  };

  const refreshDriveLegsAsync = useCallback(
    (tripId: string, stops: ItineraryStop[]) => {
      const ordered = [...stops].sort(
        (a, b) => a.dayIndex - b.dayIndex || a.order - b.order
      );
      for (let idx = 0; idx < ordered.length - 1; idx++) {
        const curr = ordered[idx];
        const next = ordered[idx + 1];
        if (
          curr.transitToNext?.mode === 'drive' &&
          hasValidCoordinates(curr) &&
          hasValidCoordinates(next)
        ) {
          void computeRouteLeg(curr, next, 'drive').then((leg) => {
            if (leg.source !== 'osrm') return;
            const seg = transitSegmentFromRoute(leg, curr.transitToNext?.notes);
            if (isCloudMode) {
              void updateStopInDb(curr.id, { transitToNext: seg }).catch(
                () => {}
              );
            }
            setTrips((prev) =>
              prev.map((t) => {
                if (t.id !== tripId) return t;
                return {
                  ...t,
                  stops: t.stops.map((s) =>
                    s.id !== curr.id || s.transitToNext?.mode !== 'drive'
                      ? s
                      : { ...s, transitToNext: seg }
                  ),
                };
              })
            );
          });
        }
      }
    },
    [isCloudMode]
  );

  const recalculateStopEstimates = (stops: ItineraryStop[]): ItineraryStop[] => {
    const ordered = [...stops].sort(
      (a, b) => a.dayIndex - b.dayIndex || a.order - b.order
    );
    const updatedById = new Map<string, ItineraryStop>();

    for (let idx = 0; idx < ordered.length; idx++) {
      const curr = ordered[idx];
      const next = idx < ordered.length - 1 ? ordered[idx + 1] : undefined;
      if (
        next &&
        curr.transitToNext &&
        hasValidCoordinates(curr) &&
        hasValidCoordinates(next)
      ) {
        const est = estimateStraightLineRoute(
          curr,
          next,
          curr.transitToNext.mode
        );
        updatedById.set(curr.id, {
          ...curr,
          transitToNext: transitSegmentFromRoute(est, curr.transitToNext.notes),
        });
      } else {
        updatedById.set(curr.id, curr);
      }
    }

    return stops.map((s) => updatedById.get(s.id) ?? s);
  };

  const addItineraryStop: AppContextValue['addItineraryStop'] = async (
    tripId,
    stop
  ) => {
    const trip = trips.find((t) => t.id === tripId);
    const dayStops =
      trip?.stops.filter((s) => s.dayIndex === stop.dayIndex) ?? [];
    const newStopDraft: Omit<ItineraryStop, 'id'> = {
      ...stop,
      order: dayStops.length,
    };

    if (isCloudMode) {
      if (!authUserId) {
        pushToast({
          type: 'error',
          title: 'Sign in required',
          description: 'Please sign in to save itinerary stops.',
        });
        return null;
      }
      try {
        const saved = await insertStopInDb(tripId, newStopDraft);
        const nextStopsSnapshot = recalculateStopEstimates([
          ...(trip?.stops ?? []),
          saved,
        ]);
        setTrips((prev) =>
          prev.map((t) => {
            if (t.id !== tripId) return t;
            if (t.stops.some((s) => s.id === saved.id)) return t;
            return {
              ...t,
              stops: recalculateStopEstimates([...t.stops, saved]),
            };
          })
        );
        if (nextStopsSnapshot.length > 0) {
          refreshDriveLegsAsync(tripId, nextStopsSnapshot);
        }
        try {
          await logActivityInDb(
            tripId,
            authUserId,
            'itinerary',
            `added "${stop.title}" to Day ${stop.dayIndex + 1}`
          );
        } catch {
          // Activity logging is non-fatal once the stop is persisted
        }
        pushToast({
          type: 'success',
          title: 'Stop added to itinerary',
          description: stop.title,
        });
        return saved;
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Could not add stop',
          description: err instanceof Error ? err.message : 'Error.',
        });
        return null;
      }
    }

    if (!trip) return null;
    const existingDayStops = trip.stops.filter(
      (s) => s.dayIndex === stop.dayIndex
    );
    const newStop: ItineraryStop = {
      ...stop,
      id: `stop-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      order: existingDayStops.length,
    };
    const nextStopsSnapshot = recalculateStopEstimates([...trip.stops, newStop]);

    setTrips((prev) =>
      prev.map((t) =>
        t.id === tripId ? { ...t, stops: nextStopsSnapshot } : t
      )
    );
    if (nextStopsSnapshot.length > 0) {
      refreshDriveLegsAsync(tripId, nextStopsSnapshot);
    }
    setActivities((prev) => [
      {
        id: `act-${Date.now()}`,
        tripId,
        actorId: currentUserId,
        type: 'itinerary',
        message: `added "${stop.title}" to Day ${stop.dayIndex + 1}`,
        timestamp: 'Just now',
      },
      ...prev,
    ]);
    pushToast({
      type: 'success',
      title: 'Stop added to itinerary',
      description: stop.title,
    });
    return newStop;
  };

  const updateItineraryStop: AppContextValue['updateItineraryStop'] = async (
    tripId,
    stopId,
    updates
  ) => {
    const trip = trips.find((t) => t.id === tripId);
    const current = trip?.stops.find((s) => s.id === stopId);
    if (!trip || !current) return false;

    const targetDay = updates.dayIndex ?? current.dayIndex;
    const dayChanged = targetDay !== current.dayIndex;

    let updatedStops = trip.stops.map((s) => {
      if (s.id !== stopId) return s;
      return {
        ...s,
        ...updates,
        dayIndex: targetDay,
        order: dayChanged
          ? trip.stops.filter(
              (x) => x.dayIndex === targetDay && x.id !== stopId
            ).length
          : updates.order ?? s.order,
      };
    });

    if (dayChanged) {
      const reindexDay = (dayIdx: number, list: ItineraryStop[]) => {
        const ordered = list
          .filter((s) => s.dayIndex === dayIdx)
          .sort((a, b) => a.order - b.order);
        const orderMap = new Map(ordered.map((s, idx) => [s.id, idx]));
        return list.map((s) =>
          s.dayIndex === dayIdx && orderMap.has(s.id)
            ? { ...s, order: orderMap.get(s.id)! }
            : s
        );
      };
      updatedStops = reindexDay(current.dayIndex, updatedStops);
      updatedStops = reindexDay(targetDay, updatedStops);
    }

    const nextStopsSnapshot = recalculateStopEstimates(updatedStops);
    const prevStopById = new Map(trip.stops.map((s) => [s.id, s]));
    const changedStops = nextStopsSnapshot.filter((st) => {
      if (st.id === stopId) return true;
      const prevSt = prevStopById.get(st.id);
      if (!prevSt) return true;
      return (
        prevSt.dayIndex !== st.dayIndex ||
        prevSt.order !== st.order ||
        JSON.stringify(prevSt.transitToNext ?? null) !==
          JSON.stringify(st.transitToNext ?? null)
      );
    });

    if (isCloudMode) {
      if (!authUserId) {
        pushToast({
          type: 'error',
          title: 'Sign in required',
          description: 'Please sign in to update itinerary stops.',
        });
        return false;
      }
      try {
        await Promise.all(changedStops.map((st) => updateStopInDb(st.id, st)));
        setTrips((prev) =>
          prev.map((t) =>
            t.id === tripId ? { ...t, stops: nextStopsSnapshot } : t
          )
        );
        if (nextStopsSnapshot.length > 0) {
          refreshDriveLegsAsync(tripId, nextStopsSnapshot);
        }
        pushToast({
          type: 'success',
          title: 'Itinerary stop updated',
          description: updates.title ?? current.title,
        });
        return true;
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Could not update stop',
          description:
            err instanceof Error ? err.message : 'Permission denied.',
        });
        return false;
      }
    }

    setTrips((prev) =>
      prev.map((t) =>
        t.id === tripId ? { ...t, stops: nextStopsSnapshot } : t
      )
    );

    if (nextStopsSnapshot.length > 0) {
      refreshDriveLegsAsync(tripId, nextStopsSnapshot);
    }

    pushToast({
      type: 'success',
      title: 'Itinerary stop updated',
      description: updates.title,
    });
    return true;
  };

  const moveStopToDay = (
    tripId: string,
    stopId: string,
    targetDayIndex: number
  ) => {
    const trip = trips.find((t) => t.id === tripId);
    const stop = trip?.stops.find((s) => s.id === stopId);
    if (!trip || !stop || stop.dayIndex === targetDayIndex) return;
    if (targetDayIndex < 0 || targetDayIndex >= trip.days.length) return;

    updateItineraryStop(tripId, stopId, { dayIndex: targetDayIndex });
    if (isCloudMode && authUserId) {
      void logActivityInDb(
        tripId,
        authUserId,
        'itinerary',
        `moved "${stop.title}" to Day ${targetDayIndex + 1}`
      );
    } else {
      setActivities((prev) => [
        {
          id: `act-${Date.now()}`,
          tripId,
          actorId: currentUserId,
          type: 'itinerary',
          message: `moved "${stop.title}" to Day ${targetDayIndex + 1}`,
          timestamp: 'Just now',
        },
        ...prev,
      ]);
    }
  };

  const deleteItineraryStop = (tripId: string, stopId: string) => {
    const trip = trips.find((t) => t.id === tripId);
    const removed = trip?.stops.find((s) => s.id === stopId);
    if (!trip || !removed) return;

    const remaining = trip.stops.filter((s) => s.id !== stopId);
    const sameDayOrdered = remaining
      .filter((s) => s.dayIndex === removed.dayIndex)
      .sort((a, b) => a.order - b.order);
    const orderMap = new Map(sameDayOrdered.map((s, idx) => [s.id, idx]));
    const reindexed = remaining.map((s) =>
      orderMap.has(s.id) ? { ...s, order: orderMap.get(s.id)! } : s
    );
    const nextStopsSnapshot = recalculateStopEstimates(reindexed);
    const prevStopById = new Map(trip.stops.map((s) => [s.id, s]));
    const changedRemaining = nextStopsSnapshot.filter((st) => {
      const prevSt = prevStopById.get(st.id);
      if (!prevSt) return false;
      return (
        prevSt.order !== st.order ||
        JSON.stringify(prevSt.transitToNext ?? null) !==
          JSON.stringify(st.transitToNext ?? null)
      );
    });

    if (isCloudMode) {
      void deleteStopInDb(stopId)
        .then(async () => {
          if (changedRemaining.length > 0) {
            await Promise.all(
              changedRemaining.map((st) =>
                updateStopInDb(st.id, {
                  order: st.order,
                  transitToNext: st.transitToNext,
                })
              )
            );
          }
          setTrips((prev) =>
            prev.map((t) =>
              t.id === tripId ? { ...t, stops: nextStopsSnapshot } : t
            )
          );
          if (nextStopsSnapshot.length > 0) {
            refreshDriveLegsAsync(tripId, nextStopsSnapshot);
          }
          pushToast({
            type: 'info',
            title: 'Stop removed',
            description: removed.title,
          });
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Could not delete stop',
            description: err instanceof Error ? err.message : 'Error.',
          });
        });
      return;
    }

    setTrips((prev) =>
      prev.map((t) =>
        t.id === tripId ? { ...t, stops: nextStopsSnapshot } : t
      )
    );
    if (nextStopsSnapshot.length > 0) {
      refreshDriveLegsAsync(tripId, nextStopsSnapshot);
    }
    pushToast({
      type: 'info',
      title: 'Stop removed',
      description: removed.title,
      undoLabel: 'Undo',
      onUndo: () => {
        setTrips((prev) =>
          prev.map((t) =>
            t.id === tripId ? { ...t, stops: [...t.stops, removed] } : t
          )
        );
      },
    });
  };

  const moveItineraryStop = (
    tripId: string,
    stopId: string,
    direction: 'up' | 'down'
  ) => {
    const trip = trips.find((t) => t.id === tripId);
    const target = trip?.stops.find((s) => s.id === stopId);
    if (!trip || !target) return;

    const dayStops = trip.stops
      .filter((s) => s.dayIndex === target.dayIndex)
      .sort((a, b) => a.order - b.order);
    const idx = dayStops.findIndex((s) => s.id === stopId);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= dayStops.length) return;

    const reordered = [...dayStops];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, moved);
    const orderMap = new Map(reordered.map((s, i) => [s.id, i]));

    const nextStopsSnapshot = recalculateStopEstimates(
      trip.stops.map((s) =>
        orderMap.has(s.id) ? { ...s, order: orderMap.get(s.id)! } : s
      )
    );
    const prevStopById = new Map(trip.stops.map((s) => [s.id, s]));
    const changedStops = nextStopsSnapshot.filter((st) => {
      const prevSt = prevStopById.get(st.id);
      if (!prevSt) return true;
      return (
        prevSt.order !== st.order ||
        JSON.stringify(prevSt.transitToNext ?? null) !==
          JSON.stringify(st.transitToNext ?? null)
      );
    });

    if (isCloudMode) {
      void Promise.all(changedStops.map((st) => updateStopInDb(st.id, st)))
        .then(() => {
          setTrips((prev) =>
            prev.map((t) =>
              t.id === tripId ? { ...t, stops: nextStopsSnapshot } : t
            )
          );
          if (nextStopsSnapshot.length > 0) {
            refreshDriveLegsAsync(tripId, nextStopsSnapshot);
          }
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Could not reorder stops',
            description:
              err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      return;
    }

    setTrips((prev) =>
      prev.map((t) =>
        t.id === tripId ? { ...t, stops: nextStopsSnapshot } : t
      )
    );
    if (nextStopsSnapshot.length > 0) {
      refreshDriveLegsAsync(tripId, nextStopsSnapshot);
    }
  };

  const updateStopTravelMode = (
    tripId: string,
    stopId: string,
    mode: TravelMode
  ) => {
    const trip = trips.find((t) => t.id === tripId);
    if (!trip) return;
    const updated = trip.stops.map((s) => {
      if (s.id !== stopId) return s;
      const prevSeg = s.transitToNext ?? {
        mode,
        durationLabel: '~20 min',
        distanceLabel: '~4.2 km',
        isEstimate: true,
        source: 'straight-line' as const,
      };
      return { ...s, transitToNext: { ...prevSeg, mode } };
    });
    const nextStopsSnapshot = recalculateStopEstimates(updated);
    const updatedStop = nextStopsSnapshot.find((s) => s.id === stopId);

    if (isCloudMode) {
      if (!updatedStop) return;
      void updateStopInDb(stopId, {
        transitToNext: updatedStop.transitToNext,
      })
        .then(() => {
          setTrips((prev) =>
            prev.map((t) =>
              t.id === tripId ? { ...t, stops: nextStopsSnapshot } : t
            )
          );
          if (nextStopsSnapshot.length > 0) {
            refreshDriveLegsAsync(tripId, nextStopsSnapshot);
          }
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Could not update travel mode',
            description:
              err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      return;
    }

    setTrips((prev) =>
      prev.map((t) =>
        t.id === tripId ? { ...t, stops: nextStopsSnapshot } : t
      )
    );
    if (nextStopsSnapshot.length > 0) {
      refreshDriveLegsAsync(tripId, nextStopsSnapshot);
    }
  };

  const addLogisticsItem: AppContextValue['addLogisticsItem'] = (
    tripId,
    item
  ) => {
    if (isCloudMode && authUserId) {
      void insertLogisticsInDb(tripId, item)
        .then(async (saved) => {
          setTrips((prev) =>
            prev.map((t) =>
              t.id === tripId ? { ...t, logistics: [...t.logistics, saved] } : t
            )
          );
          await logActivityInDb(
            tripId,
            authUserId,
            'itinerary',
            `added booking "${item.title}"`
          );
          pushToast({
            type: 'success',
            title: 'Booking added',
            description: item.title,
          });
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Failed to add booking',
            description: err instanceof Error ? err.message : 'Error.',
          });
        });
      return;
    }

    const newItem: TravelLogistics = {
      ...item,
      id: `log-${Date.now()}`,
    };
    setTrips((prev) =>
      prev.map((t) =>
        t.id === tripId ? { ...t, logistics: [...t.logistics, newItem] } : t
      )
    );
    setActivities((prev) => [
      {
        id: `act-${Date.now()}`,
        tripId,
        actorId: currentUserId,
        type: 'itinerary',
        message: `added booking "${item.title}"`,
        timestamp: 'Just now',
      },
      ...prev,
    ]);
    pushToast({
      type: 'success',
      title: 'Booking added',
      description: item.title,
    });
  };

  const updateLogisticsItem: AppContextValue['updateLogisticsItem'] = (
    tripId,
    itemId,
    updates
  ) => {
    if (isCloudMode) {
      void updateLogisticsInDb(itemId, updates)
        .then(() => {
          setTrips((prev) =>
            prev.map((t) =>
              t.id === tripId
                ? {
                    ...t,
                    logistics: t.logistics.map((l) =>
                      l.id === itemId ? { ...l, ...updates } : l
                    ),
                  }
                : t
            )
          );
          pushToast({
            type: 'success',
            title: 'Booking updated',
            description: updates.title,
          });
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Could not update booking',
            description:
              err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      return;
    }
    setTrips((prev) =>
      prev.map((t) =>
        t.id === tripId
          ? {
              ...t,
              logistics: t.logistics.map((l) =>
                l.id === itemId ? { ...l, ...updates } : l
              ),
            }
          : t
      )
    );
    pushToast({
      type: 'success',
      title: 'Booking updated',
      description: updates.title,
    });
  };

  const deleteLogisticsItem = (tripId: string, itemId: string) => {
    const trip = trips.find((t) => t.id === tripId);
    const removed = trip?.logistics.find((l) => l.id === itemId);
    if (isCloudMode) {
      void deleteLogisticsInDb(itemId)
        .then(() => {
          setTrips((prev) =>
            prev.map((t) =>
              t.id === tripId
                ? {
                    ...t,
                    logistics: t.logistics.filter((l) => l.id !== itemId),
                  }
                : t
            )
          );
          if (removed) {
            pushToast({
              type: 'info',
              title: 'Booking removed',
              description: removed.title,
            });
          }
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Could not remove booking',
            description:
              err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      return;
    }
    setTrips((prev) =>
      prev.map((t) =>
        t.id === tripId
          ? { ...t, logistics: t.logistics.filter((l) => l.id !== itemId) }
          : t
      )
    );
    if (removed) {
      pushToast({
        type: 'info',
        title: 'Booking removed',
        description: removed.title,
        undoLabel: 'Undo',
        onUndo: () => {
          setTrips((prev) =>
            prev.map((t) =>
              t.id === tripId
                ? { ...t, logistics: [...t.logistics, removed] }
                : t
            )
          );
        },
      });
    }
  };

  const toggleChecklistItem = (tripId: string, itemId: string) => {
    const trip = trips.find((t) => t.id === tripId);
    const current = trip?.checklist.find((c) => c.id === itemId);
    const nextCompleted = current ? !current.completed : true;
    if (isCloudMode) {
      void updateChecklistInDb(itemId, { completed: nextCompleted })
        .then(() => {
          setTrips((prev) =>
            prev.map((t) =>
              t.id !== tripId
                ? t
                : {
                    ...t,
                    checklist: t.checklist.map((item) =>
                      item.id === itemId
                        ? { ...item, completed: nextCompleted }
                        : item
                    ),
                  }
            )
          );
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Could not update checklist',
            description:
              err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      return;
    }
    setTrips((prev) =>
      prev.map((t) => {
        if (t.id !== tripId) return t;
        return {
          ...t,
          checklist: t.checklist.map((item) =>
            item.id === itemId ? { ...item, completed: !item.completed } : item
          ),
        };
      })
    );
  };

  const addChecklistItem = (
    tripId: string,
    label: string,
    group: 'Documents' | 'Packing' | 'Bookings',
    assignedTo?: string
  ) => {
    const payload: Omit<ChecklistItem, 'id'> = {
      label,
      assignedTo: assignedTo ?? currentUserId,
      completed: false,
      group,
    };
    if (isCloudMode) {
      void insertChecklistInDb(tripId, payload)
        .then((saved) => {
          setTrips((prev) =>
            prev.map((t) =>
              t.id === tripId ? { ...t, checklist: [...t.checklist, saved] } : t
            )
          );
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Could not add checklist item',
            description:
              err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      return;
    }
    setTrips((prev) =>
      prev.map((t) => {
        if (t.id !== tripId) return t;
        return {
          ...t,
          checklist: [
            ...t.checklist,
            {
              ...payload,
              id: `chk-${Date.now()}`,
            },
          ],
        };
      })
    );
  };

  const deleteChecklistItem = (tripId: string, itemId: string) => {
    const trip = trips.find((t) => t.id === tripId);
    const removed = trip?.checklist.find((c) => c.id === itemId);
    if (isCloudMode) {
      void deleteChecklistInDb(itemId)
        .then(() => {
          setTrips((prev) =>
            prev.map((t) =>
              t.id === tripId
                ? {
                    ...t,
                    checklist: t.checklist.filter((c) => c.id !== itemId),
                  }
                : t
            )
          );
          if (removed) {
            pushToast({
              type: 'info',
              title: 'Checklist item deleted',
              description: removed.label,
            });
          }
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Could not delete checklist item',
            description:
              err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      return;
    }
    setTrips((prev) =>
      prev.map((t) =>
        t.id === tripId
          ? { ...t, checklist: t.checklist.filter((c) => c.id !== itemId) }
          : t
      )
    );
    if (removed) {
      pushToast({
        type: 'info',
        title: 'Checklist item deleted',
        description: removed.label,
        undoLabel: 'Undo',
        onUndo: () => {
          setTrips((prev) =>
            prev.map((t) =>
              t.id === tripId
                ? { ...t, checklist: [...t.checklist, removed] }
                : t
            )
          );
        },
      });
    }
  };

  const updateChecklistItemAssignee = (
    tripId: string,
    itemId: string,
    assignedTo?: string
  ) => {
    if (isCloudMode) {
      void updateChecklistInDb(itemId, { assignedTo })
        .then(() => {
          setTrips((prev) =>
            prev.map((t) =>
              t.id !== tripId
                ? t
                : {
                    ...t,
                    checklist: t.checklist.map((item) =>
                      item.id === itemId ? { ...item, assignedTo } : item
                    ),
                  }
            )
          );
        })
        .catch((err) => {
          pushToast({
            type: 'error',
            title: 'Could not update assignee',
            description:
              err instanceof Error ? err.message : 'Permission denied.',
          });
        });
      return;
    }
    setTrips((prev) =>
      prev.map((t) => {
        if (t.id !== tripId) return t;
        return {
          ...t,
          checklist: t.checklist.map((item) =>
            item.id === itemId ? { ...item, assignedTo } : item
          ),
        };
      })
    );
  };

  const markNotificationRead = (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
  };

  const markAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const showConfirm = (opts: Omit<ConfirmState, 'open'>) => {
    setConfirmDialog({ ...opts, open: true });
  };

  const closeConfirm = () => {
    setConfirmDialog((prev) => ({ ...prev, open: false }));
  };

  const triggerSyncPreview = () => {
    if (isCloudMode && authUserId) {
      setIsSyncing(true);
      void loadCloudWorkspace(authUserId).finally(() => {
        setIsSyncing(false);
        pushToast({
          type: 'success',
          title: 'Synced with Supabase',
          description: 'All collaborative trips and balances are up to date.',
        });
      });
      return;
    }
    setIsSyncing(true);
    setTimeout(() => {
      setIsSyncing(false);
      pushToast({
        type: 'success',
        title: 'Trips & expenses synced',
        description: 'All collaborative edits are up to date.',
      });
    }, 650);
  };

  const resetDemoData = () => {
    if (!isDemoMode) return;
    localStorage.removeItem(STORAGE_KEY);
    setCurrentUserId('m1');
    setPreferredCurrencyState('USD');
    setTrips(SEED_TRIPS_WITH_MEMBERS);
    setExpenses(INITIAL_EXPENSES);
    setSettlements(INITIAL_SETTLEMENTS);
    setInvites([]);
    setActivities(INITIAL_ACTIVITIES);
    setNotifications(INITIAL_NOTIFICATIONS);
    setCustomTemplates([]);
    navigate('/');
    pushToast({
      type: 'info',
      title: 'Demo workspace restored',
      description: 'All sample trips, routes, and balances have been reset.',
    });
  };

  const refreshCustomTemplates = async (): Promise<void> => {
    if (!isCloudMode || !authUserId) return;
    setTemplatesLoading(true);
    setTemplatesError(null);
    try {
      const loaded = await fetchCustomTemplatesFromDb();
      setCustomTemplates(loaded);
    } catch (err) {
      setTemplatesError(
        err instanceof Error ? err.message : 'Unable to load custom templates.'
      );
    } finally {
      setTemplatesLoading(false);
    }
  };

  const saveCustomTemplate = async (
    draft: TripTemplateDraft
  ): Promise<TripTemplate> => {
    const validationErr = validateTemplateDraft(draft);
    if (validationErr) {
      throw new Error(validationErr);
    }

    if (isCloudMode) {
      if (!authUserId) {
        throw new Error('Sign in required to save custom templates.');
      }
      const created = await createCustomTemplateInDb(authUserId, draft);
      setCustomTemplates((prev) => [created, ...prev]);
      pushToast({
        type: 'success',
        title: 'Template saved',
        description: `"${created.name}" is now available in My Templates.`,
      });
      return created;
    }

    const now = new Date().toISOString();
    const localId = `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const localTemplate: TripTemplate = {
      id: localId,
      ownerId: currentUserId || 'm1',
      sourceTripId: draft.sourceTripId ?? null,
      name: draft.name.trim(),
      description: draft.description.trim(),
      destination: draft.destination.trim(),
      category: draft.category.trim() || 'Custom',
      mapTheme: draft.mapTheme,
      baseCurrency: draft.baseCurrency,
      estimatedBudget: draft.estimatedBudget ?? null,
      durationDays: draft.durationDays,
      visibility: draft.visibility,
      daysMeta: draft.daysMeta,
      reusableLogistics: draft.reusableLogistics,
      stops: draft.stops.map((st, idx) => ({
        ...st,
        id: `tpl-stop-${Date.now()}-${idx}`,
        templateId: localId,
      })),
      createdAt: now,
      updatedAt: now,
    };
    setCustomTemplates((prev) => [localTemplate, ...prev]);
    pushToast({
      type: 'success',
      title: 'Template saved',
      description: `"${localTemplate.name}" saved locally.`,
    });
    return localTemplate;
  };

  const updateCustomTemplate = async (
    templateId: string,
    draft: TripTemplateDraft
  ): Promise<TripTemplate> => {
    const validationErr = validateTemplateDraft(draft);
    if (validationErr) {
      throw new Error(validationErr);
    }

    if (isCloudMode) {
      if (!authUserId) {
        throw new Error('Sign in required to edit templates.');
      }
      const updated = await updateCustomTemplateInDb(templateId, draft);
      setCustomTemplates((prev) =>
        prev.map((t) => (t.id === templateId ? updated : t))
      );
      pushToast({
        type: 'success',
        title: 'Template updated',
        description: updated.name,
      });
      return updated;
    }

    const existing = customTemplates.find((t) => t.id === templateId);
    if (!existing) throw new Error('Template not found.');
    const now = new Date().toISOString();
    const updated: TripTemplate = {
      ...existing,
      name: draft.name.trim(),
      description: draft.description.trim(),
      destination: draft.destination.trim(),
      category: draft.category.trim() || 'Custom',
      mapTheme: draft.mapTheme,
      baseCurrency: draft.baseCurrency,
      estimatedBudget: draft.estimatedBudget ?? null,
      durationDays: draft.durationDays,
      visibility: draft.visibility,
      daysMeta: draft.daysMeta,
      reusableLogistics: draft.reusableLogistics,
      stops: draft.stops.map((st, idx) => ({
        ...st,
        id: `tpl-stop-${Date.now()}-${idx}`,
        templateId,
      })),
      updatedAt: now,
    };
    setCustomTemplates((prev) =>
      prev.map((t) => (t.id === templateId ? updated : t))
    );
    pushToast({
      type: 'success',
      title: 'Template updated',
      description: updated.name,
    });
    return updated;
  };

  const deleteCustomTemplate = async (templateId: string): Promise<void> => {
    const existing = customTemplates.find((t) => t.id === templateId);
    if (isCloudMode) {
      if (!authUserId) {
        throw new Error('Sign in required to delete templates.');
      }
      await deleteCustomTemplateInDb(templateId);
      setCustomTemplates((prev) => prev.filter((t) => t.id !== templateId));
      pushToast({
        type: 'info',
        title: 'Template deleted',
        description: existing?.name,
      });
      return;
    }

    setCustomTemplates((prev) => prev.filter((t) => t.id !== templateId));
    pushToast({
      type: 'info',
      title: 'Template deleted',
      description: existing?.name,
    });
  };

  const createTripFromCustomTemplate: AppContextValue['createTripFromCustomTemplate'] =
    async (template, input, opts) => {
      if (isCloudMode) {
        if (!authUserId) {
          throw new Error('Sign in required to create a trip.');
        }
        const newTripId = await createTripFromTemplateInDb({
          templateId: template.id,
          title: input.title,
          destination: input.destination,
          startDate: input.startDate,
          endDate: input.endDate,
          baseCurrency: input.baseCurrency,
          budget: input.budget,
          mapTheme: template.mapTheme,
        });
        await loadCloudWorkspace(authUserId);
        pushToast({
          type: 'success',
          title: 'Trip created from template',
          description: `${input.title.trim()} is ready with recalculated itinerary dates.`,
        });
        openTripWorkspace(newTripId);
        if (opts?.openInviteModal) {
          setInviteModalTripId(newTripId);
        }
        return newTripId;
      }

      const payload = buildTripPayloadFromTemplate(template, {
        ...input,
        currentUserId: currentUserId || 'm1',
      });
      const hydrated = ensureTripMembers({
        ...payload,
        createdBy: currentUserId || 'm1',
      });
      setTrips((prev) => [hydrated, ...prev]);
      setActivities((prev) => [
        {
          id: `act-${Date.now()}`,
          tripId: hydrated.id,
          actorId: currentUserId || 'm1',
          type: 'itinerary',
          message: `created trip "${hydrated.title}" from template "${template.name}"`,
          timestamp: 'Just now',
        },
        ...prev,
      ]);
      pushToast({
        type: 'success',
        title: 'Trip created from template',
        description: `${hydrated.title} is ready for planning.`,
      });
      openTripWorkspace(hydrated.id);
      if (opts?.openInviteModal) {
        setInviteModalTripId(hydrated.id);
      }
      return hydrated.id;
    };

  const isAuthenticated = isDemoMode ? true : Boolean(authUserId);

  return (
    <AppContext.Provider
      value={{
        isCloudMode,
        isDemoMode,
        configError,
        authLoading,
        isAuthenticated,
        dataLoading,
        workspaceError,
        hasPendingLocalMigration,
        currentUserId,
        currentUser,
        preferredCurrency,
        language,
        activeNav,
        selectedTripId,
        members,
        trips,
        expenses,
        settlements,
        invites,
        activities,
        notifications,
        customTemplates,
        templatesLoading,
        templatesError,
        saveAsTemplateTrip,
        toasts,
        isSyncing,
        quickExpenseModal,
        createTripModalOpen,
        editingTrip,
        inviteModalTripId,
        confirmDialog,
        isCurrentUserTripAdmin,
        canCurrentUserEditExpense,
        signIn,
        signUp,
        signOut,
        completeAuthSession: hydrateUserSession,
        refreshWorkspace,
        importLocalTrips,
        setActiveNav,
        openTripWorkspace,
        closeTripWorkspace,
        switchCurrentUser,
        setPreferredCurrency,
        setLanguage,
        openQuickExpense,
        closeQuickExpense,
        setCreateTripModalOpen,
        openTripModal,
        closeTripModal,
        openInviteModal: (tripId: string) => setInviteModalTripId(tripId),
        closeInviteModal: () => setInviteModalTripId(null),
        openSaveAsTemplateModal: (trip: Trip) => setSaveAsTemplateTrip(trip),
        closeSaveAsTemplateModal: () => setSaveAsTemplateTrip(null),
        refreshCustomTemplates,
        saveCustomTemplate,
        updateCustomTemplate,
        deleteCustomTemplate,
        createTripFromCustomTemplate,
        addOrUpdateExpense,
        deleteExpense,
        addSettlement,
        confirmSettlement,
        deleteSettlement,
        addTrip,
        updateTrip,
        archiveTrip,
        deleteTrip,
        loadTripInvites,
        createTripInvite,
        revokeTripInvite,
        previewTripInvite,
        joinTripByCode,
        updateTripMemberRole,
        updateTripMemberStatus,
        removeTripMember,
        addItineraryStop,
        updateItineraryStop,
        deleteItineraryStop,
        moveItineraryStop,
        moveStopToDay,
        updateStopTravelMode,
        addLogisticsItem,
        updateLogisticsItem,
        deleteLogisticsItem,
        toggleChecklistItem,
        addChecklistItem,
        deleteChecklistItem,
        updateChecklistItemAssignee,
        markNotificationRead,
        markAllNotificationsRead,
        showConfirm,
        closeConfirm,
        pushToast,
        dismissToast,
        triggerSyncPreview,
        resetDemoData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
