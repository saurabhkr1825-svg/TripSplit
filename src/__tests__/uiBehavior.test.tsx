// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SupabaseClient } from '@supabase/supabase-js';
import {
  setProductionModeForTesting,
  setSupabaseClientForTesting,
  setSupabaseConfigOverrideForTesting,
} from '../lib/supabase';
import { AppProvider } from '../context/AppContext';
import { AppRoutes } from '../App';
import { SettlementModal } from '../components/expenses/SettlementModal';

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="mock-leaflet-map">{children}</div>
  ),
  TileLayer: () => null,
  Polyline: () => null,
  Marker: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Popup: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  useMap: () => ({
    invalidateSize: vi.fn(),
    fitBounds: vi.fn(),
    setView: vi.fn(),
    panTo: vi.fn(),
    getBounds: () => ({ contains: () => true }),
    getContainer: () => document.createElement('div'),
  }),
  useMapEvents: () => null,
}));

function makeSlowCloudClient(opts: {
  expenseInsertGate?: () => Promise<unknown>;
  settlementInsertGate?: () => Promise<unknown>;
  templateInsertGate?: () => Promise<unknown>;
}) {
  let expenseInserts = 0;
  let settlementInserts = 0;
  let templateInserts = 0;

  const tripRow = {
    id: 'trip-jpy',
    title: 'Tokyo Run',
    subtitle: 'JPY precision',
    region: 'Japan',
    map_theme: 'metro',
    start_date: '2026-11-01',
    end_date: '2026-11-03',
    status: 'active',
    base_currency: 'JPY',
    budget_minor: 50000,
    accent_color: '#3B5BDB',
    created_by: 'u1',
    days: [{ date: '2026-11-01', label: 'Day 1', summary: 'Shinjuku' }],
    created_at: '2026-10-01T00:00:00Z',
  };

  const memberRows = [
    {
      id: 'tm-1',
      trip_id: 'trip-jpy',
      user_id: 'u1',
      role: 'admin',
      status: 'active',
      joined_at: '2026-10-01T00:00:00Z',
      left_at: null,
    },
    {
      id: 'tm-2',
      trip_id: 'trip-jpy',
      user_id: 'u2',
      role: 'member',
      status: 'active',
      joined_at: '2026-10-01T00:00:00Z',
      left_at: null,
    },
  ];

  const profileRows = [
    {
      id: 'u1',
      name: 'Alice Admin',
      short_name: 'Alice',
      email: 'alice@test.dev',
      avatar_color: '#3B5BDB',
      avatar_text: 'AL',
      preferred_currency: 'JPY',
      language: 'en',
    },
    {
      id: 'u2',
      name: 'Bob Member',
      short_name: 'Bob',
      email: 'bob@test.dev',
      avatar_color: '#059669',
      avatar_text: 'BO',
      preferred_currency: 'JPY',
      language: 'en',
    },
  ];

  const expenseRows: Array<Record<string, unknown>> = [
    {
      id: 'e-jpy',
      trip_id: 'trip-jpy',
      title: 'Shinkansen',
      amount_minor: 1000,
      currency: 'JPY',
      base_currency: 'JPY',
      exchange_rate_to_base: 1,
      amount_in_base_minor: 1000,
      expense_date: '2026-11-01',
      category: 'Transport',
      paid_by: 'u1',
      split_type: 'equal',
      is_fixed_cost: false,
      created_by: 'u1',
      created_at: '2026-11-01T10:00:00Z',
      expense_splits: [
        { expense_id: 'e-jpy', member_id: 'u1', amount_minor: 500, raw_value: null },
        { expense_id: 'e-jpy', member_id: 'u2', amount_minor: 500, raw_value: null },
      ],
    },
  ];

  const settlementRows: Array<Record<string, unknown>> = [];

  const session = {
    access_token: 'tok-u1',
    user: { id: 'u1', email: 'alice@test.dev', user_metadata: { name: 'Alice Admin' } },
  };

  const makeBuilder = (table: string) => {
    let op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
    let payload: unknown = null;
    let eqCol = '';
    let eqVal: unknown = undefined;

    const run = async (): Promise<{ data: unknown; error: null }> => {
      if (table === 'profiles' && (op === 'upsert' || op === 'update')) {
        return { data: profileRows[0], error: null };
      }
      if (table === 'profiles' && op === 'select') {
        if (eqCol === 'id') {
          return {
            data: profileRows.find((p) => p.id === eqVal) ?? null,
            error: null,
          };
        }
        return { data: profileRows, error: null };
      }
      if (table === 'trips') return { data: [tripRow], error: null };
      if (table === 'trip_members') return { data: memberRows, error: null };
      if (table === 'expenses' && op === 'insert') {
        expenseInserts += 1;
        if (opts.expenseInsertGate) await opts.expenseInsertGate();
        const item = payload as Record<string, unknown>;
        const created = {
          id: `exp-${expenseInserts}`,
          created_at: new Date().toISOString(),
          ...item,
        };
        expenseRows.unshift({ ...created, expense_splits: [] });
        return { data: created, error: null };
      }
      if (table === 'expense_splits' && op === 'insert') {
        return { data: payload, error: null };
      }
      if (table === 'expenses' && op === 'select') {
        return { data: expenseRows, error: null };
      }
      if (table === 'settlements' && op === 'insert') {
        settlementInserts += 1;
        if (opts.settlementInsertGate) await opts.settlementInsertGate();
        const item = payload as Record<string, unknown>;
        const created = { id: `set-${settlementInserts}`, ...item };
        settlementRows.unshift(created);
        return { data: created, error: null };
      }
      if (table === 'settlements' && op === 'select') {
        return { data: settlementRows, error: null };
      }
      if (table === 'trip_templates' && op === 'insert') {
        templateInserts += 1;
        if (opts.templateInsertGate) await opts.templateInsertGate();
        const item = payload as Record<string, unknown>;
        return {
          data: {
            id: `tpl-${templateInserts}`,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...item,
          },
          error: null,
        };
      }
      return { data: [], error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      insert: (v: unknown) => {
        op = 'insert';
        payload = v;
        return builder;
      },
      upsert: (v: unknown) => {
        op = 'upsert';
        payload = v;
        return builder;
      },
      update: (v: unknown) => {
        op = 'update';
        payload = v;
        return builder;
      },
      delete: () => {
        op = 'delete';
        return builder;
      },
      eq: (col: string, val: unknown) => {
        eqCol = col;
        eqVal = val;
        return builder;
      },
      in: () => builder,
      order: () => builder,
      limit: () => builder,
      single: () => run(),
      maybeSingle: () => run(),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
        run().then(res, rej),
    };
    return builder;
  };

  const client = {
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
    },
    from: (table: string) => makeBuilder(table),
    channel: () => ({
      on() {
        return this;
      },
      subscribe() {
        return this;
      },
    }),
    removeChannel: vi.fn(),
  } as unknown as SupabaseClient;

  return {
    client,
    getCounts: () => ({ expenseInserts, settlementInserts, templateInserts }),
  };
}

describe('UI form validation, duplicate submission guards & mobile navigation', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    setSupabaseClientForTesting(null);
    setSupabaseConfigOverrideForTesting(null);
    setProductionModeForTesting(false);
  });

  afterEach(() => {
    cleanup();
    setSupabaseClientForTesting(null);
    setSupabaseConfigOverrideForTesting(null);
    setProductionModeForTesting(false);
    vi.restoreAllMocks();
  });

  it('opens mobile navigation drawer, navigates via drawer items, and closes on Escape', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    const openDrawerBtn = screen.getByRole('button', { name: 'Open menu' });
    fireEvent.click(openDrawerBtn);

    const drawer = screen.getByRole('dialog', {
      name: 'Mobile navigation drawer',
    });
    expect(drawer).toBeInTheDocument();

    // Press Escape to dismiss mobile drawer cleanly
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      screen.queryByRole('dialog', { name: 'Mobile navigation drawer' })
    ).not.toBeInTheDocument();

    // Reopen drawer and navigate to Analytics -> drawer closes automatically
    fireEvent.click(openDrawerBtn);
    const reopenedDrawer = screen.getByRole('dialog', {
      name: 'Mobile navigation drawer',
    });
    fireEvent.click(within(reopenedDrawer).getByRole('button', { name: 'Analytics' }));
    expect(
      screen.getByRole('heading', { level: 2, name: /Spending & Group Analytics/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('dialog', { name: 'Mobile navigation drawer' })
    ).not.toBeInTheDocument();
  });

  it('validates CreateTripModal fields cleanly before allowing submission', () => {
    render(
      <MemoryRouter initialEntries={['/trips']}>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Create New Trip' }));

    // Empty title validation
    fireEvent.click(screen.getByRole('button', { name: /^Create Trip$/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Please enter a trip name/i);

    // End date before start date validation
    fireEvent.change(screen.getByLabelText(/Trip Title/i), {
      target: { value: 'Date Check Trip' },
    });
    fireEvent.change(screen.getByLabelText(/Start Date/i), {
      target: { value: '2027-05-10' },
    });
    fireEvent.change(screen.getByLabelText(/End Date/i), {
      target: { value: '2027-05-05' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Create Trip$/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /End date cannot be earlier than start date/i
    );
  });

  it('validates QuickExpenseModal split modes and prevents duplicate Cloud submissions', async () => {
    let releaseExpense!: () => void;
    const mock = makeSlowCloudClient({
      expenseInsertGate: () =>
        new Promise<void>((res) => {
          releaseExpense = res;
        }),
    });
    setSupabaseClientForTesting(mock.client);
    setSupabaseConfigOverrideForTesting({
      url: 'https://test.supabase.co',
      anonKey: 'anon-key',
    });

    render(
      <MemoryRouter initialEntries={['/trips/trip-jpy?tab=expenses']}>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: 'Tokyo Run' })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Add Expense/i })[0]);
    const dialog = await screen.findByRole('dialog');

    // 1. Missing description
    fireEvent.click(within(dialog).getByRole('button', { name: /Save Expense/i }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      /Enter an expense description/i
    );

    // 2. Zero / missing amount
    fireEvent.change(within(dialog).getByLabelText(/Description/i), {
      target: { value: 'Ramen Dinner' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Save Expense/i }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      /Enter an amount greater than 0/i
    );

    // 3. Exact split mismatch rejected
    fireEvent.change(within(dialog).getByLabelText(/^Amount/i), {
      target: { value: '1200' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Exact' }));
    fireEvent.change(within(dialog).getByLabelText('Alice Admin split value'), {
      target: { value: '100' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Save Expense/i }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      /Exact amounts must sum/i
    );

    // 4. Percentage mismatch rejected
    fireEvent.click(within(dialog).getByRole('button', { name: '%' }));
    fireEvent.change(within(dialog).getByLabelText('Alice Admin split value'), {
      target: { value: '10' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Save Expense/i }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      /Percentages must sum to 100%/i
    );

    // 5. All-zero shares rejected
    fireEvent.click(within(dialog).getByRole('button', { name: 'Shares' }));
    fireEvent.change(within(dialog).getByLabelText('Alice Admin split value'), {
      target: { value: '0' },
    });
    fireEvent.change(within(dialog).getByLabelText('Bob Member split value'), {
      target: { value: '0' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Save Expense/i }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      /more than 0 shares/i
    );

    // 6. Switch to Equal and double-click Save Expense -> inserts ONCE
    fireEvent.click(within(dialog).getByRole('button', { name: 'Equal' }));
    const saveBtn = within(dialog).getByRole('button', { name: /Save Expense/i });
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mock.getCounts().expenseInserts).toBe(1);
    });
    expect(mock.getCounts().expenseInserts).toBe(1);

    releaseExpense();
    await waitFor(() => {
      expect(screen.getByText('Expense added')).toBeInTheDocument();
    });
  });

  it('prevents SettlementModal double submission, warns on excessive amounts, and formats JPY settlements cleanly', async () => {
    let releaseSettlement!: () => void;
    const mock = makeSlowCloudClient({
      settlementInsertGate: () =>
        new Promise<void>((res) => {
          releaseSettlement = res;
        }),
    });
    setSupabaseClientForTesting(mock.client);
    setSupabaseConfigOverrideForTesting({
      url: 'https://test.supabase.co',
      anonKey: 'anon-key',
    });

    const onClose = vi.fn();

    render(
      <MemoryRouter initialEntries={['/trips/trip-jpy?tab=expenses']}>
        <AppProvider>
          <AppRoutes />
          <SettlementModal
            open={true}
            onClose={onClose}
            tripId="trip-jpy"
            currency="JPY"
            fromMemberId="u2"
            toMemberId="u1"
            suggestedAmount={500}
          />
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Individual Member Balances')).toBeInTheDocument();
    });
    expect(screen.getAllByText(/¥500/).length).toBeGreaterThan(0);

    const dialog = await screen.findByRole('dialog');
    const amtInput = within(dialog).getByLabelText(
      /Settlement Amount \(JPY\)/i
    ) as HTMLInputElement;

    // Excessive amount triggers non-blocking advisory warning
    fireEvent.change(amtInput, { target: { value: '800' } });
    expect(
      within(dialog).getByText(/exceeds the suggested settlement of ¥500/i)
    ).toBeInTheDocument();

    // Zero / invalid disables submission cleanly
    fireEvent.change(amtInput, { target: { value: '0' } });
    const confirmBtn = within(dialog).getByRole('button', {
      name: /Confirm Settlement/i,
    });
    expect(confirmBtn).toBeDisabled();

    // Valid amount + double-click submits only once
    fireEvent.change(amtInput, { target: { value: '500' } });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mock.getCounts().settlementInserts).toBe(1);
    });
    expect(mock.getCounts().settlementInserts).toBe(1);

    releaseSettlement();
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('validates SaveTemplateModal fields and prevents double submission while saving', async () => {
    let releaseTemplate!: () => void;
    const mock = makeSlowCloudClient({
      templateInsertGate: () =>
        new Promise<void>((res) => {
          releaseTemplate = res;
        }),
    });
    setSupabaseClientForTesting(mock.client);
    setSupabaseConfigOverrideForTesting({
      url: 'https://test.supabase.co',
      anonKey: 'anon-key',
    });

    render(
      <MemoryRouter initialEntries={['/templates']}>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    const newTplBtn = await screen.findByRole('button', {
      name: /New Custom Template/i,
    });
    fireEvent.click(newTplBtn);

    const dialog = await screen.findByRole('dialog');

    // Empty name validation
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Template' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      /Template name is required/i
    );

    // Fill name and double-click save -> inserts ONCE
    fireEvent.change(within(dialog).getByLabelText(/Template Name/i), {
      target: { value: 'Kyoto Foodie Circuit' },
    });
    const submitBtn = within(dialog).getByRole('button', {
      name: 'Save Template',
    });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mock.getCounts().templateInserts).toBe(1);
    });
    expect(mock.getCounts().templateInserts).toBe(1);

    releaseTemplate();
    await waitFor(() => {
      expect(screen.getByText('Template saved')).toBeInTheDocument();
    });
  });

  it('renders Trip Workspace tabs, action buttons, day filters, and panels inside bounded wrapping containers without overflow', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/trips/trip-amalfi']}>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    expect(
      screen.getByRole('heading', { level: 2, name: 'Amalfi Coast & Rome' })
    ).toBeInTheDocument();

    const shellRoot = container.firstElementChild as HTMLElement;
    expect(shellRoot.className).toContain('overflow-x-clip');
    expect(shellRoot.className).toContain('max-w-full');

    const mainEl = screen.getByRole('main');
    expect(mainEl.className).toContain('min-w-0');
    expect(mainEl.className).toContain('w-full');

    const navBar = screen.getByTestId('workspace-nav-bar');
    const tabList = screen.getByTestId('workspace-tab-list');
    const itineraryActions = screen.getByTestId('workspace-itinerary-actions');
    const dayFilterList = screen.getByTestId('day-filter-list');

    expect(navBar.className).toContain('min-w-0');
    expect(navBar.className).toContain('max-w-full');

    // Tabs and day pills wrap cleanly inside bounded containers instead of overflowing offscreen
    expect(tabList.className).toContain('flex-wrap');
    expect(tabList.className).toContain('min-w-0');
    expect(tabList.className).toContain('max-w-full');
    expect(tabList.className).not.toContain('overflow-x-auto');

    expect(itineraryActions.className).toContain('flex-wrap');
    expect(itineraryActions.className).toContain('min-w-0');

    expect(dayFilterList.className).toContain('flex-wrap');
    expect(dayFilterList.className).toContain('min-w-0');
    expect(dayFilterList.className).not.toContain('overflow-x-auto');

    const itineraryTab = within(tabList).getByRole('button', {
      name: /Itinerary & Route Map/i,
    });
    const expensesTab = within(tabList).getByRole('button', {
      name: /Expenses & Settlement/i,
    });
    const logisticsTab = within(tabList).getByRole('button', {
      name: /Arrival, Bookings & Checklist/i,
    });
    expect(itineraryTab.className).toContain('max-w-full');
    expect(expensesTab.className).toContain('max-w-full');
    expect(logisticsTab.className).toContain('max-w-full');

    // Overview and itinerary action controls remain accessible
    expect(
      screen.getByRole('button', { name: /Invite Members/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Save as Template/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Edit trip details/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Archive trip/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Delete trip/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Add Trip Expense/i })
    ).toBeInTheDocument();
    expect(
      within(itineraryActions).getByRole('button', { name: /Add Stop on Map/i })
    ).toBeInTheDocument();

    // Expenses & Settlement tab keeps ledger table bounded inside Card
    fireEvent.click(expensesTab);
    expect(screen.getByText(/Individual Member Balances/i)).toBeInTheDocument();
    const ledgerTable = screen.getByRole('table');
    expect(ledgerTable.parentElement?.className).toContain('overflow-x-auto');
    expect(ledgerTable.parentElement?.className).toContain('max-w-full');

    // Logistics tab remains usable with wrapping card actions
    fireEvent.click(logisticsTab);
    expect(
      screen.getByText(/Arrival, Departure & Reservations/i)
    ).toBeInTheDocument();
    expect(
      within(mainEl).getByRole('button', { name: /Add Booking/i })
    ).toBeInTheDocument();

    // Switching back restores Itinerary actions
    fireEvent.click(itineraryTab);
    expect(
      screen.getByTestId('workspace-itinerary-actions')
    ).toBeInTheDocument();
  });
});
