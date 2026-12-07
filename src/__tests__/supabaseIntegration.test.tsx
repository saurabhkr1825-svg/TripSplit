// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SupabaseClient } from '@supabase/supabase-js';
import { setSupabaseClientForTesting } from '../lib/supabase';
import { AppProvider } from '../context/AppContext';
import { AppRoutes } from '../App';
import {
  acceptTripInviteInDb,
  createTripInDb,
  createTripInviteInDb,
  deleteTripInDb,
  fetchWorkspaceData,
  revokeTripInviteInDb,
  updateTripInDb,
  updateTripMemberStatusInDb,
} from '../services/tripRepository';
import {
  confirmSettlementInDb,
  createExpenseInDb,
  createSettlementInDb,
  deleteExpenseInDb,
  deleteSettlementInDb,
} from '../services/expenseRepository';
import { subscribeToWorkspaceRealtime } from '../services/realtimeService';
import { importLocalTripsToSupabase } from '../services/migrationService';
import { calculateMemberBalances } from '../utils/settlements';

interface MockUserRecord {
  id: string;
  email: string;
  password: string;
  name: string;
}

class MockSupabaseHarness {
  users: Map<string, MockUserRecord> = new Map();
  currentSessionUserId: string | null = null;
  authListeners: Set<(event: string, session: unknown) => void> = new Set();
  realtimeHandlers: Array<{ table: string; cb: () => void }> = [];
  idCounter = 1;

  db: Record<string, Array<Record<string, unknown>>> = {
    profiles: [],
    trips: [],
    trip_members: [],
    trip_invites: [],
    itinerary_stops: [],
    travel_logistics: [],
    checklist_items: [],
    expenses: [],
    expense_splits: [],
    settlements: [],
    activity_logs: [],
  };

  nextId(prefix: string): string {
    this.idCounter += 1;
    return `${prefix}-${this.idCounter}`;
  }

  seedUser(user: MockUserRecord) {
    this.users.set(user.id, user);
    if (!this.db.profiles.some((p) => p.id === user.id)) {
      const parts = user.name.split(/\s+/);
      this.db.profiles.push({
        id: user.id,
        name: user.name,
        short_name: parts[0] || 'User',
        email: user.email,
        avatar_color: '#3B5BDB',
        avatar_text: (user.name.slice(0, 2) || 'US').toUpperCase(),
        preferred_currency: 'USD',
        language: 'en',
        created_at: '2026-06-01T00:00:00Z',
        updated_at: '2026-06-01T00:00:00Z',
      });
    }
  }

  setSession(userId: string | null) {
    this.currentSessionUserId = userId;
    const session = this.buildSession();
    this.authListeners.forEach((cb) =>
      cb(userId ? 'SIGNED_IN' : 'SIGNED_OUT', session)
    );
  }

  buildSession() {
    if (!this.currentSessionUserId) return null;
    const u = this.users.get(this.currentSessionUserId);
    if (!u) return null;
    return {
      access_token: `token-${u.id}`,
      user: {
        id: u.id,
        email: u.email,
        user_metadata: { name: u.name },
      },
    };
  }

  isMember(tripId: string, uid: string | null): boolean {
    if (!uid) return false;
    return this.db.trip_members.some(
      (tm) => tm.trip_id === tripId && tm.user_id === uid
    );
  }

  isActiveMember(tripId: string, uid: string | null): boolean {
    if (!uid) return false;
    return this.db.trip_members.some(
      (tm) =>
        tm.trip_id === tripId && tm.user_id === uid && tm.status === 'active'
    );
  }

  isAdmin(tripId: string, uid: string | null): boolean {
    if (!uid) return false;
    return this.db.trip_members.some(
      (tm) =>
        tm.trip_id === tripId &&
        tm.user_id === uid &&
        tm.role === 'admin' &&
        tm.status === 'active'
    );
  }

  emitRealtimeChange(table: string) {
    for (const h of this.realtimeHandlers) {
      if (h.table === table) {
        h.cb();
      }
    }
  }

  createClient(): SupabaseClient {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;

    const makeQueryBuilder = (table: string) => {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
      let payload: unknown = null;
      let orderBy: { col: string; asc: boolean } | null = null;
      let maxLimit: number | null = null;
      let singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

      const applyFilters = (rows: Array<Record<string, unknown>>) =>
        rows.filter((r) => filters.every((fn) => fn(r)));

      const canSelectRow = (row: Record<string, unknown>, uid: string | null): boolean => {
        if (!uid) return false;
        if (table === 'profiles') {
          if (row.id === uid) return true;
          const myTripIds = new Set(
            self.db.trip_members
              .filter((tm) => tm.user_id === uid)
              .map((tm) => String(tm.trip_id))
          );
          return self.db.trip_members.some(
            (tm) => tm.user_id === row.id && myTripIds.has(String(tm.trip_id))
          );
        }
        if (table === 'trips') return self.isMember(String(row.id), uid);
        if (table === 'trip_invites') return self.isAdmin(String(row.trip_id), uid);
        if (table === 'expense_splits') {
          const exp = self.db.expenses.find((e) => e.id === row.expense_id);
          return exp ? self.isMember(String(exp.trip_id), uid) : false;
        }
        return self.isMember(String(row.trip_id), uid);
      };

      const execute = async (): Promise<{ data: unknown; error: { message: string } | null }> => {
        const uid = self.currentSessionUserId;
        if (!uid) {
          return { data: null, error: { message: 'Not authenticated (RLS)' } };
        }

        if (op === 'select') {
          let rows: Array<Record<string, unknown>> = self.db[table]
            .filter((r) => canSelectRow(r, uid))
            .map((r): Record<string, unknown> => {
              if (table === 'expenses') {
                return {
                  ...r,
                  expense_splits: self.db.expense_splits.filter(
                    (s) => s.expense_id === r.id
                  ),
                };
              }
              return { ...r };
            });

          rows = applyFilters(rows);
          if (orderBy) {
            const { col, asc } = orderBy;
            rows.sort((a, b) => {
              const av = String(a[col] ?? '');
              const bv = String(b[col] ?? '');
              return asc ? av.localeCompare(bv) : bv.localeCompare(av);
            });
          }
          if (maxLimit !== null) {
            rows = rows.slice(0, maxLimit);
          }

          if (singleMode === 'single') {
            if (rows.length === 0) {
              return { data: null, error: { message: 'Row not found' } };
            }
            return { data: rows[0], error: null };
          }
          if (singleMode === 'maybeSingle') {
            return { data: rows[0] ?? null, error: null };
          }
          return { data: rows, error: null };
        }

        if (op === 'insert' || op === 'upsert') {
          const items = Array.isArray(payload)
            ? (payload as Array<Record<string, unknown>>)
            : [payload as Record<string, unknown>];
          const inserted: Array<Record<string, unknown>> = [];

          for (const item of items) {
            // RLS write checks
            if (table === 'trip_invites' && !self.isAdmin(String(item.trip_id), uid)) {
              return { data: null, error: { message: 'RLS violation: admin role required for trip_invites' } };
            }
            if (
              ['itinerary_stops', 'travel_logistics', 'checklist_items', 'expenses', 'settlements', 'activity_logs'].includes(
                table
              ) &&
              !self.isActiveMember(String(item.trip_id), uid)
            ) {
              return { data: null, error: { message: `RLS violation: active trip membership required on ${table}` } };
            }
            if (table === 'expense_splits') {
              const exp = self.db.expenses.find((e) => e.id === item.expense_id);
              if (
                !exp ||
                (!self.isAdmin(String(exp.trip_id), uid) &&
                  exp.created_by !== uid &&
                  exp.paid_by !== uid)
              ) {
                return { data: null, error: { message: 'RLS violation on expense_splits' } };
              }
            }

            if (op === 'upsert' && table === 'profiles') {
              const idx = self.db.profiles.findIndex((p) => p.id === item.id);
              if (idx >= 0) {
                self.db.profiles[idx] = { ...self.db.profiles[idx], ...item };
                inserted.push(self.db.profiles[idx]);
                continue;
              }
            }

            const row: Record<string, unknown> = {
              id: item.id ?? self.nextId(table),
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              ...item,
            };
            if (table === 'trip_invites' && row.uses_count === undefined) {
              row.uses_count = 0;
              row.revoked_at = null;
            }
            self.db[table].push(row);
            inserted.push(row);
          }

          if (singleMode === 'single' || singleMode === 'maybeSingle') {
            return { data: inserted[0] ?? null, error: null };
          }
          return { data: inserted, error: null };
        }

        if (op === 'update') {
          const matched = applyFilters(self.db[table]);
          for (const row of matched) {
            if (table === 'trips' && !self.isAdmin(String(row.id), uid)) {
              return { data: null, error: { message: 'RLS violation: only trip admins can update trips' } };
            }
            if (
              (table === 'trip_members' || table === 'trip_invites') &&
              !self.isAdmin(String(row.trip_id), uid)
            ) {
              return { data: null, error: { message: `RLS violation: only trip admins can update ${table}` } };
            }
            if (
              table === 'expenses' &&
              !self.isAdmin(String(row.trip_id), uid) &&
              row.created_by !== uid &&
              row.paid_by !== uid
            ) {
              return { data: null, error: { message: 'RLS violation: only expense creator, payer, or admin can update expense' } };
            }
            Object.assign(row, payload as Record<string, unknown>, {
              updated_at: new Date().toISOString(),
            });
          }
          if (matched.length === 0) {
            return { data: singleMode === 'single' ? null : [], error: singleMode === 'single' ? { message: 'Not found' } : null };
          }
          return {
            data: singleMode === 'single' || singleMode === 'maybeSingle' ? matched[0] : matched,
            error: null,
          };
        }

        if (op === 'delete') {
          const toDelete = applyFilters(self.db[table]);
          for (const row of toDelete) {
            if (table === 'trips' && !self.isAdmin(String(row.id), uid)) {
              return { data: null, error: { message: 'RLS violation: only trip admins can delete trips' } };
            }
            if (
              table === 'expenses' &&
              !self.isAdmin(String(row.trip_id), uid) &&
              row.created_by !== uid &&
              row.paid_by !== uid
            ) {
              return { data: null, error: { message: 'RLS violation: cannot delete another member expense' } };
            }
            if (
              table === 'settlements' &&
              !self.isAdmin(String(row.trip_id), uid) &&
              row.created_by !== uid &&
              row.from_member_id !== uid &&
              row.to_member_id !== uid
            ) {
              return { data: null, error: { message: 'RLS violation: cannot delete settlement' } };
            }
          }
          const deleteIds = new Set(toDelete.map((r) => r.id));
          self.db[table] = self.db[table].filter((r) => !deleteIds.has(r.id));
          if (table === 'expenses') {
            self.db.expense_splits = self.db.expense_splits.filter(
              (s) => !deleteIds.has(s.expense_id)
            );
          }
          return { data: toDelete, error: null };
        }

        return { data: null, error: null };
      };

      const builder: Record<string, unknown> = {
        select: () => builder,
        insert: (val: unknown) => {
          op = 'insert';
          payload = val;
          return builder;
        },
        upsert: (val: unknown) => {
          op = 'upsert';
          payload = val;
          return builder;
        },
        update: (val: unknown) => {
          op = 'update';
          payload = val;
          return builder;
        },
        delete: () => {
          op = 'delete';
          return builder;
        },
        eq: (col: string, val: unknown) => {
          filters.push((row) => row[col] === val);
          return builder;
        },
        in: (col: string, vals: unknown[]) => {
          filters.push((row) => vals.includes(row[col]));
          return builder;
        },
        order: (col: string, opts?: { ascending?: boolean }) => {
          orderBy = { col, asc: opts?.ascending !== false };
          return builder;
        },
        limit: (n: number) => {
          maxLimit = n;
          return builder;
        },
        single: () => {
          singleMode = 'single';
          return execute();
        },
        maybeSingle: () => {
          singleMode = 'maybeSingle';
          return execute();
        },
        then: (
          resolve: (val: unknown) => unknown,
          reject?: (err: unknown) => unknown
        ) => execute().then(resolve, reject),
      };

      return builder;
    };

    const client = {
      auth: {
        getSession: async () => ({
          data: { session: self.buildSession() },
          error: null,
        }),
        onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
          self.authListeners.add(cb);
          return {
            data: {
              subscription: {
                unsubscribe: () => self.authListeners.delete(cb),
              },
            },
          };
        },
        signUp: async ({
          email,
          password,
          options,
        }: {
          email: string;
          password: string;
          options?: { data?: { name?: string } };
        }) => {
          const cleanEmail = email.trim().toLowerCase();
          if (cleanEmail.includes('confirm-required')) {
            const id = self.nextId('user');
            const name = options?.data?.name || 'Pending User';
            self.seedUser({ id, email: cleanEmail, password, name });
            return {
              data: { user: { id, email: cleanEmail, user_metadata: { name } }, session: null },
              error: null,
            };
          }
          const existing = Array.from(self.users.values()).find(
            (u) => u.email.toLowerCase() === cleanEmail
          );
          if (existing) {
            return { data: { user: null, session: null }, error: { message: 'User already registered' } };
          }
          const id = self.nextId('user');
          const name = options?.data?.name || cleanEmail.split('@')[0];
          self.seedUser({ id, email: cleanEmail, password, name });
          self.setSession(id);
          const session = self.buildSession();
          return { data: { user: session?.user ?? null, session }, error: null };
        },
        signInWithPassword: async ({
          email,
          password,
        }: {
          email: string;
          password: string;
        }) => {
          const cleanEmail = email.trim().toLowerCase();
          const user = Array.from(self.users.values()).find(
            (u) => u.email.toLowerCase() === cleanEmail
          );
          if (!user || user.password !== password) {
            return {
              data: { user: null, session: null },
              error: { message: 'Invalid login credentials' },
            };
          }
          self.setSession(user.id);
          const session = self.buildSession();
          return { data: { user: session?.user ?? null, session }, error: null };
        },
        signOut: async () => {
          self.setSession(null);
          return { error: null };
        },
      },
      rpc: async (fn: string, params: Record<string, unknown>) => {
        const uid = self.currentSessionUserId;
        if (!uid) {
          return { data: null, error: { message: 'Authentication required' } };
        }
        if (fn === 'create_trip_with_admin') {
          const tripId = self.nextId('trip');
          self.db.trips.push({
            id: tripId,
            title: params.p_title,
            subtitle: params.p_subtitle,
            region: params.p_region,
            map_theme: params.p_map_theme,
            start_date: params.p_start_date,
            end_date: params.p_end_date,
            status: params.p_status,
            base_currency: params.p_base_currency,
            budget_minor: params.p_budget_minor,
            accent_color: params.p_accent_color,
            days: params.p_days,
            created_by: uid,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
          self.db.trip_members.push({
            id: self.nextId('tm'),
            trip_id: tripId,
            user_id: uid,
            role: 'admin',
            status: 'active',
            joined_at: String(params.p_start_date),
            left_at: null,
          });
          return { data: tripId, error: null };
        }
        if (fn === 'accept_trip_invite') {
          const code = String(params.p_code ?? '').trim();
          const invite = self.db.trip_invites.find((i) => i.code === code);
          if (!invite) {
            return { data: null, error: { message: 'Invalid or expired invite code' } };
          }
          if (invite.revoked_at) {
            return { data: null, error: { message: 'Invite has been revoked' } };
          }
          if (new Date(String(invite.expires_at)).getTime() < Date.now()) {
            return { data: null, error: { message: 'Invite has expired' } };
          }
          if (
            invite.max_uses !== null &&
            Number(invite.uses_count) >= Number(invite.max_uses)
          ) {
            return { data: null, error: { message: 'Invite usage limit reached' } };
          }
          const existing = self.db.trip_members.find(
            (tm) => tm.trip_id === invite.trip_id && tm.user_id === uid
          );
          if (existing) {
            existing.status = 'active';
            existing.left_at = null;
          } else {
            self.db.trip_members.push({
              id: self.nextId('tm'),
              trip_id: invite.trip_id,
              user_id: uid,
              role: invite.role,
              status: 'active',
              joined_at: new Date().toISOString(),
              left_at: null,
            });
          }
          invite.uses_count = Number(invite.uses_count) + 1;
          return { data: invite.trip_id, error: null };
        }
        return { data: null, error: { message: `Unknown RPC: ${fn}` } };
      },
      from: (table: string) => makeQueryBuilder(table),
      channel: () => {
        const ch = {
          on: (_type: string, filter: { table: string }, cb: () => void) => {
            self.realtimeHandlers.push({ table: filter.table, cb });
            return ch;
          },
          subscribe: () => ch,
        };
        return ch;
      },
      removeChannel: async () => 'ok',
    };

    return client as unknown as SupabaseClient;
  }
}

function renderCloudAppAt(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppProvider>
        <AppRoutes />
      </AppProvider>
    </MemoryRouter>
  );
}

describe('Milestone 4 Supabase backend integration, collaboration & RLS', () => {
  let harness: MockSupabaseHarness;

  beforeEach(() => {
    cleanup();
    localStorage.clear();
    harness = new MockSupabaseHarness();
    harness.seedUser({
      id: 'user-a',
      email: 'alice@tripsplit.dev',
      password: 'password123',
      name: 'Alice Admin',
    });
    harness.seedUser({
      id: 'user-b',
      email: 'bob@tripsplit.dev',
      password: 'password123',
      name: 'Bob Member',
    });
    harness.seedUser({
      id: 'user-c',
      email: 'eve@tripsplit.dev',
      password: 'password123',
      name: 'Eve Outsider',
    });
    setSupabaseClientForTesting(harness.createClient());
  });

  afterEach(() => {
    setSupabaseClientForTesting(null);
    vi.restoreAllMocks();
  });

  it('redirects unauthenticated users to /login and supports registration, login & session restoration', async () => {
    renderCloudAppAt('/trips');

    await waitFor(
      () => {
        expect(
          screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
        ).toBeInTheDocument();
      },
      { timeout: 3000 }
    );

    // Invalid password shows error
    fireEvent.change(screen.getByLabelText(/^Email$/i), {
      target: { value: 'alice@tripsplit.dev' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'wrongpass' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /Invalid login credentials/i
      );
    });

    // Valid login succeeds and navigates to protected route /trips
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /My Trips & Collaborative Routes/i })
      ).toBeInTheDocument();
    });

    // Simulate page reload with restored session
    cleanup();
    renderCloudAppAt('/trips');
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /My Trips & Collaborative Routes/i })
      ).toBeInTheDocument();
    });
  });

  it('displays confirmation message on signup when email confirmation is enabled', async () => {
    renderCloudAppAt('/register');
    await waitFor(
      () => {
        expect(
          screen.getByRole('heading', { level: 2, name: /Create your TripSplit account/i })
        ).toBeInTheDocument();
      },
      { timeout: 3000 }
    );

    fireEvent.change(screen.getByLabelText(/Full name/i), {
      target: { value: 'Clara Traveler' },
    });
    fireEvent.change(screen.getByLabelText(/^Email$/i), {
      target: { value: 'confirm-required@tripsplit.dev' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /Check confirm-required@tripsplit\.dev to confirm your email/i
      );
    });
  });

  it('enforces two-user collaboration, invites, RLS access boundaries, and admin vs member permissions', async () => {
    // 1. User A creates a trip and an invite code
    harness.setSession('user-a');
    const tripId = await createTripInDb({
      title: 'Kyoto & Osaka Sprint',
      subtitle: 'Autumn food & shrines',
      region: 'Japan',
      mapTheme: 'metro',
      startDate: '2026-10-01',
      endDate: '2026-10-05',
      status: 'upcoming',
      baseCurrency: 'INR',
      budget: 150000,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [
        { date: '2026-10-01', label: 'Oct 1', summary: 'Arrival' },
        { date: '2026-10-02', label: 'Oct 2', summary: 'Kyoto shrines' },
      ],
      stops: [],
      logistics: [],
      checklist: [],
    });

    const invite = await createTripInviteInDb(tripId, 'user-a', {
      role: 'member',
      expiresInDays: 7,
      maxUses: 5,
    });
    expect(invite.code).toMatch(/^TS-/);

    // 2. Outsider User C cannot read User A's trip or mutate it
    harness.setSession('user-c');
    const outsiderData = await fetchWorkspaceData('user-c');
    expect(outsiderData.trips).toEqual([]);
    await expect(
      updateTripInDb(tripId, { title: 'Hijacked', baseCurrency: 'INR' })
    ).rejects.toThrow(/RLS violation/i);
    await expect(deleteTripInDb(tripId)).rejects.toThrow(/RLS violation/i);
    await expect(
      createTripInviteInDb(tripId, 'user-c', { role: 'member' })
    ).rejects.toThrow(/RLS violation/i);

    // 3. User B joins via invite link/code -> becomes active 'member'
    harness.setSession('user-b');
    const joinedTripId = await acceptTripInviteInDb(invite.code);
    expect(joinedTripId).toBe(tripId);

    const bobWorkspace = await fetchWorkspaceData('user-b');
    expect(bobWorkspace.trips).toHaveLength(1);
    expect(bobWorkspace.trips[0].title).toBe('Kyoto & Osaka Sprint');
    expect(bobWorkspace.trips[0].memberIds).toEqual(
      expect.arrayContaining(['user-a', 'user-b'])
    );

    // Non-admin member Bob cannot edit/delete the trip or revoke invites
    await expect(
      updateTripInDb(tripId, { title: 'Bob Rename', baseCurrency: 'INR' })
    ).rejects.toThrow(/only trip admins/i);
    await expect(revokeTripInviteInDb(invite.id)).rejects.toThrow(
      /only trip admins/i
    );

    // Revoked invite is rejected for User C
    harness.setSession('user-a');
    await revokeTripInviteInDb(invite.id);
    harness.setSession('user-c');
    await expect(acceptTripInviteInDb(invite.code)).rejects.toThrow(
      /revoked/i
    );
  });

  it('persists expenses and settlements accurately with minor-unit deterministic balance parity & permission checks', async () => {
    harness.setSession('user-a');
    const tripId = await createTripInDb({
      title: 'Goa Retreat',
      subtitle: 'Beaches',
      region: 'India',
      mapTheme: 'coastal',
      startDate: '2026-11-01',
      endDate: '2026-11-04',
      status: 'active',
      baseCurrency: 'INR',
      budget: 50000,
      memberIds: ['user-a'],
      accentColor: '#0D9488',
      days: [{ date: '2026-11-01', label: 'Nov 1', summary: 'Check-in' }],
      stops: [],
      logistics: [],
      checklist: [],
    });
    const invite = await createTripInviteInDb(tripId, 'user-a', {
      role: 'member',
    });

    harness.setSession('user-b');
    await acceptTripInviteInDb(invite.code);

    // Alice records an expense paid by Alice split equally between Alice & Bob
    harness.setSession('user-a');
    const savedExpense = await createExpenseInDb(
      {
        tripId,
        title: 'Seafood Dinner',
        amount: 2000,
        currency: 'INR',
        baseCurrency: 'INR',
        exchangeRateToBase: 1,
        amountInBase: 2000,
        date: '2026-11-02',
        category: 'Food & Dining',
        paidById: 'user-a',
        splitType: 'equal',
        splits: [
          { memberId: 'user-a', amount: 1000 },
          { memberId: 'user-b', amount: 1000 },
        ],
      },
      'user-a'
    );

    // Member Bob cannot delete Alice's expense
    harness.setSession('user-b');
    await expect(deleteExpenseInDb(savedExpense.id)).rejects.toThrow(
      /cannot delete another member expense/i
    );

    // Bob records a pending settlement to Alice; verify deterministic engine keeps debt until confirmed
    const pendingSet = await createSettlementInDb(
      {
        tripId,
        fromMemberId: 'user-b',
        toMemberId: 'user-a',
        amount: 1000,
        currency: 'INR',
        baseCurrency: 'INR',
        exchangeRateToBase: 1,
        amountInBase: 1000,
        method: 'Bank Transfer',
        date: '2026-11-03',
        status: 'pending',
      },
      'user-b'
    );

    let ws = await fetchWorkspaceData('user-b');
    let balances = calculateMemberBalances(
      ['user-a', 'user-b'],
      ws.expenses,
      ws.settlements,
      'INR'
    );
    expect(balances.find((b) => b.memberId === 'user-b')?.netBalance).toBe(-1000);

    // Confirm settlement in DB -> reloads confirmed -> zero balance
    await confirmSettlementInDb(pendingSet.id, 'user-b');
    ws = await fetchWorkspaceData('user-b');
    expect(ws.settlements[0].status).toBe('confirmed');
    balances = calculateMemberBalances(
      ['user-a', 'user-b'],
      ws.expenses,
      ws.settlements,
      'INR'
    );
    expect(balances.every((b) => b.netBalance === 0)).toBe(true);

    // Delete settlement -> balance restored
    await deleteSettlementInDb(pendingSet.id);
    ws = await fetchWorkspaceData('user-b');
    balances = calculateMemberBalances(
      ['user-a', 'user-b'],
      ws.expenses,
      ws.settlements,
      'INR'
    );
    expect(balances.find((b) => b.memberId === 'user-b')?.netBalance).toBe(-1000);

    // Admin Alice marks Bob departed, preserving his historical data while recording leftAt
    harness.setSession('user-a');
    await updateTripMemberStatusInDb(tripId, 'user-b', 'departed');
    ws = await fetchWorkspaceData('user-a');
    const bobMembership = ws.trips[0].tripMembers?.find(
      (tm) => tm.memberId === 'user-b'
    );
    expect(bobMembership?.status).toBe('departed');
    expect(bobMembership?.leftAt).toBeTruthy();
  });

  it('triggers realtime workspace refreshes on subscribed table changes and supports JoinTripPage flow', async () => {
    harness.setSession('user-a');
    const tripId = await createTripInDb({
      title: 'Sikkim Loop',
      subtitle: 'Mountain passes',
      region: 'India',
      mapTheme: 'alpine',
      startDate: '2026-09-10',
      endDate: '2026-09-14',
      status: 'upcoming',
      baseCurrency: 'INR',
      budget: 45000,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [{ date: '2026-09-10', label: 'Sep 10', summary: 'Gangtok' }],
      stops: [],
      logistics: [],
      checklist: [],
    });
    const invite = await createTripInviteInDb(tripId, 'user-a', {
      role: 'member',
    });

    // Verify realtime subscription debounces and invokes callback
    vi.useFakeTimers();
    const onChanged = vi.fn();
    const unsub = subscribeToWorkspaceRealtime('user-a', onChanged);
    harness.emitRealtimeChange('expenses');
    vi.advanceTimersByTime(300);
    expect(onChanged).toHaveBeenCalledTimes(1);
    unsub();
    vi.useRealTimers();

    // User B visits /join/<code> in UI and joins trip
    harness.setSession('user-b');
    renderCloudAppAt(`/join/${invite.code}`);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Join a Collaborative Trip/i })
      ).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Join Trip Workspace/i }));
    });

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: 'Sikkim Loop' })
      ).toBeInTheDocument();
    });
  });

  it('imports custom localStorage trips into Supabase without discarding local backups', async () => {
    const customLocalPayload = {
      trips: [
        {
          id: 'trip-custom-local',
          title: 'Ladakh Local Trip',
          subtitle: 'Custom local route',
          region: 'India',
          mapTheme: 'alpine',
          startDate: '2026-08-01',
          endDate: '2026-08-03',
          status: 'planning',
          baseCurrency: 'INR',
          budget: 35000,
          memberIds: ['mem-elena'],
          accentColor: '#0D9488',
          days: [{ index: 0, date: '2026-08-01', label: 'Aug 1' }],
          stops: [
            {
              id: 'stop-local-1',
              dayIndex: 0,
              order: 0,
              title: 'Leh Market',
              place: 'Leh, Ladakh',
              time: '10:00',
              category: 'sightseeing',
              costEstimate: 500,
              currency: 'INR',
              travelMode: 'car',
            },
          ],
          logistics: [],
          checklist: [],
        },
      ],
      expenses: [
        {
          id: 'exp-local-1',
          tripId: 'trip-custom-local',
          title: 'Permits',
          amount: 1200,
          currency: 'INR',
          baseCurrency: 'INR',
          exchangeRateToBase: 1,
          amountInBase: 1200,
          date: '2026-08-01',
          category: 'Other',
          paidById: 'mem-elena',
          splitType: 'equal',
          splits: [{ memberId: 'mem-elena', amount: 1200 }],
          createdAt: '2026-08-01T10:00:00Z',
        },
      ],
    };
    localStorage.setItem(
      'tripsplit_state_v1',
      JSON.stringify(customLocalPayload)
    );

    harness.setSession('user-a');
    const summary = await importLocalTripsToSupabase('user-a', []);
    expect(summary.errors).toEqual([]);
    expect(summary.importedTrips).toBe(1);
    expect(summary.importedStops).toBe(1);
    expect(summary.importedExpenses).toBe(1);

    // LocalStorage backup remains intact
    expect(localStorage.getItem('tripsplit_state_v1')).not.toBeNull();

    const cloudData = await fetchWorkspaceData('user-a');
    expect(cloudData.trips.some((t) => t.title === 'Ladakh Local Trip')).toBe(
      true
    );
  });
});
