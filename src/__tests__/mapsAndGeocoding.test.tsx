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

describe('Maps, Nominatim location search & coordinate management', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
    clearGeoCachesForTesting();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [],
      })
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('searches real Indian locations via debounced Nominatim, pins coordinates on the map, and updates on reorder', async () => {
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('nominatim.openstreetmap.org')) {
        if (url.toLowerCase().includes('gateway')) {
          return {
            ok: true,
            json: async () => [
              {
                place_id: 9001,
                name: 'Gateway of India',
                display_name:
                  'Gateway of India, Apollo Bandar, Colaba, Mumbai, Maharashtra, India',
                lat: '18.921984',
                lon: '72.834654',
              },
            ],
          };
        }
        if (url.toLowerCase().includes('hawa')) {
          return {
            ok: true,
            json: async () => [
              {
                place_id: 9002,
                name: 'Hawa Mahal',
                display_name:
                  'Hawa Mahal, Badi Choupad, Pink City, Jaipur, Rajasthan, India',
                lat: '26.923936',
                lon: '75.826744',
              },
            ],
          };
        }
      }
      return { ok: false, status: 503, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);

    // Seed a fresh India trip with 0 stops
    localStorage.setItem(
      'tripsplit_state_v1',
      JSON.stringify({
        currentUserId: 'm1',
        preferredCurrency: 'INR',
        language: 'en',
        trips: [
          {
            id: 'trip-india',
            title: 'Mumbai & Jaipur Heritage',
            subtitle: 'Coastal landmarks & Pink City forts',
            region: 'India',
            mapTheme: 'metro',
            startDate: '2027-02-10',
            endDate: '2027-02-12',
            status: 'planning',
            baseCurrency: 'INR',
            budget: 85000,
            memberIds: ['m1', 'm2'],
            accentColor: '#3B5BDB',
            days: [
              { date: '2027-02-10', label: 'Day 1', summary: 'Mumbai' },
              { date: '2027-02-11', label: 'Day 2', summary: 'Jaipur' },
              { date: '2027-02-12', label: 'Day 3', summary: 'Return' },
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

    renderAt('/trips/trip-india');

    expect(screen.getByText(/Route Map · 0 pinned/i)).toBeInTheDocument();
    expect(
      screen.getByText(/No pinned stops to display yet/i)
    ).toBeInTheDocument();

    // Add first stop using Nominatim location search ("Gateway of India")
    fireEvent.click(screen.getByRole('button', { name: /Add First Stop/i }));

    const searchInput = screen.getByLabelText(/Search Location/i);
    fireEvent.change(searchInput, { target: { value: 'Gateway of India' } });

    // Wait for debounced Nominatim call and result option inside location listbox
    const listbox1 = await waitFor(
      () => screen.getByRole('listbox', { name: /Location search results/i }),
      { timeout: 2500 }
    );
    const opt1 = await waitFor(() => within(listbox1).getByRole('option'), {
      timeout: 2500,
    });
    fireEvent.click(opt1);

    expect(
      (screen.getByLabelText(/Place or Activity Name/i) as HTMLInputElement)
        .value
    ).toBe('Gateway of India');
    expect(
      (screen.getByLabelText(/Latitude/i) as HTMLInputElement).value
    ).toBe('18.921984');
    expect(
      (screen.getByLabelText(/Longitude/i) as HTMLInputElement).value
    ).toBe('72.834654');

    // Choose flight mode from Mumbai to next stop
    fireEvent.change(screen.getByLabelText(/Travel Mode/i), {
      target: { value: 'flight' },
    });
    const modal1 = screen.getByRole('dialog');
    fireEvent.click(
      within(modal1).getByRole('button', { name: /Add to Itinerary/i })
    );

    expect(screen.getByText(/Route Map · 1 pinned/i)).toBeInTheDocument();

    // Add second stop on Day 1 ("Hawa Mahal")
    fireEvent.click(screen.getAllByRole('button', { name: /\+ Stop/i })[0]);
    fireEvent.change(screen.getByLabelText(/Search Location/i), {
      target: { value: 'Hawa Mahal' },
    });
    const listbox2 = await waitFor(
      () => screen.getByRole('listbox', { name: /Location search results/i }),
      { timeout: 2500 }
    );
    const opt2 = await waitFor(() => within(listbox2).getByRole('option'), {
      timeout: 2500,
    });
    fireEvent.click(opt2);

    const modal2 = screen.getByRole('dialog');
    fireEvent.click(
      within(modal2).getByRole('button', { name: /Add to Itinerary/i })
    );

    expect(screen.getByText(/Route Map · 2 pinned/i)).toBeInTheDocument();
    // Straight-line flight estimate between Mumbai and Jaipur (~941 km) should be labelled as (est.)
    expect(screen.getByText(/~941 km \(est\.\)/i)).toBeInTheDocument();

    // Reorder stops on Day 1 (move Hawa Mahal up)
    const moveUpButtons = screen.getAllByRole('button', {
      name: /Move stop up/i,
    });
    fireEvent.click(moveUpButtons[1]);

    const saved = JSON.parse(localStorage.getItem('tripsplit_state_v1')!);
    const indiaTrip = saved.trips.find(
      (t: { id: string }) => t.id === 'trip-india'
    );
    const orderedTitles = [...indiaTrip.stops]
      .sort((a: { order: number }, b: { order: number }) => a.order - b.order)
      .map((s: { title: string }) => s.title);
    expect(orderedTitles).toEqual(['Hawa Mahal', 'Gateway of India']);
  });

  it('edits stop coordinates, clears coordinates gracefully, and migrates legacy localStorage stops', async () => {
    // Seed legacy stop-a1 without lat/lng + a custom unpinned stop
    localStorage.setItem(
      'tripsplit_state_v1',
      JSON.stringify({
        currentUserId: 'm1',
        preferredCurrency: 'USD',
        language: 'en',
        trips: [
          {
            id: 'trip-amalfi',
            title: 'Amalfi Coast & Rome',
            subtitle: 'Legacy migrated trip',
            region: 'Italy',
            mapTheme: 'coastal',
            startDate: '2026-12-05',
            endDate: '2026-12-06',
            status: 'active',
            baseCurrency: 'EUR',
            budget: 2000,
            memberIds: ['m1', 'm2'],
            accentColor: '#3B5BDB',
            days: [
              { date: '2026-12-05', label: 'Day 1', summary: 'Arrival' },
              { date: '2026-12-06', label: 'Day 2', summary: 'Coast' },
            ],
            stops: [
              {
                id: 'stop-a1',
                dayIndex: 0,
                order: 0,
                title: 'Rome Fiumicino Airport (FCO)',
                category: 'transit',
                address: 'Rome FCO',
                arrivalTime: '09:40',
                departureTime: '10:35',
                mapX: 16,
                mapY: 20,
              },
              {
                id: 'stop-legacy-unpinned',
                dayIndex: 0,
                order: 1,
                title: 'Unpinned Cafe',
                category: 'food',
                address: 'Via Roma',
                arrivalTime: '12:00',
                departureTime: '13:00',
                mapX: 25,
                mapY: 25,
              },
            ],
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

    renderAt('/trips/trip-amalfi');

    // stop-a1 migrated cleanly (1 pinned), stop-legacy-unpinned shows Unpinned badge (1 unpinned)
    expect(
      screen.getByText(/Route Map · 1 pinned \(1 unpinned\)/i)
    ).toBeInTheDocument();
    expect(screen.getByText('Unpinned')).toBeInTheDocument();

    // Edit Unpinned Cafe to manually enter coordinates
    fireEvent.click(screen.getByRole('button', { name: /Edit Unpinned Cafe/i }));
    fireEvent.change(screen.getByLabelText(/Latitude/i), {
      target: { value: '41.8902' },
    });
    fireEvent.change(screen.getByLabelText(/Longitude/i), {
      target: { value: '12.4922' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Stop Changes/i }));

    expect(screen.getByText(/Route Map · 2 pinned/i)).toBeInTheDocument();
    expect(screen.queryByText('Unpinned')).not.toBeInTheDocument();

    // Edit again and clear coordinates -> gracefully returns to 1 pinned (1 unpinned)
    fireEvent.click(screen.getByRole('button', { name: /Edit Unpinned Cafe/i }));
    fireEvent.click(screen.getByRole('button', { name: /Clear pin/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save Stop Changes/i }));

    expect(
      screen.getByText(/Route Map · 1 pinned \(1 unpinned\)/i)
    ).toBeInTheDocument();
    expect(screen.getByText('Unpinned')).toBeInTheDocument();
  });

  it('shows empty and error states in LocationSearchInput when Nominatim returns nothing or fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('Offline'))
    );

    renderAt('/trips/trip-amalfi');
    fireEvent.click(screen.getAllByRole('button', { name: /\+ Stop/i })[0]);

    const searchInput = screen.getByLabelText(/Search Location/i);
    await act(async () => {
      fireEvent.change(searchInput, { target: { value: 'Taj Mahal' } });
    });

    await waitFor(
      () => {
        expect(
          screen.getByText(/Unable to reach OpenStreetMap/i)
        ).toBeInTheDocument();
      },
      { timeout: 2500 }
    );
  });
});
