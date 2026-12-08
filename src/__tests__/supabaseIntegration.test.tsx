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
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SupabaseClient } from '@supabase/supabase-js';
import {
  getSupabaseClient,
  setProductionModeForTesting,
  setSupabaseClientForTesting,
  setSupabaseConfigOverrideForTesting,
  validateSupabaseConfig,
} from '../lib/supabase';
import { AppProvider, useApp } from '../context/AppContext';
import { AppRoutes } from '../App';
import {
  acceptTripInviteInDb,
  createTripInDb,
  createTripInviteInDb,
  deleteTripInDb,
  fetchWorkspaceData,
  previewTripInviteFromDb,
  removeTripMemberFromDb,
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
  updateExpenseInDb,
} from '../services/expenseRepository';
import {
  createCustomTemplateInDb,
  createTripFromTemplateInDb,
  deleteCustomTemplateInDb,
  fetchCustomTemplatesFromDb,
  updateCustomTemplateInDb,
} from '../services/templateRepository';
import { subscribeToWorkspaceRealtime } from '../services/realtimeService';
import { sanitizeNextPath } from '../services/authService';
import { insertStopInDb } from '../services/tripRepository';
import { importLocalTripsToSupabase } from '../services/migrationService';
import { calculateMemberBalances } from '../utils/settlements';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';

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
  channelCreations = 0;
  tripSelectCount = 0;
  lastEmailRedirectTo: string | undefined;
  failProfileUpsert = false;
  failTripsSelect = false;
  failExpenseInsert = false;
  failSettlementInsert = false;
  failActivityInsert = false;
  emitInitialSessionOnSubscribe = false;
  awaitAuthListenersOnSignIn = false;
  tripsSelectGate: ((uid: string | null) => Promise<void>) | null = null;
  onQueryExecuted: ((info: { table: string; op: string; uid: string | null }) => void) | null = null;
  forceZeroRowMutationTables: Set<string> = new Set();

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
    trip_templates: [],
    trip_template_stops: [],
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

  emitTokenRefreshed() {
    const session = this.buildSession();
    this.authListeners.forEach((cb) => cb('TOKEN_REFRESHED', session));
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
        if (table === 'trip_templates') {
          return row.owner_id === uid || row.visibility === 'public';
        }
        if (table === 'trip_template_stops') {
          const tpl = self.db.trip_templates.find((t) => t.id === row.template_id);
          return Boolean(tpl && (tpl.owner_id === uid || tpl.visibility === 'public'));
        }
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
          if (table === 'trips') {
            self.tripSelectCount += 1;
            if (self.tripsSelectGate) {
              await self.tripsSelectGate(uid);
            }
            if (self.failTripsSelect) {
              return { data: null, error: { message: 'Simulated network timeout' } };
            }
          }
          self.onQueryExecuted?.({ table, op, uid });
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
              const av = a[col];
              const bv = b[col];
              if (typeof av === 'number' && typeof bv === 'number') {
                return asc ? av - bv : bv - av;
              }
              return asc
                ? String(av ?? '').localeCompare(String(bv ?? ''))
                : String(bv ?? '').localeCompare(String(av ?? ''));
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
            if (table === 'trip_templates' && item.owner_id !== uid) {
              return { data: null, error: { message: 'RLS violation: owner_id must match authenticated user on trip_templates' } };
            }
            if (table === 'trip_template_stops') {
              const tpl = self.db.trip_templates.find((t) => t.id === item.template_id);
              if (!tpl || tpl.owner_id !== uid) {
                return { data: null, error: { message: 'RLS violation: only template owner can add stops' } };
              }
            }
            if (table === 'expenses' && self.failExpenseInsert) {
              return {
                data: null,
                error: { message: 'new row violates row-level security policy' },
              };
            }
            if (table === 'settlements' && self.failSettlementInsert) {
              return {
                data: null,
                error: { message: 'NetworkError when attempting to fetch resource.' },
              };
            }
            if (table === 'activity_logs' && self.failActivityInsert) {
              return {
                data: null,
                error: { message: 'RLS violation: synthetic activity failure' },
              };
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
              if (self.failProfileUpsert) {
                return {
                  data: null,
                  error: { message: 'RLS violation on profiles upsert' },
                };
              }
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
            if (table === 'trip_invites' && row.use_count === undefined) {
              row.use_count = 0;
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
          const matched = applyFilters(self.db[table]).filter((row) => {
            if (self.forceZeroRowMutationTables.has(table)) return false;
            if (table === 'trip_templates') return row.owner_id === uid;
            if (table === 'trip_template_stops') {
              const tpl = self.db.trip_templates.find((t) => t.id === row.template_id);
              return Boolean(tpl && tpl.owner_id === uid);
            }
            if (table === 'settlements') {
              return (
                self.isAdmin(String(row.trip_id), uid) ||
                (self.isMember(String(row.trip_id), uid) &&
                  row.to_member_id === uid)
              );
            }
            if (table === 'itinerary_stops') {
              return self.isActiveMember(String(row.trip_id), uid);
            }
            return true;
          });
          for (const row of matched) {
            if (
              table === 'trip_members' &&
              !self.isAdmin(String(row.trip_id), uid)
            ) {
              return { data: null, error: { message: 'RLS violation: only trip admins can remove members' } };
            }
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
            return {
              data:
                singleMode === 'single' || singleMode === 'maybeSingle'
                  ? null
                  : [],
              error: singleMode === 'single' ? { message: 'Not found' } : null,
            };
          }
          return {
            data: singleMode === 'single' || singleMode === 'maybeSingle' ? matched[0] : matched,
            error: null,
          };
        }

        if (op === 'delete') {
          const toDelete = applyFilters(self.db[table]).filter((row) => {
            if (self.forceZeroRowMutationTables.has(table)) return false;
            if (table === 'trip_templates') return row.owner_id === uid;
            if (table === 'trip_template_stops') {
              const tpl = self.db.trip_templates.find((t) => t.id === row.template_id);
              return Boolean(tpl && tpl.owner_id === uid);
            }
            if (table === 'settlements') {
              return (
                self.isAdmin(String(row.trip_id), uid) ||
                (self.isActiveMember(String(row.trip_id), uid) &&
                  (row.created_by === uid || row.from_member_id === uid))
              );
            }
            if (table === 'itinerary_stops') {
              return self.isActiveMember(String(row.trip_id), uid);
            }
            return true;
          });
          for (const row of toDelete) {
            if (
              table === 'trip_members' &&
              !self.isAdmin(String(row.trip_id), uid)
            ) {
              return { data: null, error: { message: 'RLS violation: only trip admins can remove members' } };
            }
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
          if (table === 'trip_templates') {
            self.db.trip_template_stops = self.db.trip_template_stops.filter(
              (s) => !deleteIds.has(s.template_id)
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
          if (self.emitInitialSessionOnSubscribe) {
            Promise.resolve().then(() => {
              cb('INITIAL_SESSION', self.buildSession());
            });
          }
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
          options?: { emailRedirectTo?: string; data?: { name?: string } };
        }) => {
          self.lastEmailRedirectTo = options?.emailRedirectTo;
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
          self.currentSessionUserId = user.id;
          const session = self.buildSession();
          if (self.awaitAuthListenersOnSignIn) {
            await Promise.all(
              Array.from(self.authListeners).map((cb) =>
                Promise.resolve(cb('SIGNED_IN', session))
              )
            );
          } else {
            self.authListeners.forEach((cb) => cb('SIGNED_IN', session));
          }
          return { data: { user: session?.user ?? null, session }, error: null };
        },
        signOut: async () => {
          self.setSession(null);
          return { error: null };
        },
        getUser: async () => {
          const session = self.buildSession();
          if (!session?.user) {
            return {
              data: { user: null },
              error: { message: 'Auth session missing!' },
            };
          }
          return { data: { user: session.user }, error: null };
        },
        exchangeCodeForSession: async (code: string) => {
          if (code === 'valid-confirm-code') {
            self.setSession('user-b');
            const session = self.buildSession();
            return {
              data: { user: session?.user ?? null, session },
              error: null,
            };
          }
          return {
            data: { user: null, session: null },
            error: { message: 'Invalid or expired confirmation code' },
          };
        },
        verifyOtp: async ({
          token_hash,
        }: {
          token_hash: string;
          type: string;
        }) => {
          if (token_hash === 'valid-otp-hash') {
            self.setSession('user-b');
            const session = self.buildSession();
            return {
              data: { user: session?.user ?? null, session },
              error: null,
            };
          }
          return {
            data: { user: null, session: null },
            error: { message: 'Email link is invalid or has expired' },
          };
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
        if (fn === 'create_trip_from_template') {
          const tpl = self.db.trip_templates.find(
            (t) =>
              t.id === params.p_template_id &&
              (t.owner_id === uid || t.visibility === 'public')
          );
          if (!tpl) {
            return { data: null, error: { message: 'Template not found or access denied' } };
          }
          const cleanTitle = String(params.p_title ?? '').trim();
          const startDate = String(params.p_start_date ?? '');
          const endDate = String(params.p_end_date ?? '');
          if (!cleanTitle || !startDate || !endDate || endDate < startDate) {
            return { data: null, error: { message: 'Invalid trip title or dates' } };
          }
          const startMs = Date.parse(`${startDate}T00:00:00Z`);
          const endMs = Date.parse(`${endDate}T00:00:00Z`);
          const numDays = Math.round((endMs - startMs) / 86400000) + 1;
          const daysMeta = Array.isArray(tpl.days_meta)
            ? (tpl.days_meta as Array<{ label?: string; summary?: string }>)
            : [];
          const days = Array.from({ length: numDays }, (_, i) => ({
            date: new Date(startMs + i * 86400000).toISOString().slice(0, 10),
            label: daysMeta[i]?.label || `Day ${i + 1}`,
            summary: daysMeta[i]?.summary || `Day ${i + 1} itinerary`,
          }));

          const tripId = self.nextId('trip');
          self.db.trips.push({
            id: tripId,
            title: cleanTitle,
            subtitle: String(tpl.description || `Created from template "${tpl.name}"`),
            region: String(params.p_region || tpl.destination || 'Custom Destination'),
            map_theme: String(params.p_map_theme || tpl.map_theme || 'coastal'),
            start_date: startDate,
            end_date: endDate,
            status: 'planning',
            base_currency: params.p_base_currency ?? tpl.base_currency ?? 'USD',
            budget_minor: params.p_budget_minor ?? tpl.estimated_budget_minor ?? 0,
            accent_color: '#3B5BDB',
            days,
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
            joined_at: new Date().toISOString(),
            left_at: null,
          });
          const tplStops = self.db.trip_template_stops
            .filter((s) => s.template_id === tpl.id)
            .sort(
              (a, b) =>
                Number(a.day_number) - Number(b.day_number) ||
                Number(a.sort_order) - Number(b.sort_order)
            );
          const dayOrderCounter = new Map<number, number>();
          for (const st of tplStops) {
            const targetDayIdx = Math.min(
              numDays - 1,
              Math.max(0, Number(st.day_number) - 1)
            );
            const nextOrd = dayOrderCounter.get(targetDayIdx) ?? 0;
            dayOrderCounter.set(targetDayIdx, nextOrd + 1);
            self.db.itinerary_stops.push({
              id: self.nextId('stop'),
              trip_id: tripId,
              day_index: targetDayIdx,
              sort_order: nextOrd,
              title: st.name,
              category: st.category,
              address: st.address,
              arrival_time: st.arrival_time,
              departure_time: st.departure_time,
              notes: st.notes ?? null,
              confirmation_code: null,
              lat: st.latitude ?? null,
              lng: st.longitude ?? null,
              transit_to_next: st.transit_to_next ?? null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            });
          }
          self.db.activity_logs.push({
            id: self.nextId('act'),
            trip_id: tripId,
            actor_id: uid,
            type: 'itinerary',
            message: `created trip "${cleanTitle}" from template "${tpl.name}"`,
            created_at: new Date().toISOString(),
          });
          return { data: tripId, error: null };
        }
        if (fn === 'preview_trip_invite') {
          const code = String(params.p_code ?? '').trim().toUpperCase();
          if (!code) {
            return {
              data: {
                valid: false,
                status: 'invalid',
                already_member: false,
                error_reason: 'Enter an invite code to validate your invitation.',
              },
              error: null,
            };
          }
          const invite = self.db.trip_invites.find(
            (i) => String(i.code ?? '').toUpperCase() === code
          );
          if (!invite) {
            return {
              data: {
                valid: false,
                status: 'invalid',
                already_member: false,
                error_reason: 'Invalid invite code. Verify the code with your trip organizer.',
              },
              error: null,
            };
          }
          const trip = self.db.trips.find((t) => t.id === invite.trip_id);
          const inviter = self.db.profiles.find((p) => p.id === invite.created_by);
          const existing = self.db.trip_members.find(
            (tm) => tm.trip_id === invite.trip_id && tm.user_id === uid
          );
          const alreadyMember = Boolean(existing && existing.status === 'active');
          const useCount = Number(invite.use_count ?? invite.uses_count ?? 0);
          let status = 'active';
          let valid = true;
          let errorReason: string | null = null;
          if (invite.revoked_at) {
            status = 'revoked';
            valid = false;
            errorReason = 'This invite link has been revoked by a trip organizer.';
          } else if (new Date(String(invite.expires_at)).getTime() <= Date.now()) {
            status = 'expired';
            valid = false;
            errorReason = 'This invite link has expired.';
          } else if (invite.max_uses !== null && useCount >= Number(invite.max_uses)) {
            status = 'exhausted';
            valid = false;
            errorReason = 'This invite link has reached its usage limit.';
          }
          return {
            data: {
              valid,
              status,
              trip_id: trip?.id ?? null,
              trip_title: trip?.title ?? null,
              trip_region: trip?.region ?? null,
              trip_start_date: trip?.start_date ?? null,
              trip_end_date: trip?.end_date ?? null,
              trip_base_currency: trip?.base_currency ?? null,
              inviter_name: inviter?.name ?? 'Trip organizer',
              role: invite.role,
              expires_at: invite.expires_at,
              max_uses: invite.max_uses,
              use_count: useCount,
              already_member: alreadyMember,
              error_reason: errorReason,
            },
            error: null,
          };
        }
        if (fn === 'accept_trip_invite') {
          const code = String(params.p_code ?? '').trim().toUpperCase();
          const invite = self.db.trip_invites.find(
            (i) => String(i.code ?? '').toUpperCase() === code
          );
          if (!invite) {
            return { data: null, error: { message: 'Invalid invite code' } };
          }
          if (invite.revoked_at) {
            return { data: null, error: { message: 'This invite link has been revoked' } };
          }
          if (new Date(String(invite.expires_at)).getTime() <= Date.now()) {
            return { data: null, error: { message: 'This invite link has expired' } };
          }
          const currentUses = Number(invite.use_count ?? invite.uses_count ?? 0);
          if (invite.max_uses !== null && currentUses >= Number(invite.max_uses)) {
            return { data: null, error: { message: 'This invite link has reached its usage limit' } };
          }
          const existing = self.db.trip_members.find(
            (tm) => tm.trip_id === invite.trip_id && tm.user_id === uid
          );
          if (existing && existing.status === 'active') {
            return { data: invite.trip_id, error: null };
          }
          if (existing) {
            existing.status = 'active';
            existing.joined_at = new Date().toISOString();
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
          invite.use_count = currentUses + 1;
          invite.uses_count = currentUses + 1;
          return { data: invite.trip_id, error: null };
        }
        return { data: null, error: { message: `Unknown RPC: ${fn}` } };
      },
      from: (table: string) => makeQueryBuilder(table),
      channel: () => {
        self.channelCreations += 1;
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

  it('redirects unauthenticated users to /login, hides workspace chrome, and supports login, session restore, and logout', async () => {
    renderCloudAppAt('/trips');

    await waitFor(
      () => {
        expect(
          screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
        ).toBeInTheDocument();
      },
      { timeout: 3000 }
    );

    // Unauthenticated shell must not expose workspace actions, Traveler badge, or Sign Out
    expect(screen.queryByRole('button', { name: /Sign Out/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Quick Expense/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Add Expense/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Sync workspace/i })).toBeNull();
    expect(
      screen.queryByRole('button', { name: /Account and perspective switcher/i })
    ).toBeNull();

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

    // Log out via ProfilePopover and verify post-logout reload remains signed out
    fireEvent.click(
      screen.getByRole('button', { name: /Account and perspective switcher/i })
    );
    fireEvent.click(screen.getByRole('button', { name: /Sign Out/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
      ).toBeInTheDocument();
    });

    cleanup();
    renderCloudAppAt('/trips');
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Sign Out/i })).toBeNull();
  });

  it('preserves redirect query across login/register switches, resets stale errors, and passes emailRedirectTo', async () => {
    renderCloudAppAt('/join/TS-INVITE1');

    await waitFor(
      () => {
        expect(
          screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
        ).toBeInTheDocument();
      },
      { timeout: 3000 }
    );

    // Trigger client validation error on login screen
    fireEvent.change(screen.getByLabelText(/^Email$/i), {
      target: { value: 'confirm-required-invite@tripsplit.dev' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: '123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Sign In$/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Password must be at least 6 characters/i
    );

    // Switch to register: stale error clears AND redirect=/join/TS-INVITE1 stays intact
    fireEvent.click(screen.getByRole('button', { name: /Create an account/i }));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Create your TripSplit account/i })
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: 'Invited User' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Create Account$/i }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /Check confirm-required-invite@tripsplit\.dev to confirm your email/i
      );
    });
    expect(harness.lastEmailRedirectTo).toContain('/auth/callback?next=%2Fjoin%2FTS-INVITE1');
  });

  it('verifies email confirmation callbacks strictly by validating returned session & handles missing/error callbacks without assuming auth', async () => {
    // 1. Opening /auth/callback without any valid session or tokens must NOT authenticate
    renderCloudAppAt('/auth/callback');
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Verification Failed/i })
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Opening this page alone does not authenticate your account/i
    );
    expect(screen.queryByRole('button', { name: /Sign Out/i })).toBeNull();

    // 2. Supabase error query/hash parameters display explicit failure & preserve redirect
    cleanup();
    renderCloudAppAt(
      '/auth/callback?next=%2Fjoin%2FTS-ABC12#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
    );
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /Email link is invalid or has expired/i
      );
    });
    expect(screen.queryByRole('button', { name: /Sign Out/i })).toBeNull();

    // 3. Valid PKCE confirmation code exchanges for verified session, hydrates profile, and preserves next path
    cleanup();
    renderCloudAppAt('/auth/callback?code=valid-confirm-code&next=%2Fsettings');
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Email Confirmed/i })
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      /Email confirmed! Your account is verified and signed in\./i
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Continue to Destination/i })
    );
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Workspace Settings/i })
      ).toBeInTheDocument();
    });

    // 4. Valid token_hash OTP confirmation verifies & authenticates user
    cleanup();
    harness.setSession(null);
    renderCloudAppAt('/auth/callback?token_hash=valid-otp-hash&type=signup');
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Email Confirmed/i })
      ).toBeInTheDocument();
    });
  });

  it('deduplicates initial hydration & Realtime subscriptions, ignores TOKEN_REFRESHED, and surfaces profile DB errors', async () => {
    harness.emitInitialSessionOnSubscribe = true;
    harness.setSession('user-a');

    renderCloudAppAt('/trips');
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /My Trips & Collaborative Routes/i })
      ).toBeInTheDocument();
    });

    // Only 1 Realtime channel subscription and 1 workspace trips load despite INITIAL_SESSION + getSession
    expect(harness.channelCreations).toBe(1);
    expect(harness.tripSelectCount).toBe(1);

    // TOKEN_REFRESHED must not reload workspace or create extra Realtime subscriptions
    await act(async () => {
      harness.emitTokenRefreshed();
    });
    expect(harness.channelCreations).toBe(1);
    expect(harness.tripSelectCount).toBe(1);

    // Profile upsert failure must NOT silently return a synthetic profile
    cleanup();
    harness.setSession(null);
    harness.db.profiles = harness.db.profiles.filter((p) => p.id !== 'user-no-prof');
    harness.seedUser({
      id: 'user-no-prof',
      email: 'broken-profile@tripsplit.dev',
      password: 'password123',
      name: 'Broken Profile',
    });
    harness.db.profiles = harness.db.profiles.filter((p) => p.id !== 'user-no-prof');
    harness.failProfileUpsert = true;

    renderCloudAppAt('/login');
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/^Email$/i), {
      target: { value: 'broken-profile@tripsplit.dev' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /RLS violation on profiles upsert/i
      );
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

    // Payer Bob (non-recipient, non-admin) cannot confirm settlement -> RLS 0 rows
    await expect(confirmSettlementInDb(pendingSet.id, 'user-b')).rejects.toThrow(
      /only the payment recipient or a trip admin can confirm/i
    );

    // Recipient / Admin Alice confirms settlement in DB -> reloads confirmed -> zero balance
    harness.setSession('user-a');
    await confirmSettlementInDb(pendingSet.id, 'user-a');
    ws = await fetchWorkspaceData('user-b');
    expect(ws.settlements[0].status).toBe('confirmed');
    balances = calculateMemberBalances(
      ['user-a', 'user-b'],
      ws.expenses,
      ws.settlements,
      'INR'
    );
    expect(balances.every((b) => b.netBalance === 0)).toBe(true);

    // Creator/payer Bob deletes his own settlement -> balance restored
    harness.setSession('user-b');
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
      fireEvent.click(screen.getByRole('button', { name: /Accept & Join Trip/i }));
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

  it('propagates trip base currency change across budget, expenses, and settlements in Cloud Mode while keeping original currencies intact', async () => {
    harness.setSession('user-a');
    const tripId = await createTripInDb({
      title: 'European Escape',
      subtitle: 'Base currency switch test',
      region: 'Paris, France',
      mapTheme: 'metro',
      startDate: '2026-09-01',
      endDate: '2026-09-05',
      status: 'active',
      baseCurrency: 'USD',
      budget: 2000,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [{ date: '2026-09-01', label: 'Sep 1', summary: 'Arrival' }],
      stops: [],
      logistics: [],
      checklist: [],
    });

    const invite = await createTripInviteInDb(tripId, 'user-a', { role: 'member' });
    harness.setSession('user-b');
    await acceptTripInviteInDb(invite.code);
    harness.setSession('user-a');

    // Original EUR expense ($109 base snapshot) & USD settlement ($20)
    await createExpenseInDb(
      {
        tripId,
        title: 'Louvre Tickets',
        amount: 100,
        currency: 'EUR',
        baseCurrency: 'USD',
        exchangeRateToBase: 1.09,
        amountInBase: 109,
        date: '2026-09-01',
        category: 'Activities',
        paidById: 'user-a',
        splitType: 'equal',
        splits: [
          { memberId: 'user-a', amount: 50 },
          { memberId: 'user-b', amount: 50 },
        ],
      },
      'user-a'
    );

    await createSettlementInDb(
      {
        tripId,
        fromMemberId: 'user-b',
        toMemberId: 'user-a',
        amount: 20,
        currency: 'USD',
        baseCurrency: 'USD',
        exchangeRateToBase: 1,
        amountInBase: 20,
        method: 'Wise',
        date: '2026-09-02',
        status: 'confirmed',
      },
      'user-b'
    );

    renderCloudAppAt(`/trips/${tripId}`);

    const editBtn = await screen.findByRole('button', {
      name: /Edit trip details/i,
    });
    fireEvent.click(editBtn);

    const currSelect = await screen.findByLabelText(/Base Currency/i);
    fireEvent.change(currSelect, { target: { value: 'INR' } });

    // Budget should convert automatically from $2000 USD to INR (not stay 2000)
    const budgetInput = screen.getByLabelText(/Group Budget/i) as HTMLInputElement;
    expect(Number(budgetInput.value)).toBeGreaterThan(100000);

    fireEvent.click(screen.getByRole('button', { name: /Save Trip Changes/i }));

    await waitFor(() => {
      const updatedTrip = harness.db.trips.find((t) => t.id === tripId);
      expect(updatedTrip?.base_currency).toBe('INR');
      const exp = harness.db.expenses.find((e) => e.trip_id === tripId);
      expect(exp?.base_currency).toBe('INR');
      // Original EUR transaction stays EUR 100.00 (10000 minor units)
      expect(exp?.currency).toBe('EUR');
      expect(exp?.amount_minor).toBe(10000);
      expect(Number(exp?.amount_in_base_minor)).toBeGreaterThan(800000);

      const st = harness.db.settlements.find((s) => s.trip_id === tripId);
      expect(st?.base_currency).toBe('INR');
      expect(st?.currency).toBe('USD');
      expect(st?.amount_minor).toBe(2000);
    });

    // Display switches cleanly to Rupee symbol
    await waitFor(() => {
      expect(screen.getAllByText(/₹/).length).toBeGreaterThan(0);
    });
  });

  it('handles invite preview, UI joining, duplicate prevention, limit exhaustion, redirect preservation, and admin-only removal', async () => {
    harness.seedUser({
      id: 'user-d',
      email: 'carol@tripsplit.test',
      password: 'Password123!',
      name: 'Carol Danvers',
    });

    harness.setSession('user-a');
    const tripId = await createTripInDb({
      title: 'Goa Beach Weekend',
      subtitle: 'Invite sharing verification',
      region: 'Goa, India',
      mapTheme: 'coastal',
      startDate: '2026-11-10',
      endDate: '2026-11-13',
      status: 'upcoming',
      baseCurrency: 'INR',
      budget: 60000,
      memberIds: ['user-a'],
      accentColor: '#0D9488',
      days: [{ date: '2026-11-10', label: 'Nov 10', summary: 'Arrival' }],
      stops: [],
      logistics: [],
      checklist: [],
    });

    const singleUseInvite = await createTripInviteInDb(tripId, 'user-a', {
      role: 'member',
      expiresInDays: 7,
      maxUses: 1,
    });
    expect(singleUseInvite.code).toMatch(/^TS-[A-HJ-NP-Z2-9]{8}$/);

    // 1. Unauthenticated guest visiting /join/:code preserves redirect through login/register switch
    harness.setSession(null);
    const unauthRender = renderCloudAppAt(`/join/${singleUseInvite.code}`);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Sign in to TripSplit/i })
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Create an account/i }));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Create your TripSplit account/i })
      ).toBeInTheDocument();
    });
    unauthRender.unmount();

    // 2. Authenticated user-b previews /join/:code, sees trip & inviter info, and accepts
    harness.setSession('user-b');
    const guestRender = renderCloudAppAt(`/join/${singleUseInvite.code}`);

    await waitFor(() => {
      expect(screen.getByText('Goa Beach Weekend')).toBeInTheDocument();
      expect(screen.getByText(/Alice Admin/i)).toBeInTheDocument();
      expect(screen.getByText(/Valid Invite/i)).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Accept & Join Trip/i })
    );

    await waitFor(() => {
      const tm = harness.db.trip_members.find(
        (m) => m.trip_id === tripId && m.user_id === 'user-b'
      );
      expect(tm?.status).toBe('active');
      expect(tm?.role).toBe('member');
    });
    guestRender.unmount();

    // 3. Re-checking single-use invite as existing active member prevents duplicate join in UI even at limit
    const previewAsExisting = await previewTripInviteFromDb(singleUseInvite.code);
    expect(previewAsExisting?.alreadyMember).toBe(true);
    expect(previewAsExisting?.useCount).toBe(1);

    const revisitRender = renderCloudAppAt(`/join/${singleUseInvite.code}`);
    await waitFor(() => {
      expect(
        screen.getByText(/You are already an active member of this trip\./i)
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Open Trip Workspace/i })
      ).toBeInTheDocument();
    });
    revisitRender.unmount();

    // Calling acceptTripInviteInDb on a multi-use invite when already active preserves use_count & single row
    harness.setSession('user-a');
    const multiInvite = await createTripInviteInDb(tripId, 'user-a', {
      role: 'member',
      expiresInDays: 7,
      maxUses: 3,
    });
    harness.setSession('user-b');
    const sameTripId = await acceptTripInviteInDb(multiInvite.code);
    expect(sameTripId).toBe(tripId);
    const updatedMultiInvite = harness.db.trip_invites.find(
      (i) => i.code === multiInvite.code
    );
    expect(updatedMultiInvite?.use_count).toBe(0);
    expect(
      harness.db.trip_members.filter(
        (m) => m.trip_id === tripId && m.user_id === 'user-b'
      )
    ).toHaveLength(1);

    // 4. Non-admin member cannot create invite or remove members (RLS enforced)
    await expect(
      createTripInviteInDb(tripId, 'user-b', { role: 'member' })
    ).rejects.toThrow(/admin role required/i);
    await expect(removeTripMemberFromDb(tripId, 'user-a')).rejects.toThrow(
      /only trip admins can remove members/i
    );

    // 5. Fourth user (user-d) is blocked because single-use invite reached max_uses = 1
    harness.setSession('user-d');
    const exhaustedRender = renderCloudAppAt(`/join/${singleUseInvite.code}`);
    await waitFor(() => {
      expect(screen.getByText(/Limit Reached/i)).toBeInTheDocument();
      expect(
        screen.getByText(/This invite link has reached its usage limit/i)
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole('button', { name: /Accept & Join Trip/i })
    ).toBeDisabled();
    exhaustedRender.unmount();

    // 6. Admin can remove member from trip
    harness.setSession('user-a');
    await removeTripMemberFromDb(tripId, 'user-b');
    expect(
      harness.db.trip_members.some(
        (m) => m.trip_id === tripId && m.user_id === 'user-b'
      )
    ).toBe(false);
  });

  it('handles ErrorBoundary fallback and workspace load error with working Retry recovery', async () => {
    const Thrower = () => {
      throw new Error('Synthetic UI crash');
    };
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const boundaryRender = render(
      <ErrorBoundary>
        <Thrower />
      </ErrorBoundary>
    );
    expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument();
    expect(screen.getByText(/Synthetic UI crash/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Try Again/i })).toBeInTheDocument();
    boundaryRender.unmount();
    errSpy.mockRestore();

    harness.setSession('user-a');
    await createTripInDb({
      title: 'Recovery Check Trip',
      subtitle: 'Retry check',
      region: 'Japan',
      mapTheme: 'metro',
      startDate: '2026-10-01',
      endDate: '2026-10-03',
      status: 'upcoming',
      baseCurrency: 'JPY',
      budget: 90000,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [{ date: '2026-10-01', label: 'Oct 1', summary: 'Arrival' }],
      stops: [],
      logistics: [],
      checklist: [],
    });

    harness.failTripsSelect = true;
    renderCloudAppAt('/');

    await waitFor(() => {
      expect(screen.getByText(/Could not sync your trips/i)).toBeInTheDocument();
      expect(
        screen.getAllByText(/Simulated network timeout/i).length
      ).toBeGreaterThan(0);
    });

    harness.failTripsSelect = false;
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    await waitFor(() => {
      expect(screen.getAllByText('Recovery Check Trip').length).toBeGreaterThan(
        0
      );
    });
  });

  it('persists Fixed Trip Cost expenses, offers all active members including late joiners, renders badge, and updates balances', async () => {
    harness.setSession('user-a');
    const tripId = await createTripInDb({
      title: 'Alpine Villa Week',
      subtitle: 'Fixed cost verification',
      region: 'Switzerland',
      mapTheme: 'alpine',
      startDate: '2026-10-01',
      endDate: '2026-10-06',
      status: 'active',
      baseCurrency: 'CHF',
      budget: 2400,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [{ date: '2026-10-01', label: 'Oct 1', summary: 'Check-in' }],
      stops: [],
      logistics: [],
      checklist: [],
    });

    const invite = await createTripInviteInDb(tripId, 'user-a', { role: 'member' });
    harness.setSession('user-b');
    await acceptTripInviteInDb(invite.code);
    // Simulate Bob joining late (Oct 4) while trip started Oct 1
    const bobRow = harness.db.trip_members.find(
      (m) => m.trip_id === tripId && m.user_id === 'user-b'
    );
    if (bobRow) {
      bobRow.joined_at = '2026-10-04T10:00:00Z';
    }

    harness.setSession('user-a');
    renderCloudAppAt(`/trips/${tripId}?tab=expenses`);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: 'Alpine Villa Week' })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Add Expense/i })[0]);

    const descInput = await screen.findByLabelText(/Description/i);
    fireEvent.change(descInput, { target: { value: 'Chalet Base Deposit' } });
    fireEvent.change(screen.getByLabelText(/^Amount/i), {
      target: { value: '600' },
    });

    // Initially on 2026-10-01 (before Bob's Oct 4 join), Bob is excluded (1 traveler)
    expect(screen.getByText(/Split between \(1 travelers\)/i)).toBeInTheDocument();

    // Toggling Fixed Trip Cost ON offers/selects all active members including late joiner Bob
    fireEvent.click(screen.getByLabelText(/Fixed Trip Cost/i));
    expect(screen.getByText(/Split between \(2 travelers\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Save Expense/i }));

    await waitFor(() => {
      expect(screen.getByText('Chalet Base Deposit')).toBeInTheDocument();
      expect(screen.getByText('Fixed Cost')).toBeInTheDocument();
    });

    expect(harness.db.expenses).toHaveLength(1);
    expect(harness.db.expenses[0].is_fixed_cost).toBe(true);
    expect(harness.db.expense_splits).toHaveLength(2);

    const ws = await fetchWorkspaceData('user-a');
    const balances = calculateMemberBalances(
      ['user-a', 'user-b'],
      ws.expenses,
      ws.settlements,
      'CHF'
    );
    expect(balances.find((b) => b.memberId === 'user-a')?.netBalance).toBe(300);
    expect(balances.find((b) => b.memberId === 'user-b')?.netBalance).toBe(-300);
  });
});

describe('Production data rules, isolation & demo reset guardrails', () => {
  let harness: MockSupabaseHarness;

  beforeEach(() => {
    cleanup();
    localStorage.clear();
    setProductionModeForTesting(null);
    setSupabaseConfigOverrideForTesting(null);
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
  });

  afterEach(() => {
    setSupabaseClientForTesting(null);
    setProductionModeForTesting(null);
    setSupabaseConfigOverrideForTesting(null);
    vi.restoreAllMocks();
  });

  it('never seeds demo data in production and shows explicit configuration error when Supabase env vars are missing or placeholders', async () => {
    setProductionModeForTesting(true);
    setSupabaseClientForTesting(null);

    // 1. Missing env vars
    setSupabaseConfigOverrideForTesting({ url: '', anonKey: '' });
    const missingRender = renderCloudAppAt('/');

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(/Production Configuration Required/i);
      expect(alert).toHaveTextContent(/Missing Supabase environment variables/i);
    });
    expect(screen.queryByText(/Amalfi Coast & Rome/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Alex Chen/i)).not.toBeInTheDocument();
    expect(localStorage.getItem('tripsplit_state_v1')).toBeNull();
    missingRender.unmount();

    // 2. Placeholder env vars from .env.example
    setSupabaseConfigOverrideForTesting({
      url: 'https://your-project-ref.supabase.co',
      anonKey: 'your-supabase-anon-or-publishable-key',
    });
    renderCloudAppAt('/settings');

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(
        /Placeholder Supabase environment variables detected/i
      );
    });
    expect(screen.queryByText(/Restore Sample Trip Data/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Tokyo & Kyoto Autumn/i)).not.toBeInTheDocument();
    expect(localStorage.getItem('tripsplit_state_v1')).toBeNull();
  });

  it('gives new authenticated users in production a genuine empty workspace without demo trips or demo reset controls', async () => {
    setProductionModeForTesting(true);
    setSupabaseClientForTesting(harness.createClient());
    harness.setSession('user-a');

    // Even if stale pre-deploy localStorage demo data existed, production ignores it
    localStorage.setItem(
      'tripsplit_state_v1',
      JSON.stringify({
        trips: [{ id: 'trip-amalfi', title: 'Amalfi Coast & Rome', stops: [], memberIds: ['m1'] }],
      })
    );

    const ProbeResetGuard: React.FC = () => {
      const { resetDemoData, isDemoMode, trips } = useApp();
      return (
        <div>
          <span data-testid="demo-flag">{String(isDemoMode)}</span>
          <span data-testid="trip-count">{trips.length}</span>
          <button type="button" onClick={resetDemoData}>
            Probe Reset
          </button>
        </div>
      );
    };

    const firstMount = render(
      <MemoryRouter initialEntries={['/']}>
        <AppProvider>
          <AppRoutes />
          <ProbeResetGuard />
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('No trips yet')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Create Your First Trip/i })
      ).toBeInTheDocument();
    });

    expect(screen.getByTestId('demo-flag')).toHaveTextContent('false');
    expect(screen.getByTestId('trip-count')).toHaveTextContent('0');
    expect(screen.queryByText(/Amalfi Coast & Rome/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Tokyo & Kyoto Autumn/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Banff Alpine Road Trip/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Alex Chen/i)).not.toBeInTheDocument();

    // Calling resetDemoData programmatically in production must be a no-op
    fireEvent.click(screen.getByRole('button', { name: 'Probe Reset' }));
    expect(screen.queryByText(/Demo workspace restored/i)).not.toBeInTheDocument();
    expect(screen.getByTestId('trip-count')).toHaveTextContent('0');

    // Navigate to Settings and verify Restore Sample Trip Data is completely absent
    firstMount.unmount();
    const settingsMount = renderCloudAppAt('/settings');

    await waitFor(() => {
      expect(screen.getByText('Cloud Account & Sync')).toBeInTheDocument();
    });
    expect(
      screen.queryByText(/Restore Sample Trip Data/i)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Reset Demo Data/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Collaborative Group Roster/i)
    ).not.toBeInTheDocument();

    // Open ProfilePopover and verify demo switcher & reset are absent
    fireEvent.click(
      screen.getByRole('button', { name: /Account and perspective switcher/i })
    );
    expect(screen.queryByText(/Reset Sample Data/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Preview as Traveler/i)).not.toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: /Sign Out/i }).length
    ).toBeGreaterThan(0);

    // Refresh (unmount + remount at /) never restores demo data
    settingsMount.unmount();
    renderCloudAppAt('/');
    await waitFor(() => {
      expect(screen.getByText('No trips yet')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Amalfi Coast & Rome/i)).not.toBeInTheDocument();
  });

  it('clears user-specific workspace state on logout and isolates trips between User A and User B', async () => {
    setProductionModeForTesting(true);
    setSupabaseClientForTesting(harness.createClient());

    // User A creates a private trip
    harness.setSession('user-a');
    await createTripInDb({
      title: 'Alice Private Sahara Route',
      subtitle: 'Private expedition',
      region: 'Morocco',
      mapTheme: 'coastal',
      startDate: '2026-11-01',
      endDate: '2026-11-04',
      status: 'active',
      baseCurrency: 'USD',
      budget: 1800,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [{ date: '2026-11-01', label: 'Nov 1', summary: 'Arrival' }],
      stops: [],
      logistics: [],
      checklist: [],
    });

    const userARender = renderCloudAppAt('/settings');

    await waitFor(() => {
      expect(
        screen.getByText('Alice Private Sahara Route')
      ).toBeInTheDocument();
    });

    // User A signs out -> state clears and redirects to /login
    fireEvent.click(screen.getByRole('button', { name: /Sign Out/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByText('Alice Private Sahara Route')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Running in Local Demo Mode/i)
    ).not.toBeInTheDocument();
    userARender.unmount();

    // Refresh while signed out still stays at /login with no demo or User A data
    const unauthRefresh = renderCloudAppAt('/trips');
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByText('Alice Private Sahara Route')
    ).not.toBeInTheDocument();
    unauthRefresh.unmount();

    // User B signs in -> sees empty workspace, zero access to User A's trip or demo trips
    harness.setSession('user-b');
    renderCloudAppAt('/');

    await waitFor(() => {
      expect(screen.getByText('No trips yet')).toBeInTheDocument();
    });
    expect(
      screen.queryByText('Alice Private Sahara Route')
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Amalfi Coast & Rome/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Welcome back, Bob/i)).toBeInTheDocument();
  });

  it('normalizes Supabase service subpaths like /rest/v1 so signInWithPassword hits /auth/v1/token instead of /rest/v1/auth/v1/token, and rejects invalid paths/dashboard URLs', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // 1. /rest/v1 and wrapped quotes are normalized to root origin
    const restStatus = validateSupabaseConfig(
      '"https://fsssixsaqpoqqexzbitj.supabase.co/rest/v1/"',
      '"sb_publishable_test_key"'
    );
    expect(restStatus.configured).toBe(true);
    expect(restStatus.url).toBe('https://fsssixsaqpoqqexzbitj.supabase.co');
    expect(restStatus.anonKey).toBe('sb_publishable_test_key');

    const authStatus = validateSupabaseConfig(
      'https://fsssixsaqpoqqexzbitj.supabase.co/auth/v1',
      'sb_publishable_test_key'
    );
    expect(authStatus.configured).toBe(true);
    expect(authStatus.url).toBe('https://fsssixsaqpoqqexzbitj.supabase.co');

    // 2. Real SupabaseClient initialized with /rest/v1 override requests /auth/v1/token (never /rest/v1/auth/v1/token)
    setSupabaseClientForTesting(null);
    setSupabaseConfigOverrideForTesting({
      url: 'https://fsssixsaqpoqqexzbitj.supabase.co/rest/v1',
      anonKey: 'sb_publishable_test_key',
    });

    const requestedUrls: string[] = [];
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        const reqUrl = typeof input === 'string' ? input : input.toString();
        requestedUrls.push(reqUrl);
        return new Response(
          JSON.stringify({
            access_token: 'mock-jwt',
            token_type: 'bearer',
            expires_in: 3600,
            refresh_token: 'mock-refresh',
            user: { id: 'u-1', email: 'traveler@example.com' },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }
        );
      });

    const realClient = getSupabaseClient();
    expect(realClient).not.toBeNull();
    await realClient!.auth.signInWithPassword({
      email: 'traveler@example.com',
      password: 'password123',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(requestedUrls[0]).toBe(
      'https://fsssixsaqpoqqexzbitj.supabase.co/auth/v1/token?grant_type=password'
    );
    expect(requestedUrls[0]).not.toContain('/rest/v1/auth/v1');

    // 3. Reject dashboard URLs, arbitrary paths, and query parameters cleanly
    const dashboardStatus = validateSupabaseConfig(
      'https://supabase.com/dashboard/project/fsssixsaqpoqqexzbitj',
      'sb_publishable_test_key'
    );
    expect(dashboardStatus.configured).toBe(false);
    expect(dashboardStatus.error).toMatch(/dashboard URL/i);

    const arbitraryPathStatus = validateSupabaseConfig(
      'https://fsssixsaqpoqqexzbitj.supabase.co/custom/bad/path',
      'sb_publishable_test_key'
    );
    expect(arbitraryPathStatus.configured).toBe(false);
    expect(arbitraryPathStatus.error).toMatch(/root project URL/i);

    const queryStatus = validateSupabaseConfig(
      'https://fsssixsaqpoqqexzbitj.supabase.co?foo=bar',
      'sb_publishable_test_key'
    );
    expect(queryStatus.configured).toBe(false);
    expect(queryStatus.error).toMatch(/query parameters/i);

    warnSpy.mockRestore();
  });
});

describe('Custom trip templates CRUD, RLS & atomic trip creation', () => {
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
    setSupabaseClientForTesting(harness.createClient());
  });

  afterEach(() => {
    setSupabaseClientForTesting(null);
    vi.restoreAllMocks();
  });

  it('enforces RLS isolation for private vs public templates across users', async () => {
    harness.setSession('user-a');
    const created = await createCustomTemplateInDb('user-a', {
      name: 'Alice Private Rajasthan',
      description: 'Private desert route',
      destination: 'Rajasthan',
      category: 'Cultural',
      mapTheme: 'coastal',
      baseCurrency: 'INR',
      estimatedBudget: 15000,
      durationDays: 3,
      visibility: 'private',
      daysMeta: [
        { label: 'Day 1', summary: 'Jaipur' },
        { label: 'Day 2', summary: 'Ajmer' },
        { label: 'Day 3', summary: 'Pushkar' },
      ],
      reusableLogistics: [],
      stops: [
        {
          dayNumber: 1,
          order: 0,
          name: 'Hawa Mahal',
          category: 'sightseeing',
          address: 'Jaipur',
          arrivalTime: '10:00',
          departureTime: '12:00',
          stayDuration: '2h',
          lat: 26.9239,
          lng: 75.8267,
          transitToNext: {
            mode: 'drive',
            durationLabel: '2h',
            distanceLabel: '130 km',
          },
        },
      ],
    });

    // User B cannot view, update, delete, or create trips from User A's private template
    harness.setSession('user-b');
    expect(await fetchCustomTemplatesFromDb()).toEqual([]);
    await expect(
      updateCustomTemplateInDb(created.id, {
        ...created,
        name: 'Hijacked Template',
      })
    ).rejects.toThrow(/not found|permission/i);
    await expect(deleteCustomTemplateInDb(created.id)).rejects.toThrow(
      /not found|permission/i
    );
    await expect(
      createTripFromTemplateInDb({
        templateId: created.id,
        title: 'Unauthorized Trip',
        destination: 'Rajasthan',
        startDate: '2027-04-01',
        endDate: '2027-04-03',
        baseCurrency: 'INR',
      })
    ).rejects.toThrow(/not found|access denied/i);
    expect(harness.db.trips).toHaveLength(0);

    // User A publishes template -> User B can read & use it, but still cannot modify or delete it
    harness.setSession('user-a');
    await updateCustomTemplateInDb(created.id, {
      ...created,
      visibility: 'public',
    });

    harness.setSession('user-b');
    const visibleToB = await fetchCustomTemplatesFromDb();
    expect(visibleToB).toHaveLength(1);
    expect(visibleToB[0].name).toBe('Alice Private Rajasthan');

    await expect(
      updateCustomTemplateInDb(created.id, {
        ...visibleToB[0],
        name: 'Bob Overwrite',
      })
    ).rejects.toThrow(/not found|permission/i);
    await expect(deleteCustomTemplateInDb(created.id)).rejects.toThrow(
      /not found|permission/i
    );

    const bTripId = await createTripFromTemplateInDb({
      templateId: created.id,
      title: 'Bob Public Copy',
      destination: 'Rajasthan',
      startDate: '2027-05-01',
      endDate: '2027-05-03',
      baseCurrency: 'INR',
    });
    expect(bTripId).toBeTruthy();

    // User A deletes template -> User B's already-created trip stays intact
    harness.setSession('user-a');
    await deleteCustomTemplateInDb(created.id);
    expect(await fetchCustomTemplatesFromDb()).toEqual([]);
    expect(harness.db.trips.find((t) => t.id === bTripId)).toBeTruthy();
  });

  it('saves trip as template without expenses/settlements, supports preview/edit/delete UI, and creates independent trips with recalculated dates', async () => {
    harness.setSession('user-a');
    const sourceTripId = await createTripInDb({
      title: 'Rajasthan Golden Route',
      subtitle: 'Heritage forts',
      region: 'Rajasthan',
      mapTheme: 'coastal',
      startDate: '2026-10-01',
      endDate: '2026-10-03',
      status: 'active',
      baseCurrency: 'INR',
      budget: 18000,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [
        { date: '2026-10-01', label: 'Day 1', summary: 'Jaipur' },
        { date: '2026-10-02', label: 'Day 2', summary: 'Ajmer' },
        { date: '2026-10-03', label: 'Day 3', summary: 'Pushkar' },
      ],
      stops: [],
      logistics: [],
      checklist: [],
    });

    await insertStopInDb(sourceTripId, {
      dayIndex: 0,
      order: 0,
      title: 'Jaipur Palace',
      category: 'sightseeing',
      address: 'Jaipur',
      arrivalTime: '10:00',
      departureTime: '13:00',
      confirmationCode: 'PRIVATE-CONFIRM-42',
      lat: 26.9258,
      lng: 75.8237,
      transitToNext: {
        mode: 'train',
        durationLabel: '2h',
        distanceLabel: '130 km',
        isEstimate: true,
        source: 'straight-line',
      },
    });
    await insertStopInDb(sourceTripId, {
      dayIndex: 1,
      order: 0,
      title: 'Ajmer Lake',
      category: 'activity',
      address: 'Ajmer',
      arrivalTime: '11:00',
      departureTime: '13:30',
      lat: 26.4499,
      lng: 74.6399,
    });
    await createExpenseInDb(
      {
        tripId: sourceTripId,
        title: 'Jaipur Hotel Fixed',
        amount: 9000,
        currency: 'INR',
        baseCurrency: 'INR',
        exchangeRateToBase: 1,
        amountInBase: 9000,
        date: '2026-10-01',
        category: 'Accommodation',
        paidById: 'user-a',
        splitType: 'equal',
        isFixedCost: true,
        splits: [{ memberId: 'user-a', amount: 9000 }],
      },
      'user-a'
    );

    const wsRender = renderCloudAppAt(`/trips/${sourceTripId}`);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Save as Template/i })
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Save as Template/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/Template Name/i)).toHaveValue(
        'Rajasthan Golden Route Template'
      );
    });

    // Verify Preview inside modal before saving (timeline + interactive map)
    fireEvent.click(screen.getByRole('button', { name: /Preview Template/i }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getAllByText('Jaipur Palace').length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText('Ajmer Lake').length).toBeGreaterThan(0);
    expect(
      within(dialog).queryByText('Jaipur Hotel Fixed')
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Template Details & Stops/i })
    );
    fireEvent.change(screen.getByLabelText(/Template Name/i), {
      target: { value: 'Jaipur Ajmer Reusable' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save Template$/i }));

    await waitFor(() => {
      expect(harness.db.trip_templates).toHaveLength(1);
      expect(harness.db.trip_template_stops).toHaveLength(2);
    });
    wsRender.unmount();

    // Open /templates -> My Templates -> Preview, Edit, Use Template
    renderCloudAppAt('/templates');

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /My Templates \(1\)/i })
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /My Templates \(1\)/i }));

    await waitFor(() => {
      expect(screen.getByText('Jaipur Ajmer Reusable')).toBeInTheDocument();
    });

    // Preview read-only modal
    fireEvent.click(screen.getByRole('button', { name: /^Preview$/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/Read-only template preview/i)
      ).toBeInTheDocument();
    });
    expect(
      within(screen.getByRole('dialog')).getAllByText('Jaipur Palace').length
    ).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /^Close$/i }));

    // Edit template name
    fireEvent.click(
      screen.getByRole('button', { name: /Edit Jaipur Ajmer Reusable/i })
    );
    fireEvent.change(screen.getByLabelText(/Template Name/i), {
      target: { value: 'Jaipur Ajmer Edited' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Save Template Changes/i })
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 3, name: 'Jaipur Ajmer Edited' })
      ).toBeInTheDocument();
    });

    // Use Template to create a brand-new trip with recalculated dates
    fireEvent.click(screen.getByRole('button', { name: /^Use Template$/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/New Trip Name/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/New Trip Name/i), {
      target: { value: 'Rajasthan 2027 Run' },
    });
    fireEvent.change(screen.getByLabelText(/Start Date/i), {
      target: { value: '2027-06-10' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Create Trip from Template/i })
    );

    await waitFor(() => {
      expect(harness.db.trips).toHaveLength(2);
    });

    const createdTrip = harness.db.trips.find(
      (t) => t.title === 'Rajasthan 2027 Run'
    );
    expect(createdTrip).toBeTruthy();
    expect(createdTrip!.id).not.toBe(sourceTripId);
    expect(createdTrip!.start_date).toBe('2027-06-10');
    expect(createdTrip!.end_date).toBe('2027-06-12');

    // New trip has brand-new stop IDs with preserved order & transport mode, and 0 copied expenses
    const copiedStops = harness.db.itinerary_stops.filter(
      (s) => s.trip_id === createdTrip!.id
    );
    expect(copiedStops).toHaveLength(2);
    expect(copiedStops[0]).toMatchObject({
      day_index: 0,
      sort_order: 0,
      title: 'Jaipur Palace',
      confirmation_code: null,
    });
    expect(
      (copiedStops[0].transit_to_next as { mode?: string } | null)?.mode
    ).toBe('train');
    expect(
      harness.db.expenses.filter((e) => e.trip_id === createdTrip!.id)
    ).toHaveLength(0);
    // Original template remains intact
    expect(harness.db.trip_templates[0].name).toBe('Jaipur Ajmer Edited');

    // Navigate back to /templates and delete the template with confirmation; created trip stays intact
    cleanup();
    renderCloudAppAt('/templates');
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /My Templates \(1\)/i })
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /My Templates \(1\)/i }));
    fireEvent.click(
      screen.getByRole('button', { name: /Delete Jaipur Ajmer Edited/i })
    );
    fireEvent.click(screen.getByRole('button', { name: /^Delete Template$/i }));

    await waitFor(() => {
      expect(harness.db.trip_templates).toHaveLength(0);
      expect(harness.db.trip_template_stops).toHaveLength(0);
    });
    expect(
      harness.db.trips.find((t) => t.id === createdTrip!.id)
    ).toBeTruthy();
  });
});

describe('P0-3 & P0-4 Cloud Mode regression suite', () => {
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
      email: 'charlie@tripsplit.dev',
      password: 'password123',
      name: 'Charlie Member',
    });
    setSupabaseClientForTesting(harness.createClient());
    setProductionModeForTesting(false);
    setSupabaseConfigOverrideForTesting({
      url: 'https://test.supabase.co',
      anonKey: 'test-anon-key',
    });
  });

  afterEach(() => {
    cleanup();
    setSupabaseClientForTesting(null);
    setSupabaseConfigOverrideForTesting(null);
    setProductionModeForTesting(false);
  });

  it('persists Cloud Mode itinerary updates, transport mode changes, reordering, and stop deletion accurately', async () => {
    harness.setSession('user-a');
    const tripId = await createTripInDb({
      title: 'Swiss Rail Loop',
      subtitle: 'Zurich & Lucerne',
      region: 'Switzerland',
      mapTheme: 'alpine',
      startDate: '2026-08-01',
      endDate: '2026-08-03',
      status: 'active',
      baseCurrency: 'CHF',
      budget: 2000,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [
        { date: '2026-08-01', label: 'Day 1', summary: 'Arrival' },
        { date: '2026-08-02', label: 'Day 2', summary: 'Lakes' },
      ],
      stops: [],
      logistics: [],
      checklist: [],
    });

    const stop1 = await insertStopInDb(tripId, {
      dayIndex: 0,
      order: 0,
      title: 'Zurich HB',
      category: 'transit',
      address: 'Bahnhofplatz, Zurich',
      arrivalTime: '09:00',
      departureTime: '10:00',
      lat: 47.3779,
      lng: 8.5402,
      transitToNext: {
        mode: 'drive',
        durationLabel: '50m',
        distanceLabel: '52 km',
      },
    });
    const stop2 = await insertStopInDb(tripId, {
      dayIndex: 0,
      order: 1,
      title: 'Lucerne Chapel',
      category: 'activity',
      address: 'Kapellbrucke, Lucerne',
      arrivalTime: '11:00',
      departureTime: '13:00',
      lat: 47.0516,
      lng: 8.3075,
    });

    renderCloudAppAt(`/trips/${tripId}`);

    await waitFor(() => {
      expect(screen.getAllByText('Zurich HB').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Lucerne Chapel').length).toBeGreaterThan(0);
    });

    // 1. Update stop title via AddStopModal opened from Edit button -> persisted to Supabase
    fireEvent.click(screen.getByLabelText('Edit Zurich HB'));
    const titleInput = await screen.findByLabelText(/Place or Activity Name/i);
    fireEvent.change(titleInput, { target: { value: 'Zurich Old Town' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Stop Changes/i }));

    await waitFor(() => {
      expect(screen.getAllByText('Zurich Old Town').length).toBeGreaterThan(0);
    });
    await waitFor(() => {
      const dbStop1 = harness.db.itinerary_stops.find((s) => s.id === stop1.id);
      expect(dbStop1?.title).toBe('Zurich Old Town');
    });

    // 2. Update transport mode on first stop -> persisted without stale closure
    const modeSelect = screen.getByLabelText('Travel mode to next stop');
    fireEvent.change(modeSelect, { target: { value: 'train' } });

    await waitFor(() => {
      const dbStop1 = harness.db.itinerary_stops.find((s) => s.id === stop1.id);
      expect(
        (dbStop1?.transit_to_next as { mode?: string } | null)?.mode
      ).toBe('train');
    });

    // 3. Reorder stops (move second stop up to index 0) -> persisted order_index in DB
    const moveUpButtons = screen.getAllByLabelText('Move stop up');
    fireEvent.click(moveUpButtons[1]);

    await waitFor(() => {
      const dbStop2 = harness.db.itinerary_stops.find((s) => s.id === stop2.id);
      const dbStop1 = harness.db.itinerary_stops.find((s) => s.id === stop1.id);
      expect(dbStop2?.sort_order).toBe(0);
      expect(dbStop1?.sort_order).toBe(1);
    });

    // 4. Delete stop -> confirm dialog -> removed in DB and remaining stops reindexed to 0
    fireEvent.click(screen.getByLabelText('Delete Zurich Old Town'));
    const confirmRemoveBtn = await screen.findByRole('button', {
      name: /Remove Stop/i,
    });
    fireEvent.click(confirmRemoveBtn);

    await waitFor(() => {
      expect(harness.db.itinerary_stops).toHaveLength(1);
      expect(harness.db.itinerary_stops[0].id).toBe(stop2.id);
      expect(harness.db.itinerary_stops[0].sort_order).toBe(0);
    });
    expect(screen.queryByLabelText('Edit Zurich Old Town')).not.toBeInTheDocument();
    expect(screen.getByText('Stop removed')).toBeInTheDocument();

    // 5. Forced 0-row delete on remaining stop -> shows error, no false success toast, preserves local stop
    harness.forceZeroRowMutationTables.add('itinerary_stops');
    fireEvent.click(screen.getByLabelText('Delete Lucerne Chapel'));
    const confirmSecondBtn = await screen.findByRole('button', {
      name: /Remove Stop/i,
    });
    fireEvent.click(confirmSecondBtn);

    await waitFor(() => {
      expect(screen.getByText('Could not delete stop')).toBeInTheDocument();
    });
    expect(harness.db.itinerary_stops).toHaveLength(1);
    expect(screen.getAllByText('Lucerne Chapel').length).toBeGreaterThan(0);
    harness.forceZeroRowMutationTables.delete('itinerary_stops');
  });

  it('prevents unauthorized expense/settlement mutations in UI and DB and avoids false success toasts on 0-row responses', async () => {
    harness.setSession('user-a');
    const tripId = await createTripInDb({
      title: 'Kyoto Group Trip',
      subtitle: 'Autumn temples',
      region: 'Japan',
      mapTheme: 'coastal',
      startDate: '2026-09-01',
      endDate: '2026-09-05',
      status: 'active',
      baseCurrency: 'USD',
      budget: 3000,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [{ date: '2026-09-01', label: 'Day 1', summary: 'Arrival' }],
      stops: [],
      logistics: [],
      checklist: [],
    });

    const invite = await createTripInviteInDb(tripId, 'user-a', { role: 'member' });
    harness.setSession('user-b');
    await acceptTripInviteInDb(invite.code);
    harness.setSession('user-c');
    await acceptTripInviteInDb(invite.code);

    // Alice creates expense paid by Alice
    harness.setSession('user-a');
    const aliceExp = await createExpenseInDb(
      {
        tripId,
        title: 'Alice Hotel Deposit',
        amount: 300,
        currency: 'USD',
        baseCurrency: 'USD',
        exchangeRateToBase: 1,
        amountInBase: 300,
        category: 'Accommodation',
        date: '2026-09-01',
        paidById: 'user-a',
        splitType: 'equal',
        splits: [
          { memberId: 'user-a', amount: 100 },
          { memberId: 'user-b', amount: 100 },
          { memberId: 'user-c', amount: 100 },
        ],
      },
      'user-a'
    );

    // Bob creates expense paid by Bob, plus a pending settlement Bob -> Charlie
    harness.setSession('user-b');
    const bobExp = await createExpenseInDb(
      {
        tripId,
        title: 'Bob Train Tickets',
        amount: 90,
        currency: 'USD',
        baseCurrency: 'USD',
        exchangeRateToBase: 1,
        amountInBase: 90,
        category: 'Transport',
        date: '2026-09-01',
        paidById: 'user-b',
        splitType: 'equal',
        splits: [
          { memberId: 'user-a', amount: 30 },
          { memberId: 'user-b', amount: 30 },
          { memberId: 'user-c', amount: 30 },
        ],
      },
      'user-b'
    );

    const settlement = await createSettlementInDb(
      {
        tripId,
        fromMemberId: 'user-b',
        toMemberId: 'user-c',
        amount: 50,
        currency: 'USD',
        baseCurrency: 'USD',
        exchangeRateToBase: 1,
        amountInBase: 50,
        method: 'Cash',
        date: '2026-09-02',
        status: 'pending',
      },
      'user-b'
    );

    // DB level checks: Bob (payer, non-admin) CANNOT confirm; Charlie (recipient, non-creator/payer/admin) CANNOT delete
    harness.setSession('user-b');
    await expect(confirmSettlementInDb(settlement.id, 'user-b')).rejects.toThrow(
      /only the payment recipient or a trip admin can confirm/i
    );

    harness.setSession('user-c');
    await expect(deleteSettlementInDb(settlement.id)).rejects.toThrow(
      /permission to delete/i
    );

    // Force 0-row PostgREST response for expenses delete even if session matches -> repository throws
    harness.setSession('user-a');
    harness.forceZeroRowMutationTables.add('expenses');
    await expect(deleteExpenseInDb(aliceExp.id)).rejects.toThrow(
      /permission to delete/i
    );
    harness.forceZeroRowMutationTables.delete('expenses');
    expect(harness.db.expenses).toHaveLength(2);

    // UI check on ExpensesPage as Bob: cannot edit/delete Alice's expense, can edit/delete his own
    harness.setSession('user-b');
    const expView = renderCloudAppAt('/expenses');
    await waitFor(() => {
      expect(screen.getAllByText('Alice Hotel Deposit').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Bob Train Tickets').length).toBeGreaterThan(0);
    });
    expect(screen.queryByLabelText('Edit Alice Hotel Deposit')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Delete Alice Hotel Deposit')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Edit Bob Train Tickets')).toBeInTheDocument();
    expect(screen.getByLabelText('Delete Bob Train Tickets')).toBeInTheDocument();

    // Test 0-row mutation via UI on Bob's own expense -> no false success toast & item remains
    harness.forceZeroRowMutationTables.add('expenses');
    fireEvent.click(screen.getByLabelText('Delete Bob Train Tickets'));
    const confirmDialog = await screen.findByRole('dialog');
    const confirmExpenseBtn = within(confirmDialog).getByRole('button', {
      name: /^Delete$/i,
    });
    fireEvent.click(confirmExpenseBtn);

    await waitFor(() => {
      expect(screen.getByText('Could not delete expense')).toBeInTheDocument();
    });
    expect(screen.queryByText('Expense deleted')).not.toBeInTheDocument();
    expect(screen.getAllByText('Bob Train Tickets').length).toBeGreaterThan(0);
    expect(harness.db.expenses.some((e) => e.id === bobExp.id)).toBe(true);
    harness.forceZeroRowMutationTables.delete('expenses');
    expView.unmount();

    // UI check on BalancesAndSettlements as Bob (payer, non-admin): Confirm is hidden, Delete is visible
    harness.setSession('user-b');
    const bobBalView = renderCloudAppAt(`/trips/${tripId}?tab=expenses`);
    await waitFor(() => {
      expect(screen.getByText(/Settlement History/i)).toBeInTheDocument();
    });
    expect(screen.queryByLabelText('Confirm settlement from Bob')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Delete settlement from Bob')).toBeInTheDocument();
    bobBalView.unmount();

    // UI check on BalancesAndSettlements as Charlie (recipient, non-admin, non-creator/payer):
    // Confirm IS visible, Delete IS hidden
    harness.setSession('user-c');
    renderCloudAppAt(`/trips/${tripId}?tab=expenses`);
    await waitFor(() => {
      expect(screen.getByLabelText('Confirm settlement from Bob')).toBeInTheDocument();
    });
    expect(screen.queryByLabelText('Delete settlement from Bob')).not.toBeInTheDocument();

    // Force 0-row mutation when Charlie clicks Confirm -> error toast, no false success toast, still pending
    harness.forceZeroRowMutationTables.add('settlements');
    fireEvent.click(screen.getByLabelText('Confirm settlement from Bob'));

    await waitFor(() => {
      expect(screen.getByText('Cannot confirm settlement')).toBeInTheDocument();
    });
    expect(screen.queryByText('Settlement confirmed')).not.toBeInTheDocument();
    expect(harness.db.settlements[0].status).toBe('pending');
    expect(screen.getByLabelText('Confirm settlement from Bob')).toBeInTheDocument();
    harness.forceZeroRowMutationTables.delete('settlements');

    // Now allow DB update -> Charlie confirms successfully
    fireEvent.click(screen.getByLabelText('Confirm settlement from Bob'));
    await waitFor(() => {
      expect(screen.getByText('Settlement confirmed')).toBeInTheDocument();
    });
    expect(harness.db.settlements[0].status).toBe('confirmed');
  });

  it('shows helpful onboarding & empty states across all routes when a Cloud Mode user has 0 trips and guards failed QuickExpenseModal persistence', async () => {
    harness.setSession('user-a');

    // Dashboard shows onboarding steps + Join CTA
    const dashView = renderCloudAppAt('/');
    await waitFor(() => {
      expect(screen.getByText('No trips yet')).toBeInTheDocument();
    });
    expect(
      screen.getByRole('button', { name: /Join via Invite Code/i })
    ).toBeInTheDocument();
    expect(screen.getByText(/1\. Create or Join/i)).toBeInTheDocument();
    dashView.unmount();

    // Balances & Settlement routes must never show blank content with 0 trips
    const balView = renderCloudAppAt('/balances');
    await waitFor(() => {
      expect(screen.getByText('No member balances yet')).toBeInTheDocument();
    });
    expect(
      screen.getAllByRole('button', { name: /Create New Trip/i }).length
    ).toBeGreaterThanOrEqual(2);
    balView.unmount();

    const setView = renderCloudAppAt('/settlement');
    await waitFor(() => {
      expect(screen.getByText('No settlements to plan yet')).toBeInTheDocument();
    });
    setView.unmount();

    const anaView = renderCloudAppAt('/analytics');
    await waitFor(() => {
      expect(screen.getByText('No trip data to analyze yet')).toBeInTheDocument();
    });
    anaView.unmount();

    // Seed 1 trip and verify failed expense save keeps QuickExpenseModal open with user-friendly error & no false success toast
    const tripId = await createTripInDb({
      title: 'Polish Check Trip',
      subtitle: 'Error check',
      region: 'India',
      mapTheme: 'metro',
      startDate: '2026-10-10',
      endDate: '2026-10-12',
      status: 'active',
      baseCurrency: 'INR',
      budget: 5000,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [{ date: '2026-10-10', label: 'Oct 10', summary: 'Day 1' }],
      stops: [],
      logistics: [],
      checklist: [],
    });

    harness.failExpenseInsert = true;
    renderCloudAppAt(`/trips/${tripId}?tab=expenses`);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: 'Polish Check Trip' })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Add Expense/i })[0]);
    const descInput = await screen.findByLabelText(/Description/i);
    fireEvent.change(descInput, { target: { value: 'Airport Cab' } });
    fireEvent.change(screen.getByLabelText(/^Amount/i), {
      target: { value: '450' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Expense/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/You do not have permission to perform this action/i)
      ).toBeInTheDocument();
    });
    expect(screen.queryByText('Expense added')).not.toBeInTheDocument();
    // Modal stayed open and retained user input
    expect(
      (screen.getByLabelText(/Description/i) as HTMLInputElement).value
    ).toBe('Airport Cab');
    expect(harness.db.expenses).toHaveLength(0);
  });

  it('guards unauthorized expense updates, failed settlement creation, duplicate confirmation, and non-fatal activity failures in Cloud Mode', async () => {
    harness.setSession('user-a');
    const tripId = await createTripInDb({
      title: 'Settlement & Auth Audit Trip',
      subtitle: 'Edge validation',
      region: 'India',
      mapTheme: 'coastal',
      startDate: '2026-10-01',
      endDate: '2026-10-04',
      status: 'active',
      baseCurrency: 'INR',
      budget: 10000,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [{ date: '2026-10-01', label: 'Oct 1', summary: 'Day 1' }],
      stops: [],
      logistics: [],
      checklist: [],
    });

    const invite = await createTripInviteInDb(tripId, 'user-a', { role: 'member' });
    harness.setSession('user-b');
    await acceptTripInviteInDb(invite.code);

    // Alice adds an expense split equally between Alice & Bob
    harness.setSession('user-a');
    const aliceExp = await createExpenseInDb(
      {
        tripId,
        title: 'Heritage Villa',
        amount: 2000,
        currency: 'INR',
        baseCurrency: 'INR',
        exchangeRateToBase: 1,
        amountInBase: 2000,
        date: '2026-10-01',
        category: 'Accommodation',
        paidById: 'user-a',
        splitType: 'equal',
        splits: [
          { memberId: 'user-a', amount: 1000 },
          { memberId: 'user-b', amount: 1000 },
        ],
      },
      'user-a'
    );

    // Non-admin member Bob cannot update Alice's expense at DB level
    harness.setSession('user-b');
    await expect(
      updateExpenseInDb(aliceExp.id, {
        tripId,
        title: 'Tampered Expense',
        amount: 2000,
        currency: 'INR',
        baseCurrency: 'INR',
        exchangeRateToBase: 1,
        amountInBase: 2000,
        date: '2026-10-01',
        category: 'Accommodation',
        paidById: 'user-a',
        splitType: 'equal',
        splits: aliceExp.splits,
      })
    ).rejects.toThrow(/Not found|only expense creator/i);

    // Failed settlement creation keeps SettlementModal open with error and clears loading state
    harness.failSettlementInsert = true;
    const setView = renderCloudAppAt(`/trips/${tripId}?tab=expenses`);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Settle Up/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Settle Up/i }));
    const confirmBtn = await screen.findByRole('button', {
      name: /Confirm Settlement/i,
    });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(screen.getByText('Failed to record settlement')).toBeInTheDocument();
    });
    expect(screen.queryByText('Settlement confirmed')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirm Settlement/i })).not.toBeDisabled();
    expect(harness.db.settlements).toHaveLength(0);
    harness.failSettlementInsert = false;
    setView.unmount();

    // Non-fatal activity log failure must NOT cause confirmSettlement or addLogisticsItem to report error
    harness.setSession('user-b');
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
        method: 'Wise',
        date: '2026-10-02',
        status: 'pending',
      },
      'user-b'
    );

    harness.setSession('user-a');
    harness.failActivityInsert = true;
    let ctxRef: ReturnType<typeof useApp> | null = null;
    const CtxSpy = () => {
      ctxRef = useApp();
      return null;
    };

    const helperRender = render(
      <MemoryRouter initialEntries={[`/trips/${tripId}?tab=expenses`]}>
        <AppProvider>
          <CtxSpy />
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Confirm settlement from Bob')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText('Confirm settlement from Bob'));
    await waitFor(() => {
      expect(screen.getByText('Settlement confirmed')).toBeInTheDocument();
    });
    expect(screen.queryByText('Cannot confirm settlement')).not.toBeInTheDocument();
    expect(harness.db.settlements[0].status).toBe('confirmed');

    // Second confirm call on already-confirmed settlement is ignored (duplicate prevention)
    act(() => {
      ctxRef!.confirmSettlement(pendingSet.id);
    });
    expect(harness.db.settlements[0].status).toBe('confirmed');

    // Invalid direct financial mutations via context are rejected cleanly without DB writes
    let badExpResult = true;
    let badSetResult = true;
    await act(async () => {
      badExpResult = await ctxRef!.addOrUpdateExpense({
        tripId,
        title: 'Negative Check',
        amount: -50,
        currency: 'INR',
        baseCurrency: 'INR',
        exchangeRateToBase: 1,
        amountInBase: -50,
        date: '2026-10-02',
        category: 'Other',
        paidById: 'user-a',
        splitType: 'equal',
        splits: [{ memberId: 'user-a', amount: -50 }],
      });
      badSetResult = await ctxRef!.addSettlement({
        tripId,
        fromMemberId: 'user-a',
        toMemberId: 'user-a', // same member
        amount: 100,
        currency: 'INR',
        method: 'Cash',
        date: '2026-10-02',
        status: 'confirmed',
      });
    });
    expect(badExpResult).toBe(false);
    expect(badSetResult).toBe(false);
    expect(harness.db.expenses).toHaveLength(1);
    expect(harness.db.settlements).toHaveLength(1);

    // Non-fatal activity failure on addLogisticsItem still succeeds
    act(() => {
      ctxRef!.addLogisticsItem(tripId, {
        type: 'flight',
        direction: 'arrival',
        title: 'IndiGo 6E-102',
        provider: 'IndiGo',
        code: '6E102',
        confirmationNumber: 'XYZ789',
        startDateTime: '2026-10-01 08:00',
        endDateTime: '2026-10-01 10:15',
        origin: 'BLR',
        destination: 'GOI',
        status: 'Confirmed',
      });
    });
    await waitFor(() => {
      expect(screen.getByText('Booking added')).toBeInTheDocument();
    });
    expect(screen.queryByText('Failed to add booking')).not.toBeInTheDocument();
    expect(harness.db.travel_logistics).toHaveLength(1);

    harness.failActivityInsert = false;
    helperRender.unmount();
  });

  it('handles 0-row/RLS errors cleanly on trip delete, invite revoke, template delete, and moveStopToDay without unhandled rejections', async () => {
    harness.setSession('user-a');
    const tripId = await createTripInDb({
      title: 'Failure Guard Trip',
      subtitle: 'RLS & error coverage',
      region: 'Portugal',
      mapTheme: 'coastal',
      startDate: '2026-10-01',
      endDate: '2026-10-03',
      status: 'active',
      baseCurrency: 'EUR',
      budget: 1500,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [
        { date: '2026-10-01', label: 'Day 1', summary: 'Arrival' },
        { date: '2026-10-02', label: 'Day 2', summary: 'Explore' },
      ],
      stops: [],
      logistics: [],
      checklist: [],
    });
    await insertStopInDb(tripId, {
      dayIndex: 0,
      order: 0,
      title: 'Belem Tower',
      category: 'sightseeing',
      address: 'Lisbon',
      arrivalTime: '10:00',
      departureTime: '12:00',
    });
    await createTripInviteInDb(tripId, 'user-a', { role: 'member' });
    await createCustomTemplateInDb('user-a', {
      sourceTripId: null,
      name: 'Protected Lisbon Template',
      description: 'Test template',
      destination: 'Lisbon',
      category: 'Coastal',
      mapTheme: 'coastal',
      baseCurrency: 'EUR',
      estimatedBudget: 1200,
      durationDays: 2,
      visibility: 'private',
      daysMeta: [
        { label: 'Day 1', summary: 'Day 1' },
        { label: 'Day 2', summary: 'Day 2' },
      ],
      reusableLogistics: [],
      stops: [],
    });

    // 1. 0-row stop update during moveStopToDay does NOT create a phantom activity log
    const view1 = renderCloudAppAt(`/trips/${tripId}`);
    await waitFor(() => {
      expect(screen.getAllByText('Belem Tower').length).toBeGreaterThan(0);
    });
    const activityBefore = harness.db.activity_logs.length;
    harness.forceZeroRowMutationTables.add('itinerary_stops');
    fireEvent.change(screen.getByLabelText(/Move Belem Tower to day/i), {
      target: { value: '1' },
    });
    await waitFor(() => {
      expect(screen.getByText('Could not update stop')).toBeInTheDocument();
    });
    expect(harness.db.activity_logs.length).toBe(activityBefore);
    harness.forceZeroRowMutationTables.delete('itinerary_stops');

    // 2. 0-row invite revoke surfaces toast cleanly without unhandled rejection
    fireEvent.click(screen.getByRole('button', { name: /Invite Members/i }));
    const revokeBtn = await screen.findByRole('button', { name: /Revoke/i });
    harness.forceZeroRowMutationTables.add('trip_invites');
    fireEvent.click(revokeBtn);
    await waitFor(() => {
      expect(screen.getByText('Could not revoke invite')).toBeInTheDocument();
    });
    expect(harness.db.trip_invites[0].revoked_at).toBeNull();
    harness.forceZeroRowMutationTables.delete('trip_invites');
    fireEvent.keyDown(window, { key: 'Escape' });

    // 3. 0-row trip delete surfaces error and keeps trip intact
    harness.forceZeroRowMutationTables.add('trips');
    fireEvent.click(screen.getByRole('button', { name: /Delete trip/i }));
    const deleteDialog = await screen.findByRole('dialog');
    fireEvent.click(within(deleteDialog).getByRole('button', { name: /Delete Trip/i }));
    await waitFor(() => {
      expect(screen.getByText('Only trip admins can delete trips')).toBeInTheDocument();
    });
    expect(harness.db.trips).toHaveLength(1);
    harness.forceZeroRowMutationTables.delete('trips');
    view1.unmount();

    // 4. 0-row template delete inside GuidesPage surfaces toast cleanly and keeps template intact
    renderCloudAppAt('/templates');
    fireEvent.click(await screen.findByRole('button', { name: /My Templates \(1\)/i }));
    fireEvent.click(await screen.findByLabelText('Delete Protected Lisbon Template'));
    const tplDialog = await screen.findByRole('dialog');
    harness.forceZeroRowMutationTables.add('trip_templates');
    fireEvent.click(within(tplDialog).getByRole('button', { name: /Delete Template/i }));
    await waitFor(() => {
      expect(screen.getByText('Could not delete template')).toBeInTheDocument();
    });
    expect(harness.db.trip_templates).toHaveLength(1);
    harness.forceZeroRowMutationTables.delete('trip_templates');
  });

  it('redirects immediately after login without blocking on slow workspace queries, handles failure & retry, sanitizes redirect params, and clears logout state', async () => {
    // 1. Redirect parameter sanitization prevents external URLs and /login|/register|/auth/callback loops
    expect(sanitizeNextPath(null)).toBe('/');
    expect(sanitizeNextPath('https://evil.example.com/steal')).toBe('/');
    expect(sanitizeNextPath('//evil.example.com')).toBe('/');
    expect(sanitizeNextPath('/\\evil.example.com')).toBe('/');
    expect(sanitizeNextPath('/login')).toBe('/');
    expect(sanitizeNextPath('/login?redirect=%2F')).toBe('/');
    expect(sanitizeNextPath('/register')).toBe('/');
    expect(sanitizeNextPath('/auth/callback?next=%2Ftrips')).toBe('/');
    expect(sanitizeNextPath('/trips/trip-1?tab=expenses#ledger')).toBe(
      '/trips/trip-1?tab=expenses#ledger'
    );

    harness.setSession('user-a');
    const createdTripId = await createTripInDb({
      title: 'Slow Load Coastal Trip',
      subtitle: 'Async hydration check',
      region: 'Croatia',
      mapTheme: 'coastal',
      startDate: '2027-06-01',
      endDate: '2027-06-04',
      status: 'upcoming',
      baseCurrency: 'EUR',
      budget: 2400,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [{ date: '2027-06-01', label: 'Day 1', summary: 'Split' }],
      stops: [],
      logistics: [],
      checklist: [],
    });
    harness.setSession(null);

    // 2. Simulate GoTrueClient awaiting onAuthStateChange listeners while workspace trips fetch is slow
    let releaseTrips!: () => void;
    harness.awaitAuthListenersOnSignIn = true;
    harness.tripsSelectGate = () =>
      new Promise<void>((resolve) => {
        releaseTrips = resolve;
      });

    const firstMount = renderCloudAppAt('/trips');
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
      ).toBeInTheDocument();
    });

    // Wrong password displays error, resets Signing In… loading state, and allows retry
    fireEvent.change(screen.getByLabelText(/^Email$/i), {
      target: { value: 'alice@tripsplit.dev' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'wrong-pass' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /Invalid login credentials/i
      );
    });
    const retrySignInBtn = screen.getByRole('button', { name: /^Sign In$/i });
    expect(retrySignInBtn).toBeEnabled();
    expect(screen.queryByText(/Signing In…/i)).not.toBeInTheDocument();

    // Valid password redirects to /trips immediately while trips query is STILL pending
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'password123' },
    });
    fireEvent.click(retrySignInBtn);

    // Auth page must never expose workspace chrome during submission
    expect(screen.queryByRole('button', { name: /Sync workspace/i })).toBeNull();

    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
      ).not.toBeInTheDocument();
      expect(screen.getByLabelText('Loading trips')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Signing In…/i)).not.toBeInTheDocument();
    // Real profile name renders immediately in header rather than falling back to "Traveler"
    expect(screen.queryByText('Traveler')).not.toBeInTheDocument();

    // Releasing workspace fetch finishes rendering Alice's trips cleanly
    releaseTrips();
    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          level: 2,
          name: /My Trips & Collaborative Routes/i,
        })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('heading', {
          level: 3,
          name: 'Slow Load Coastal Trip',
        })
      ).toBeInTheDocument();
    });

    // 3. Logout clears session & workspace data, blocks protected routes, and lets Bob sign in cleanly
    harness.tripsSelectGate = null;
    fireEvent.click(
      screen.getByRole('button', { name: /Account and perspective switcher/i })
    );
    fireEvent.click(screen.getByRole('button', { name: /^Sign Out$/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
      ).toBeInTheDocument();
    });
    expect(screen.queryByText('Slow Load Coastal Trip')).not.toBeInTheDocument();
    firstMount.unmount();

    // Direct access / refresh on protected trip route while logged out redirects cleanly
    const blockedTripMount = renderCloudAppAt(`/trips/${createdTripId}`);
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
      ).toBeInTheDocument();
    });
    expect(screen.queryByText('Slow Load Coastal Trip')).not.toBeInTheDocument();
    blockedTripMount.unmount();

    // Unsafe ?redirect=/login must default cleanly to Dashboard (/) rather than looping on /login
    renderCloudAppAt('/login?redirect=%2Flogin');
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
      ).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/^Email$/i), {
      target: { value: 'bob@tripsplit.dev' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Welcome back, Bob/i })
      ).toBeInTheDocument();
      expect(screen.getByText('No trips yet')).toBeInTheDocument();
    });
    expect(screen.queryByText('Slow Load Coastal Trip')).not.toBeInTheDocument();
  });

  it('ignores stale in-flight Account A loadCloudWorkspace responses after logout and Account B sign-in', async () => {
    // 1. Seed Account A with private trip, expense, and settlement (Account B has 0 trips)
    harness.setSession('user-a');
    const aliceTripId = await createTripInDb({
      title: 'Alice Stale Sahara Trip',
      subtitle: 'Private expedition',
      region: 'Morocco',
      mapTheme: 'coastal',
      startDate: '2027-07-01',
      endDate: '2027-07-03',
      status: 'active',
      baseCurrency: 'USD',
      budget: 1800,
      memberIds: ['user-a'],
      accentColor: '#3B5BDB',
      days: [{ date: '2027-07-01', label: 'Day 1', summary: 'Arrival' }],
      stops: [],
      logistics: [],
      checklist: [],
    });
    await createExpenseInDb(
      {
        tripId: aliceTripId,
        title: 'Alice Sahara Jeep',
        amount: 180,
        currency: 'USD',
        baseCurrency: 'USD',
        exchangeRateToBase: 1,
        amountInBase: 180,
        date: '2027-07-01',
        category: 'Transport',
        paidById: 'user-a',
        splitType: 'equal',
        splits: [{ memberId: 'user-a', amount: 180 }],
      },
      'user-a'
    );
    harness.db.settlements.push({
      id: harness.nextId('set'),
      trip_id: aliceTripId,
      from_member_id: 'user-a',
      to_member_id: 'user-a',
      amount_minor: 5000,
      currency: 'USD',
      base_currency: 'USD',
      exchange_rate_to_base: 1,
      amount_in_base_minor: 5000,
      settled_date: '2027-07-02',
      method: 'Wise',
      note: 'Alice stale settlement',
      status: 'confirmed',
      created_by: 'user-a',
      created_at: '2027-07-02T00:00:00Z',
    });
    harness.setSession(null);

    const WorkspaceStateProbe: React.FC = () => {
      const {
        isAuthenticated,
        authLoading,
        dataLoading,
        currentUserId,
        members,
        trips,
        expenses,
        settlements,
      } = useApp();
      return (
        <div>
          <span data-testid="probe-auth">{String(isAuthenticated)}</span>
          <span data-testid="probe-auth-loading">{String(authLoading)}</span>
          <span data-testid="probe-data-loading">{String(dataLoading)}</span>
          <span data-testid="probe-user-id">{currentUserId}</span>
          <span data-testid="probe-member-ids">
            {members.map((m) => m.id).join(',')}
          </span>
          <span data-testid="probe-member-names">
            {members.map((m) => m.name).join(',')}
          </span>
          <span data-testid="probe-trips-count">{trips.length}</span>
          <span data-testid="probe-expenses-count">{expenses.length}</span>
          <span data-testid="probe-settlements-count">
            {settlements.length}
          </span>
        </div>
      );
    };

    // Hold ONLY Account A's trips query pending while allowing Account B's query to complete normally
    let releaseAccountATrips!: () => void;
    let accountATripsHeld = false;
    let accountAFollowupProfilesQueried = false;
    let trackStaleFollowup = false;

    harness.awaitAuthListenersOnSignIn = true;
    harness.tripsSelectGate = (uid) => {
      if (uid === 'user-a') {
        accountATripsHeld = true;
        return new Promise<void>((resolve) => {
          releaseAccountATrips = resolve;
        });
      }
      return Promise.resolve();
    };
    harness.onQueryExecuted = ({ table, op }) => {
      if (trackStaleFollowup && op === 'select' && table === 'profiles') {
        accountAFollowupProfilesQueried = true;
      }
    };

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppProvider>
          <AppRoutes />
          <WorkspaceStateProbe />
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
      ).toBeInTheDocument();
    });

    // 2. Sign in as Account A -> loadCloudWorkspace('user-a') starts and blocks on tripsSelectGate('user-a')
    fireEvent.change(screen.getByLabelText(/^Email$/i), {
      target: { value: 'alice@tripsplit.dev' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(accountATripsHeld).toBe(true);
      expect(screen.getByTestId('probe-auth')).toHaveTextContent('true');
      expect(screen.getByTestId('probe-user-id')).toHaveTextContent('user-a');
      expect(screen.getByTestId('probe-data-loading')).toHaveTextContent('true');
      expect(screen.getByLabelText('Loading workspace')).toBeInTheDocument();
    });

    // 3. Sign out Account A while Account A's trips query remains pending
    fireEvent.click(
      screen.getByRole('button', { name: /Account and perspective switcher/i })
    );
    fireEvent.click(screen.getByRole('button', { name: /^Sign Out$/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Sign in to TripSplit/i })
      ).toBeInTheDocument();
      expect(screen.getByTestId('probe-auth')).toHaveTextContent('false');
      expect(screen.getByTestId('probe-data-loading')).toHaveTextContent('false');
      expect(screen.getByTestId('probe-user-id')).toHaveTextContent('');
    });

    // Clear prior login/logout toast notifications before Account B signs in
    screen
      .queryAllByRole('button', { name: 'Dismiss notification' })
      .forEach((btn) => fireEvent.click(btn));

    // 4. Sign in as Account B on the same mounted provider and confirm empty workspace loads
    fireEvent.change(screen.getByLabelText(/^Email$/i), {
      target: { value: 'bob@tripsplit.dev' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 2, name: /Welcome back, Bob/i })
      ).toBeInTheDocument();
      expect(screen.getByText('No trips yet')).toBeInTheDocument();
      expect(screen.getByTestId('probe-data-loading')).toHaveTextContent('false');
    });

    expect(screen.getByTestId('probe-auth')).toHaveTextContent('true');
    expect(screen.getByTestId('probe-auth-loading')).toHaveTextContent('false');
    expect(screen.getByTestId('probe-user-id')).toHaveTextContent('user-b');
    expect(screen.getByTestId('probe-member-ids')).toHaveTextContent('user-b');
    expect(screen.getByTestId('probe-member-names')).toHaveTextContent('Bob Member');
    expect(screen.getByTestId('probe-trips-count')).toHaveTextContent('0');
    expect(screen.getByTestId('probe-expenses-count')).toHaveTextContent('0');
    expect(screen.getByTestId('probe-settlements-count')).toHaveTextContent('0');

    // 5. Resolve Account A's delayed trips query after Account B is active and verify full isolation
    trackStaleFollowup = true;
    releaseAccountATrips();

    await waitFor(() => {
      expect(accountAFollowupProfilesQueried).toBe(true);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Account B's trips, members, expenses, settlements, loading, and auth state remain intact
    expect(screen.getByTestId('probe-trips-count')).toHaveTextContent('0');
    expect(screen.getByTestId('probe-member-ids')).toHaveTextContent('user-b');
    expect(screen.getByTestId('probe-member-names')).toHaveTextContent(
      /^Bob Member$/
    );
    expect(screen.getByTestId('probe-expenses-count')).toHaveTextContent('0');
    expect(screen.getByTestId('probe-settlements-count')).toHaveTextContent('0');
    expect(screen.getByTestId('probe-auth')).toHaveTextContent('true');
    expect(screen.getByTestId('probe-auth-loading')).toHaveTextContent('false');
    expect(screen.getByTestId('probe-data-loading')).toHaveTextContent('false');
    expect(screen.getByTestId('probe-user-id')).toHaveTextContent('user-b');

    expect(
      screen.getByRole('heading', { level: 2, name: /Welcome back, Bob/i })
    ).toBeInTheDocument();
    expect(screen.getByText('No trips yet')).toBeInTheDocument();
    expect(screen.getByText(/Across 0 shared expenses/i)).toBeInTheDocument();
    expect(screen.getByText(/Owed \$0\.00 · You owe \$0\.00/i)).toBeInTheDocument();
    expect(screen.queryByText('Alice Stale Sahara Trip')).not.toBeInTheDocument();
    expect(screen.queryByText('Alice Sahara Jeep')).not.toBeInTheDocument();
    expect(within(screen.getByRole('banner')).queryByText(/Alice/i)).toBeNull();
    expect(within(screen.getByRole('main')).queryByText(/Alice/i)).toBeNull();
  });
});
