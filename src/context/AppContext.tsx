import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ActivityItem,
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
} from '../utils/currency';
import { generateTripDays } from '../utils/dates';
import {
  computeRouteLeg,
  estimateStraightLineRoute,
  hasValidCoordinates,
  migrateStopsWithSeedGeo,
  transitSegmentFromRoute,
} from '../utils/geo';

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

export interface ConfirmState {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'danger' | 'primary';
  onConfirm: () => void;
}

interface AppState {
  currentUserId: string;
  preferredCurrency: CurrencyCode;
  language: string;
  activeNav: NavSection;
  selectedTripId: string | null;
  members: Member[];
  trips: Trip[];
  expenses: Expense[];
  settlements: Settlement[];
  activities: ActivityItem[];
  notifications: NotificationItem[];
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
  confirmDialog: ConfirmState;
}

interface AppContextValue extends AppState {
  currentUser: Member;
  setActiveNav: (nav: NavSection) => void;
  openTripWorkspace: (tripId: string, tab?: 'itinerary' | 'expenses' | 'logistics') => void;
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
  addOrUpdateExpense: (expense: Omit<Expense, 'id' | 'createdAt'>, editingId?: string) => void;
  deleteExpense: (expenseId: string) => void;
  addSettlement: (settlement: Omit<Settlement, 'id'>) => void;
  confirmSettlement: (settlementId: string) => void;
  deleteSettlement: (settlementId: string) => void;
  addTrip: (trip: Trip) => void;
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
  ) => void;
  archiveTrip: (tripId: string) => void;
  deleteTrip: (tripId: string) => void;
  addItineraryStop: (tripId: string, stop: Omit<ItineraryStop, 'id' | 'order'>) => void;
  updateItineraryStop: (
    tripId: string,
    stopId: string,
    updates: Partial<Omit<ItineraryStop, 'id'>>
  ) => void;
  deleteItineraryStop: (tripId: string, stopId: string) => void;
  moveItineraryStop: (tripId: string, stopId: string, direction: 'up' | 'down') => void;
  moveStopToDay: (tripId: string, stopId: string, targetDayIndex: number) => void;
  updateStopTravelMode: (tripId: string, stopId: string, mode: TravelMode) => void;
  addLogisticsItem: (tripId: string, item: Omit<TravelLogistics, 'id'>) => void;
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
  activities: ActivityItem[];
  notifications: NotificationItem[];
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
        return {
          ...trip,
          stops: migrateStopsWithSeedGeo(trip.stops ?? [], seedStops),
        };
      });
    }
    return parsed;
  } catch {
    return {};
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const persisted = loadPersisted();

  const [currentUserId, setCurrentUserId] = useState<string>(
    persisted.currentUserId ?? 'm1'
  );
  const [preferredCurrency, setPreferredCurrency] = useState<CurrencyCode>(
    persisted.preferredCurrency ?? 'USD'
  );
  const [language, setLanguageState] = useState<string>(
    persisted.language ?? 'en'
  );
  const activeNav: NavSection = navFromPathname(location.pathname);
  const selectedTripId: string | null = tripIdFromPathname(location.pathname);
  const [members] = useState<Member[]>(INITIAL_MEMBERS);
  const [trips, setTrips] = useState<Trip[]>(persisted.trips ?? INITIAL_TRIPS);
  const [expenses, setExpenses] = useState<Expense[]>(
    persisted.expenses ?? INITIAL_EXPENSES
  );
  const [settlements, setSettlements] = useState<Settlement[]>(
    persisted.settlements ?? INITIAL_SETTLEMENTS
  );
  const [activities, setActivities] = useState<ActivityItem[]>(
    persisted.activities ?? INITIAL_ACTIVITIES
  );
  const [notifications, setNotifications] = useState<NotificationItem[]>(
    persisted.notifications ?? INITIAL_NOTIFICATIONS
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);

  const [quickExpenseModal, setQuickExpenseModal] = useState<
    AppState['quickExpenseModal']
  >({ open: false, editingExpense: null });
  const [createTripModalOpen, setCreateTripModalOpenState] = useState(false);
  const [editingTrip, setEditingTrip] = useState<Trip | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmState>({
    open: false,
    title: '',
    description: '',
    confirmLabel: 'Confirm',
    onConfirm: () => {},
  });

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    try {
      const payload: PersistedPayload = {
        currentUserId,
        preferredCurrency,
        language,
        trips,
        expenses,
        settlements,
        activities,
        notifications,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota issues
    }
  }, [
    currentUserId,
    preferredCurrency,
    language,
    trips,
    expenses,
    settlements,
    activities,
    notifications,
  ]);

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

  // Keyboard shortcut 'e' for quick expense when not typing in an input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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
  }, [selectedTripId, trips]);

  const currentUser =
    members.find((m) => m.id === currentUserId) ?? members[0];

  const setActiveNav = (nav: NavSection) => {
    const targetPath = pathnameFromNav(nav);
    if (location.pathname !== targetPath) {
      navigate(targetPath);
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

  const setLanguage = (code: string, label: string) => {
    setLanguageState(code);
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
    if (!open) {
      setEditingTrip(null);
    } else {
      setEditingTrip(null);
    }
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

  const addOrUpdateExpense: AppContextValue['addOrUpdateExpense'] = (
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
    };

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
    closeQuickExpense();
  };

  const deleteExpense = (expenseId: string) => {
    const target = expenses.find((e) => e.id === expenseId);
    if (!target) return;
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

  const addSettlement: AppContextValue['addSettlement'] = (payload) => {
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

    const newSettlement: Settlement = {
      ...payload,
      id: `set-${Date.now()}`,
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
  };

  const confirmSettlement = (settlementId: string) => {
    const target = settlements.find((s) => s.id === settlementId);
    if (!target || target.status === 'confirmed') return;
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
      description: `${formatCurrency(target.amount, target.currency)} applied to group balances.`,
    });
  };

  const deleteSettlement = (settlementId: string) => {
    const target = settlements.find((s) => s.id === settlementId);
    if (!target) return;
    setSettlements((prev) => prev.filter((s) => s.id !== settlementId));
    pushToast({
      type: 'info',
      title: 'Settlement removed',
      description: `${formatCurrency(target.amount, target.currency)} (${target.method})`,
      undoLabel: 'Undo',
      onUndo: () => {
        setSettlements((prev) => [target, ...prev]);
      },
    });
  };

  const addTrip = (trip: Trip) => {
    setTrips((prev) => [trip, ...prev]);
    setActivities((prev) => [
      {
        id: `act-${Date.now()}`,
        tripId: trip.id,
        actorId: currentUserId,
        type: 'itinerary',
        message: `created new trip "${trip.title}"`,
        timestamp: 'Just now',
      },
      ...prev,
    ]);
    pushToast({
      type: 'success',
      title: 'Trip created',
      description: `${trip.title} is ready for itinerary planning.`,
    });
    openTripWorkspace(trip.id);
  };

  const updateTrip: AppContextValue['updateTrip'] = (tripId, updates) => {
    const existing = trips.find((t) => t.id === tripId);
    if (!existing) return;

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

    setTrips((prev) =>
      prev.map((t) =>
        t.id === tripId
          ? {
              ...t,
              ...updates,
              days: nextDays,
              stops: nextStops,
            }
          : t
      )
    );

    if (baseCurrencyChanged) {
      setExpenses((prev) =>
        prev.map((e) => {
          if (e.tripId !== tripId) return e;
          const rate =
            e.currency === nextBaseCurrency
              ? 1
              : getExchangeRate(e.currency, nextBaseCurrency);
          return {
            ...e,
            baseCurrency: nextBaseCurrency,
            exchangeRateToBase: rate,
            amountInBase: convertCurrency(e.amount, e.currency, nextBaseCurrency),
          };
        })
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
  };

  const archiveTrip = (tripId: string) => {
    const target = trips.find((t) => t.id === tripId);
    if (!target) return;
    const isArchived = target.status === 'archived';
    const nextStatus: Trip['status'] = isArchived ? 'planning' : 'archived';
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
            setTrips((prev) =>
              prev.map((t) => {
                if (t.id !== tripId) return t;
                return {
                  ...t,
                  stops: t.stops.map((s) => {
                    if (s.id !== curr.id || s.transitToNext?.mode !== 'drive') {
                      return s;
                    }
                    return {
                      ...s,
                      transitToNext: transitSegmentFromRoute(
                        leg,
                        s.transitToNext?.notes
                      ),
                    };
                  }),
                };
              })
            );
          });
        }
      }
    },
    []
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

  const addItineraryStop: AppContextValue['addItineraryStop'] = (tripId, stop) => {
    let nextStopsSnapshot: ItineraryStop[] = [];
    setTrips((prev) =>
      prev.map((trip) => {
        if (trip.id !== tripId) return trip;
        const dayStops = trip.stops.filter((s) => s.dayIndex === stop.dayIndex);
        const newStop: ItineraryStop = {
          ...stop,
          id: `stop-${Date.now()}`,
          order: dayStops.length,
        };
        nextStopsSnapshot = recalculateStopEstimates([...trip.stops, newStop]);
        return { ...trip, stops: nextStopsSnapshot };
      })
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
  };

  const updateItineraryStop: AppContextValue['updateItineraryStop'] = (
    tripId,
    stopId,
    updates
  ) => {
    let nextStopsSnapshot: ItineraryStop[] = [];
    setTrips((prev) =>
      prev.map((trip) => {
        if (trip.id !== tripId) return trip;
        const current = trip.stops.find((s) => s.id === stopId);
        if (!current) return trip;

        const targetDay = updates.dayIndex ?? current.dayIndex;
        const dayChanged = targetDay !== current.dayIndex;

        let updatedStops = trip.stops.map((s) => {
          if (s.id !== stopId) return s;
          return {
            ...s,
            ...updates,
            dayIndex: targetDay,
            order: dayChanged
              ? trip.stops.filter((x) => x.dayIndex === targetDay && x.id !== stopId).length
              : updates.order ?? s.order,
          };
        });

        // Re-index order cleanly on affected days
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

        nextStopsSnapshot = recalculateStopEstimates(updatedStops);
        return { ...trip, stops: nextStopsSnapshot };
      })
    );

    if (nextStopsSnapshot.length > 0) {
      refreshDriveLegsAsync(tripId, nextStopsSnapshot);
    }

    pushToast({
      type: 'success',
      title: 'Itinerary stop updated',
      description: updates.title,
    });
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
  };

  const deleteItineraryStop = (tripId: string, stopId: string) => {
    const trip = trips.find((t) => t.id === tripId);
    const removed = trip?.stops.find((s) => s.id === stopId);
    let nextStopsSnapshot: ItineraryStop[] = [];
    setTrips((prev) =>
      prev.map((t) => {
        if (t.id !== tripId) return t;
        nextStopsSnapshot = recalculateStopEstimates(
          t.stops.filter((s) => s.id !== stopId)
        );
        return { ...t, stops: nextStopsSnapshot };
      })
    );
    if (nextStopsSnapshot.length > 0) {
      refreshDriveLegsAsync(tripId, nextStopsSnapshot);
    }
    if (removed) {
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
    }
  };

  const moveItineraryStop = (
    tripId: string,
    stopId: string,
    direction: 'up' | 'down'
  ) => {
    let nextStopsSnapshot: ItineraryStop[] = [];
    setTrips((prev) =>
      prev.map((t) => {
        if (t.id !== tripId) return t;
        const target = t.stops.find((s) => s.id === stopId);
        if (!target) return t;
        const dayStops = t.stops
          .filter((s) => s.dayIndex === target.dayIndex)
          .sort((a, b) => a.order - b.order);
        const idx = dayStops.findIndex((s) => s.id === stopId);
        const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (swapIdx < 0 || swapIdx >= dayStops.length) return t;

        const reordered = [...dayStops];
        const [moved] = reordered.splice(idx, 1);
        reordered.splice(swapIdx, 0, moved);
        const orderMap = new Map(reordered.map((s, i) => [s.id, i]));

        nextStopsSnapshot = recalculateStopEstimates(
          t.stops.map((s) =>
            orderMap.has(s.id) ? { ...s, order: orderMap.get(s.id)! } : s
          )
        );

        return {
          ...t,
          stops: nextStopsSnapshot,
        };
      })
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
    let nextStopsSnapshot: ItineraryStop[] = [];
    setTrips((prev) =>
      prev.map((t) => {
        if (t.id !== tripId) return t;
        const updated = t.stops.map((s) => {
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
        nextStopsSnapshot = recalculateStopEstimates(updated);
        return { ...t, stops: nextStopsSnapshot };
      })
    );
    if (nextStopsSnapshot.length > 0) {
      refreshDriveLegsAsync(tripId, nextStopsSnapshot);
    }
  };

  const addLogisticsItem: AppContextValue['addLogisticsItem'] = (
    tripId,
    item
  ) => {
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
    setTrips((prev) =>
      prev.map((t) => {
        if (t.id !== tripId) return t;
        return {
          ...t,
          checklist: [
            ...t.checklist,
            {
              id: `chk-${Date.now()}`,
              label,
              assignedTo: assignedTo ?? currentUserId,
              completed: false,
              group,
            },
          ],
        };
      })
    );
  };

  const deleteChecklistItem = (tripId: string, itemId: string) => {
    const trip = trips.find((t) => t.id === tripId);
    const removed = trip?.checklist.find((c) => c.id === itemId);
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
    localStorage.removeItem(STORAGE_KEY);
    setCurrentUserId('m1');
    setPreferredCurrency('USD');
    setTrips(INITIAL_TRIPS);
    setExpenses(INITIAL_EXPENSES);
    setSettlements(INITIAL_SETTLEMENTS);
    setActivities(INITIAL_ACTIVITIES);
    setNotifications(INITIAL_NOTIFICATIONS);
    navigate('/');
    pushToast({
      type: 'info',
      title: 'Demo workspace restored',
      description: 'All sample trips, routes, and balances have been reset.',
    });
  };

  return (
    <AppContext.Provider
      value={{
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
        activities,
        notifications,
        toasts,
        isSyncing,
        quickExpenseModal,
        createTripModalOpen,
        editingTrip,
        confirmDialog,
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
        addOrUpdateExpense,
        deleteExpense,
        addSettlement,
        confirmSettlement,
        deleteSettlement,
        addTrip,
        updateTrip,
        archiveTrip,
        deleteTrip,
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
