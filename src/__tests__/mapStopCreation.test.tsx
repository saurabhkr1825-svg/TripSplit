// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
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

type MapHandlers = {
  click?: (e: { latlng: { lat: number; lng: number } }) => void;
};

const leafletState: { handlers: MapHandlers | null } = { handlers: null };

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
    const isDraft = html.includes('Draft pin') || html.includes('>+');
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
  useMap: () => ({
    fitBounds: vi.fn(),
    setView: vi.fn(),
    invalidateSize: vi.fn(),
    getBounds: () => ({ contains: () => true }),
    panTo: vi.fn(),
  }),
  useMapEvents: (handlers: MapHandlers) => {
    leafletState.handlers = handlers;
    return {};
  },
}));

import { AppProvider } from '../context/AppContext';
import { AppRoutes } from '../App';
import { clearGeoCachesForTesting } from '../utils/geo';

function renderAt(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppProvider>
        <AppRoutes />
      </AppProvider>
    </MemoryRouter>
  );
}

function clickMapAt(lat: number, lng: number) {
  act(() => {
    leafletState.handlers?.click?.({ latlng: { lat, lng } });
  });
}

function seedEmptyRajasthanTrip() {
  localStorage.setItem(
    'tripsplit_state_v1',
    JSON.stringify({
      currentUserId: 'm1',
      preferredCurrency: 'INR',
      language: 'en',
      trips: [
        {
          id: 'trip-raj-map',
          title: 'Rajasthan Royal Circuit',
          subtitle: 'Jaipur, Ajmer & Pushkar',
          region: 'Rajasthan, India',
          mapTheme: 'metro',
          startDate: '2027-03-10',
          endDate: '2027-03-12',
          status: 'planning',
          baseCurrency: 'INR',
          budget: 45000,
          memberIds: ['m1'],
          accentColor: '#3B5BDB',
          days: [
            { date: '2027-03-10', label: 'Day 1', summary: 'Arrival' },
            { date: '2027-03-11', label: 'Day 2', summary: 'Ajmer & Pushkar' },
            { date: '2027-03-12', label: 'Day 3', summary: 'Departure' },
          ],
          stops: [],
          logistics: [],
          checklist: [],
        },
      ],
      expenses: [],
      settlements: [],
      activities: [],
      notifications: [],
    })
  );
}

describe('Map-based itinerary stop creation', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    clearGeoCachesForTesting();
    leafletState.handlers = null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('adds multiple stops on map with reverse geocoding, failure fallback, editing, reordering, manual sync, delete, and cancel', async () => {
    seedEmptyRajasthanTrip();

    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('nominatim.openstreetmap.org/reverse')) {
        if (url.includes('lat=26.923936')) {
          return {
            ok: true,
            json: async () => ({
              name: 'Hawa Mahal',
              display_name:
                'Hawa Mahal, Badi Choupad, Pink City, Jaipur, Rajasthan, India',
              address: {
                tourism: 'Hawa Mahal',
                city: 'Jaipur',
              },
            }),
          };
        }
        if (url.includes('lat=26.449895')) {
          return {
            ok: false,
            status: 503,
            json: async () => ({}),
          };
        }
        return {
          ok: true,
          json: async () => ({
            name: 'Pushkar Sarovar',
            display_name: 'Pushkar Lake, Pushkar, Rajasthan, India',
          }),
        };
      }
      return { ok: false, status: 503, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAt('/trips/trip-raj-map');

    // Activate Add Stop on Map mode
    fireEvent.click(screen.getByRole('button', { name: /Add Stop on Map/i }));
    expect(
      screen.getByText(/Map Selection Mode · Click map to place stop/i)
    ).toBeInTheDocument();

    // Click first stop on map -> Hawa Mahal reverse geocode succeeds
    clickMapAt(26.923936, 75.826744);
    expect(screen.getByTestId('draft-map-pin')).toBeInTheDocument();

    const formCard = screen.getByTestId('map-stop-form-card');
    await waitFor(
      () => {
        expect(
          (within(formCard).getByLabelText(/Stop Name/i) as HTMLInputElement).value
        ).toBe('Hawa Mahal');
      },
      { timeout: 2500 }
    );

    expect(
      (within(formCard).getByLabelText(/Address/i) as HTMLInputElement).value
    ).toContain('Jaipur, Rajasthan');
    expect(
      (within(formCard).getByLabelText(/Latitude/i) as HTMLInputElement).value
    ).toBe('26.923936');
    expect(
      (within(formCard).getByLabelText(/Longitude/i) as HTMLInputElement).value
    ).toBe('75.826744');

    // Configure stay duration, category, notes, next transport mode, and save
    fireEvent.change(within(formCard).getByLabelText(/Stay Duration/i), {
      target: { value: '90m' },
    });
    expect(
      (within(formCard).getByLabelText(/Departure Time/i) as HTMLInputElement).value
    ).toBe('11:30');
    fireEvent.change(within(formCard).getByLabelText(/Notes/i), {
      target: { value: 'Morning palace facade photos' },
    });
    fireEvent.change(within(formCard).getByLabelText(/Next Leg Mode/i), {
      target: { value: 'drive' },
    });

    fireEvent.click(within(formCard).getByRole('button', { name: /^Save Stop$/i }));

    await waitFor(() => {
      expect(screen.getAllByTestId('stop-map-pin')).toHaveLength(1);
    });
    expect(screen.getAllByText('Hawa Mahal').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByTestId('draft-map-pin')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Add Stop on Map/i })
    ).toBeInTheDocument();

    // Reactivate selection mode and click second stop where Nominatim returns HTTP 503 -> preserves coordinates cleanly
    fireEvent.click(screen.getByRole('button', { name: /Add Stop on Map/i }));
    clickMapAt(26.449895, 74.639916);
    const formCard2 = screen.getByTestId('map-stop-form-card');
    await waitFor(
      () => {
        expect(
          within(formCard2).getByText(/Coordinates are preserved/i)
        ).toBeInTheDocument();
      },
      { timeout: 2500 }
    );
    expect(
      (within(formCard2).getByLabelText(/Latitude/i) as HTMLInputElement).value
    ).toBe('26.449895');
    fireEvent.change(within(formCard2).getByLabelText(/Stop Name/i), {
      target: { value: 'Ana Sagar Lake' },
    });
    fireEvent.change(within(formCard2).getByLabelText(/Address/i), {
      target: { value: 'Ana Sagar Circular Rd, Ajmer' },
    });
    fireEvent.click(within(formCard2).getByRole('button', { name: /^Save Stop$/i }));

    // Route markers and connecting polyline leg update immediately and selection mode exits
    await waitFor(() => {
      expect(screen.getAllByTestId('stop-map-pin')).toHaveLength(2);
    });
    expect(screen.getAllByTestId('mock-polyline').length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByRole('button', { name: /Add Stop on Map/i })
    ).toBeInTheDocument();

    // Re-enter selection mode, then cancel unsaved draft selection discards draft pin and exits selection mode
    fireEvent.click(screen.getByRole('button', { name: /Add Stop on Map/i }));
    clickMapAt(26.5726, 74.8419);
    expect(screen.getByTestId('draft-map-pin')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Done Picking$/i }));
    expect(screen.queryByTestId('draft-map-pin')).not.toBeInTheDocument();
    expect(screen.getByText(/Route Map · 2 pinned/i)).toBeInTheDocument();

    // Select an existing marker -> active stop card -> Edit directly from map
    const pins = screen.getAllByTestId('stop-map-pin');
    fireEvent.click(pins[0]);
    fireEvent.click(
      screen.getByRole('button', { name: /Edit selected marker Hawa Mahal/i })
    );
    const editFormCard = screen.getByTestId('map-stop-form-card');
    fireEvent.change(within(editFormCard).getByLabelText(/Stop Name/i), {
      target: { value: 'Hawa Mahal Sunrise' },
    });
    fireEvent.click(
      within(editFormCard).getByRole('button', { name: /Save Stop Changes/i })
    );
    await waitFor(() => {
      expect(
        screen.getAllByText('Hawa Mahal Sunrise').length
      ).toBeGreaterThanOrEqual(1);
    });

    // Also add 1 manual stop and verify zero duplication (total 3 stops)
    fireEvent.click(screen.getAllByRole('button', { name: /\+ Stop/i })[0]);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Place or Activity Name/i), {
      target: { value: 'City Palace Museum' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Add to Itinerary/i }));
    expect(screen.getByText(/Route Map · 2 pinned \(1 unpinned\)/i)).toBeInTheDocument();

    // Reorder stops via timeline Move Down updates order synchronously
    fireEvent.click(
      screen.getAllByRole('button', { name: /Move stop down/i })[0]
    );
    const persistedAfterMove = JSON.parse(
      localStorage.getItem('tripsplit_state_v1') || '{}'
    );
    const savedStops = persistedAfterMove.trips[0].stops;
    expect(savedStops).toHaveLength(3);
    const uniqueIds = new Set(savedStops.map((s: { id: string }) => s.id));
    expect(uniqueIds.size).toBe(3);

    // Find Ana Sagar Lake marker pin regardless of order and delete from map active card
    const anaPin = screen
      .getAllByTestId('stop-map-pin')
      .find((el) => el.getAttribute('data-lat') === '26.449895');
    expect(anaPin).toBeDefined();
    fireEvent.click(anaPin!);
    fireEvent.click(
      screen.getByRole('button', { name: /Remove selected marker Ana Sagar Lake/i })
    );
    const confirmDialog = screen.getByRole('dialog');
    fireEvent.click(
      within(confirmDialog).getByRole('button', { name: /Remove Stop/i })
    );
    expect(
      screen.queryByRole('heading', { name: 'Ana Sagar Lake' })
    ).not.toBeInTheDocument();

    // Switch mobile Timeline button back to timeline view cleanly
    fireEvent.click(screen.getByRole('button', { name: /^Timeline$/i }));
    expect(screen.getAllByText('Hawa Mahal Sunrise').length).toBeGreaterThanOrEqual(1);
  });

  it('allows creating a new trip directly with multi-day stops selected on the map inside CreateTripModal', async () => {
    localStorage.setItem(
      'tripsplit_state_v1',
      JSON.stringify({
        currentUserId: 'm1',
        preferredCurrency: 'INR',
        language: 'en',
        trips: [],
        expenses: [],
        settlements: [],
        activities: [],
        notifications: [],
      })
    );

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('nominatim.openstreetmap.org/reverse')) {
          if (url.includes('lat=24.5764')) {
            return {
              ok: true,
              json: async () => ({
                name: 'City Palace Udaipur',
                display_name: 'City Palace, Old City, Udaipur, Rajasthan, India',
              }),
            };
          }
          if (url.includes('lat=26.4899')) {
            return {
              ok: true,
              json: async () => ({
                name: 'Brahma Temple Pushkar',
                display_name: 'Brahma Temple Rd, Pushkar, Rajasthan, India',
              }),
            };
          }
        }
        return { ok: false, status: 503, json: async () => ({}) };
      })
    );

    renderAt('/');

    fireEvent.click(screen.getAllByRole('button', { name: /New Trip/i })[0]);
    const modal = screen.getByRole('dialog');

    fireEvent.change(within(modal).getByLabelText(/Trip Title/i), {
      target: { value: 'Mewar & Marwar Roadtrip' },
    });
    fireEvent.change(within(modal).getByLabelText(/Country \/ Region/i), {
      target: { value: 'Rajasthan, India' },
    });
    fireEvent.change(within(modal).getByLabelText(/Start Date/i), {
      target: { value: '2027-04-01' },
    });
    fireEvent.change(within(modal).getByLabelText(/End Date/i), {
      target: { value: '2027-04-03' },
    });

    // Activate Add Stop on Map inside CreateTripModal
    fireEvent.click(within(modal).getByRole('button', { name: /Add Stop on Map/i }));

    // Stop 1 -> Day 1
    clickMapAt(24.5764, 73.6835);
    const card1 = within(modal).getByTestId('map-stop-form-card');
    await waitFor(
      () => {
        expect(
          (within(card1).getByLabelText(/Stop Name/i) as HTMLInputElement).value
        ).toBe('City Palace Udaipur');
      },
      { timeout: 2500 }
    );
    fireEvent.change(within(card1).getByLabelText(/Next Leg Mode/i), {
      target: { value: 'drive' },
    });
    fireEvent.click(within(card1).getByRole('button', { name: /^Save Stop$/i }));

    // Stop 2 -> Day 2
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1100));
    });
    clickMapAt(26.4899, 74.5511);
    const card2 = within(modal).getByTestId('map-stop-form-card');
    await waitFor(
      () => {
        expect(
          (within(card2).getByLabelText(/Stop Name/i) as HTMLInputElement).value
        ).toBe('Brahma Temple Pushkar');
      },
      { timeout: 2500 }
    );
    fireEvent.change(within(card2).getByLabelText(/Day Assignment/i), {
      target: { value: '1' },
    });
    fireEvent.change(within(card2).getByLabelText(/Next Leg Mode/i), {
      target: { value: 'train' },
    });
    fireEvent.click(within(card2).getByRole('button', { name: /^Save Stop$/i }));

    expect(
      within(modal).getByText(/Initial Itinerary & Map Stops \(2\)/i)
    ).toBeInTheDocument();

    // Save entire trip with planned map stops
    fireEvent.click(within(modal).getByRole('button', { name: /^Create Trip$/i }));

    const saved = JSON.parse(localStorage.getItem('tripsplit_state_v1') || '{}');
    expect(saved.trips).toHaveLength(1);
    expect(saved.trips[0].title).toBe('Mewar & Marwar Roadtrip');
    expect(saved.trips[0].stops).toHaveLength(2);
    expect(saved.trips[0].stops[0]).toMatchObject({
      title: 'City Palace Udaipur',
      dayIndex: 0,
      order: 0,
      lat: 24.5764,
      lng: 73.6835,
    });
    expect(saved.trips[0].stops[1]).toMatchObject({
      title: 'Brahma Temple Pushkar',
      dayIndex: 1,
      order: 0,
      lat: 26.4899,
      lng: 74.5511,
    });
    expect(saved.expenses).toHaveLength(0);
    expect(saved.settlements).toHaveLength(0);
  });
});
