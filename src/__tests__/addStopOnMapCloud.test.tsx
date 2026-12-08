// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React, { useEffect } from 'react';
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

type MapHandlers = {
  click?: (e: { latlng: { lat: number; lng: number } }) => void;
};

const leafletHarness = {
  handlers: null as MapHandlers | null,
  listenerMountCount: 0,
  listenerUnmountCount: 0,
  isListenerActive: false,
};

const mockMapInstance = {
  fitBounds: vi.fn(),
  setView: vi.fn(),
  invalidateSize: vi.fn(),
  getBounds: () => ({ contains: () => true }),
  panTo: vi.fn(),
  getContainer: () => document.createElement('div'),
};

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children?: React.ReactNode }) => (
    <div data-testid="mock-leaflet-map">{children}</div>
  ),
  TileLayer: () => null,
  Polyline: ({
    positions,
    pathOptions,
  }: {
    positions: [number, number][];
    pathOptions?: { color?: string };
  }) => (
    <div
      data-testid="mock-polyline"
      data-color={pathOptions?.color ?? ''}
      data-points={positions.length}
    />
  ),
  Marker: ({
    position,
    icon,
    eventHandlers,
    children,
  }: {
    position: [number, number];
    icon?: { options?: { html?: string } };
    eventHandlers?: { click?: () => void };
    children?: React.ReactNode;
  }) => {
    const html = icon?.options?.html ?? '';
    const isDraft = html.includes('>+');
    return (
      <button
        type="button"
        data-testid={isDraft ? 'draft-map-pin' : 'stop-map-pin'}
        data-lat={position[0]}
        data-lng={position[1]}
        onClick={() => eventHandlers?.click?.()}
      >
        <span>{isDraft ? 'Draft Pin' : 'Stop Pin'}</span>
        {children}
      </button>
    );
  },
  Popup: ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  ),
  useMap: () => mockMapInstance,
  useMapEvents: (handlers: MapHandlers) => {
    useEffect(() => {
      leafletHarness.handlers = handlers;
      leafletHarness.listenerMountCount += 1;
      leafletHarness.isListenerActive = true;
      return () => {
        leafletHarness.listenerUnmountCount += 1;
        leafletHarness.isListenerActive = false;
        if (leafletHarness.handlers === handlers) {
          leafletHarness.handlers = null;
        }
      };
    }, [handlers]);
    return {};
  },
}));

import { AppProvider } from '../context/AppContext';
import { AppRoutes } from '../App';
import {
  setProductionModeForTesting,
  setSupabaseClientForTesting,
  setSupabaseConfigOverrideForTesting,
} from '../lib/supabase';
import { clearGeoCachesForTesting } from '../utils/geo';

function createCloudMapSupabaseMock() {
  let idSeq = 10;
  let stopInsertCount = 0;
  let failStopInsert = false;
  let resolvePendingInsert: (() => void) | null = null;
  let delayNextInsert = false;

  const db: Record<string, Array<Record<string, unknown>>> = {
    profiles: [
      {
        id: 'user-a',
        name: 'Alice Organizer',
        short_name: 'Alice',
        email: 'alice@tripsplit.dev',
        avatar_color: '#3B5BDB',
        avatar_text: 'AL',
        preferred_currency: 'INR',
        language: 'en',
        created_at: '2026-06-01T00:00:00Z',
        updated_at: '2026-06-01T00:00:00Z',
      },
    ],
    trips: [
      {
        id: 'trip-cloud-map',
        title: 'Jaipur Cloud Circuit',
        subtitle: 'Pink City Exploration',
        region: 'Rajasthan, India',
        map_theme: 'metro',
        start_date: '2027-02-10',
        end_date: '2027-02-12',
        status: 'active',
        base_currency: 'INR',
        budget: 25000,
        created_by: 'user-a',
        accent_color: '#3B5BDB',
        days: [
          { date: '2027-02-10', label: 'Day 1', summary: 'Old City' },
          { date: '2027-02-11', label: 'Day 2', summary: 'Forts' },
        ],
        created_at: '2026-06-01T00:00:00Z',
        updated_at: '2026-06-01T00:00:00Z',
      },
    ],
    trip_members: [
      {
        id: 'tm-1',
        trip_id: 'trip-cloud-map',
        user_id: 'user-a',
        role: 'admin',
        status: 'active',
        joined_at: '2026-06-01T00:00:00Z',
        left_at: null,
      },
    ],
    trip_invites: [],
    itinerary_stops: [
      {
        id: 'stop-existing-1',
        trip_id: 'trip-cloud-map',
        day_index: 0,
        sort_order: 0,
        title: 'Jaipur Junction',
        category: 'transit',
        address: 'Station Rd, Jaipur',
        arrival_time: '08:30',
        departure_time: '09:00',
        notes: 'Morning train arrival',
        confirmation_code: null,
        lat: 26.9196,
        lng: 75.7878,
        transit_to_next: null,
        created_at: '2026-06-01T00:00:00Z',
        updated_at: '2026-06-01T00:00:00Z',
      },
    ],
    travel_logistics: [],
    checklist_items: [],
    expenses: [],
    expense_splits: [],
    settlements: [],
    activity_logs: [],
    trip_templates: [],
    trip_template_stops: [],
  };

  const session = {
    access_token: 'token-user-a',
    user: {
      id: 'user-a',
      email: 'alice@tripsplit.dev',
      user_metadata: { name: 'Alice Organizer' },
    },
  };

  const client = {
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
    channel: () => {
      const ch = {
        on: () => ch,
        subscribe: () => ch,
      };
      return ch;
    },
    removeChannel: async () => 'ok',
    from: (table: string) => {
      let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
      let payload: Record<string, unknown> | null = null;
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

      const exec = async () => {
        if (op === 'select') {
          const rows = (db[table] ?? []).filter((r) =>
            filters.every((f) => f(r))
          );
          if (singleMode === 'single') {
            return rows[0]
              ? { data: rows[0], error: null }
              : { data: null, error: { message: 'Not found' } };
          }
          if (singleMode === 'maybeSingle') {
            return { data: rows[0] ?? null, error: null };
          }
          return { data: rows, error: null };
        }
        if (op === 'insert') {
          if (table === 'itinerary_stops') {
            stopInsertCount += 1;
            if (delayNextInsert) {
              delayNextInsert = false;
              await new Promise<void>((resolve) => {
                resolvePendingInsert = resolve;
              });
            }
            if (failStopInsert) {
              return {
                data: null,
                error: { message: 'RLS violation: unable to insert stop' },
              };
            }
          }
          const row = {
            id: `${table}-${++idSeq}`,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...payload,
          };
          db[table].push(row);
          return singleMode === 'single'
            ? { data: row, error: null }
            : { data: [row], error: null };
        }
        return { data: [], error: null };
      };

      const builder: Record<string, unknown> = {
        select: () => builder,
        insert: (val: Record<string, unknown>) => {
          op = 'insert';
          payload = val;
          return builder;
        },
        update: (val: Record<string, unknown>) => {
          op = 'update';
          payload = val;
          return builder;
        },
        delete: () => {
          op = 'delete';
          return builder;
        },
        eq: (col: string, val: unknown) => {
          filters.push((r) => r[col] === val);
          return builder;
        },
        in: (col: string, vals: unknown[]) => {
          filters.push((r) => vals.includes(r[col]));
          return builder;
        },
        order: () => builder,
        limit: () => builder,
        single: () => {
          singleMode = 'single';
          return exec();
        },
        maybeSingle: () => {
          singleMode = 'maybeSingle';
          return exec();
        },
        then: (
          res: (val: unknown) => unknown,
          rej?: (err: unknown) => unknown
        ) => exec().then(res, rej),
      };
      return builder;
    },
  };

  return {
    db,
    getStopInsertCount: () => stopInsertCount,
    setFailStopInsert: (v: boolean) => {
      failStopInsert = v;
    },
    setDelayNextInsert: (v: boolean) => {
      delayNextInsert = v;
    },
    releasePendingInsert: () => {
      resolvePendingInsert?.();
      resolvePendingInsert = null;
    },
    client: client as unknown as SupabaseClient,
  };
}

function triggerMapClick(lat: number, lng: number) {
  act(() => {
    leafletHarness.handlers?.click?.({ latlng: { lat, lng } } as {
      latlng: { lat: number; lng: number };
    });
  });
}

describe('Add Stop on Map Cloud Mode regression suite', () => {
  let supa: ReturnType<typeof createCloudMapSupabaseMock>;

  beforeEach(() => {
    cleanup();
    localStorage.clear();
    clearGeoCachesForTesting();
    leafletHarness.handlers = null;
    leafletHarness.listenerMountCount = 0;
    leafletHarness.listenerUnmountCount = 0;
    leafletHarness.isListenerActive = false;

    supa = createCloudMapSupabaseMock();
    setSupabaseClientForTesting(supa.client);
    setProductionModeForTesting(false);
    setSupabaseConfigOverrideForTesting({
      url: 'https://test.supabase.co',
      anonKey: 'test-anon-key',
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    setSupabaseClientForTesting(null);
    setSupabaseConfigOverrideForTesting(null);
    setProductionModeForTesting(false);
  });

  it('activates selection mode, captures & replaces coordinates, populates reverse geocode, saves once to Supabase, exits selection mode, preserves existing stops, and cleans up listeners', async () => {
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('nominatim.openstreetmap.org/reverse')) {
        if (url.includes('lat=26.923936')) {
          return {
            ok: true,
            json: async () => ({
              name: 'Hawa Mahal',
              display_name: 'Hawa Mahal, Pink City, Jaipur, Rajasthan, India',
              address: { tourism: 'Hawa Mahal', city: 'Jaipur' },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            name: 'Amber Fort',
            display_name: 'Amber Fort, Amer, Jaipur, Rajasthan, India',
            address: { historic: 'Amber Fort', city: 'Jaipur' },
          }),
        };
      }
      return { ok: false, status: 503, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={['/trips/trip-cloud-map']}>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Jaipur Junction').length).toBeGreaterThan(0);
    });
    expect(leafletHarness.isListenerActive).toBe(false);

    // 1. Clicking Add Stop on Map activates selection mode & mounts Leaflet click listener
    fireEvent.click(screen.getByRole('button', { name: /Add Stop on Map/i }));

    expect(
      screen.getByText(/Click anywhere on the map to select a location\./i)
    ).toBeInTheDocument();
    expect(leafletHarness.isListenerActive).toBe(true);
    expect(leafletHarness.listenerMountCount).toBe(1);
    const mapCanvasWrapper = screen.getByTestId('mock-leaflet-map').parentElement;
    expect(mapCanvasWrapper?.className).toContain('cursor-crosshair');

    // 2. Click first location -> draft pin + Nominatim fills fields
    triggerMapClick(26.923936, 75.826744);
    expect(screen.getByTestId('draft-map-pin')).toHaveAttribute(
      'data-lat',
      '26.923936'
    );
    const formCard = screen.getByTestId('map-stop-form-card');
    await waitFor(
      () => {
        expect(
          (within(formCard).getByLabelText(/Stop Name/i) as HTMLInputElement).value
        ).toBe('Hawa Mahal');
      },
      { timeout: 2500 }
    );

    // 3. Click another location before saving -> replaces draft pin and updates coordinates & Nominatim suggestion
    triggerMapClick(26.9855, 75.8513);
    expect(screen.getByTestId('draft-map-pin')).toHaveAttribute(
      'data-lat',
      '26.9855'
    );
    expect(
      (within(formCard).getByLabelText(/Latitude/i) as HTMLInputElement).value
    ).toBe('26.985500');
    await waitFor(
      () => {
        expect(
          (within(formCard).getByLabelText(/Stop Name/i) as HTMLInputElement).value
        ).toBe('Amber Fort');
      },
      { timeout: 2500 }
    );

    // 4. Configure remaining fields and trigger rapid double-click on Save Stop while DB insert is pending
    fireEvent.change(within(formCard).getByLabelText(/Day Assignment/i), {
      target: { value: '1' },
    });
    fireEvent.change(within(formCard).getByLabelText(/Notes/i), {
      target: { value: 'Sunset ramparts view' },
    });
    fireEvent.change(within(formCard).getByLabelText(/Next Leg Mode/i), {
      target: { value: 'drive' },
    });

    supa.setDelayNextInsert(true);
    const saveBtn = within(formCard).getByRole('button', {
      name: /^Save Stop$/i,
    });
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);

    // Draft pin & form remain visible while Supabase save is in progress, and no premature success toast fires
    expect(screen.getByTestId('map-stop-form-card')).toBeInTheDocument();
    expect(
      screen.queryByText('Stop added to itinerary')
    ).not.toBeInTheDocument();

    await act(async () => {
      supa.releasePendingInsert();
    });

    // 5. Saved once to Supabase, success toast appears AFTER save, existing stop stays intact, route updates, selection mode exits
    await waitFor(() => {
      expect(screen.getByText('Stop added to itinerary')).toBeInTheDocument();
    });
    expect(supa.getStopInsertCount()).toBe(1);
    expect(supa.db.itinerary_stops).toHaveLength(2);
    expect(supa.db.itinerary_stops[0].title).toBe('Jaipur Junction');
    expect(supa.db.itinerary_stops[1]).toMatchObject({
      trip_id: 'trip-cloud-map',
      title: 'Amber Fort',
      day_index: 1,
      sort_order: 0,
      lat: 26.9855,
      lng: 75.8513,
      notes: 'Sunset ramparts view',
    });

    // Selection mode exited and Leaflet listener cleaned up
    expect(screen.queryByTestId('draft-map-pin')).not.toBeInTheDocument();
    expect(screen.queryByTestId('map-stop-form-card')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Add Stop on Map/i })
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('mock-leaflet-map').parentElement?.className
    ).not.toContain('cursor-crosshair');
    expect(leafletHarness.isListenerActive).toBe(false);
    expect(leafletHarness.listenerUnmountCount).toBe(1);

    // Both stops and route polyline render immediately
    expect(screen.getAllByTestId('stop-map-pin')).toHaveLength(2);
    expect(screen.getAllByText('Jaipur Junction').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Amber Fort').length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('mock-polyline').length).toBeGreaterThan(0);
  });

  it('handles failed reverse geocoding with manual entry, handles failed Supabase save without false success toast, and cancels without DB writes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({}),
      })
    );

    render(
      <MemoryRouter initialEntries={['/trips/trip-cloud-map']}>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Jaipur Junction').length).toBeGreaterThan(0);
    });

    // Activate selection mode and click map while Nominatim returns HTTP 500
    fireEvent.click(screen.getByRole('button', { name: /Add Stop on Map/i }));
    triggerMapClick(26.8851, 75.7922);

    const formCard = screen.getByTestId('map-stop-form-card');
    await waitFor(
      () => {
        expect(
          within(formCard).getByText(/Coordinates are preserved/i)
        ).toBeInTheDocument();
      },
      { timeout: 2500 }
    );
    expect(
      (within(formCard).getByLabelText(/Latitude/i) as HTMLInputElement).value
    ).toBe('26.885100');
    expect(
      (within(formCard).getByLabelText(/Longitude/i) as HTMLInputElement).value
    ).toBe('75.792200');

    // Manual entry after reverse geocode failure
    fireEvent.change(within(formCard).getByLabelText(/Stop Name/i), {
      target: { value: 'Birla Mandir Jaipur' },
    });
    fireEvent.change(within(formCard).getByLabelText(/Address/i), {
      target: { value: 'JLN Marg, Tilak Nagar, Jaipur' },
    });

    // Simulate failed Supabase persistence -> error toast only, no success toast, form & existing stop preserved
    supa.setFailStopInsert(true);
    fireEvent.click(
      within(formCard).getByRole('button', { name: /^Save Stop$/i })
    );

    await waitFor(() => {
      expect(screen.getByText('Could not add stop')).toBeInTheDocument();
    });
    expect(
      screen.queryByText('Stop added to itinerary')
    ).not.toBeInTheDocument();
    expect(supa.db.itinerary_stops).toHaveLength(1);
    expect(screen.getByTestId('map-stop-form-card')).toBeInTheDocument();
    expect(
      (within(screen.getByTestId('map-stop-form-card')).getByLabelText(/Stop Name/i) as HTMLInputElement).value
    ).toBe('Birla Mandir Jaipur');

    // Cancel selection creates no database record, exits selection mode, and cleans up click listener
    fireEvent.click(
      within(screen.getByTestId('map-stop-form-card')).getByRole('button', {
        name: /Cancel Selection/i,
      })
    );

    expect(screen.queryByTestId('draft-map-pin')).not.toBeInTheDocument();
    expect(screen.queryByTestId('map-stop-form-card')).not.toBeInTheDocument();
    expect(supa.db.itinerary_stops).toHaveLength(1);
    expect(supa.db.itinerary_stops[0].title).toBe('Jaipur Junction');
    expect(leafletHarness.isListenerActive).toBe(false);
    expect(leafletHarness.listenerUnmountCount).toBe(1);
  });
});
