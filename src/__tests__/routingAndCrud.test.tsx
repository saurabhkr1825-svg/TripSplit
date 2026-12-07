// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppProvider } from '../context/AppContext';
import { AppRoutes } from '../App';

function renderAt(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppProvider>
        <AppRoutes />
      </AppProvider>
    </MemoryRouter>
  );
}

describe('TripSplit routing, navigation & full CRUD', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('keeps primary navigation strictly to Dashboard, My Trips, Expenses, Balances, Settlement, Analytics, and Settings', () => {
    renderAt('/');
    const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
    const labels = Array.from(nav.querySelectorAll('button')).map((b) =>
      b.textContent?.trim()
    );
    expect(labels).toEqual([
      'Dashboard',
      'My Trips',
      'Expenses',
      'Balances',
      'Settlement',
      'Analytics',
      'Settings',
    ]);
    expect(labels).not.toContain('Trip Guides');
    expect(labels).not.toContain('Group Stays');
    expect(labels).not.toContain('Trip Templates');
    expect(labels).not.toContain('Stays & Bookings');
  });

  it('supports direct URL navigation to /trips/:tripId?tab=... and preserves state across refresh', () => {
    const firstRender = renderAt('/trips/trip-amalfi?tab=expenses');
    expect(
      screen.getByRole('heading', { level: 2, name: 'Amalfi Coast & Rome' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Individual Member Balances/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Trip Expense Ledger/i)
    ).toBeInTheDocument();

    // Unmount and remount at the same URL (simulating browser refresh)
    firstRender.unmount();
    renderAt('/trips/trip-amalfi?tab=logistics');
    expect(
      screen.getByText(/Arrival, Departure & Reservations/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Shared Travel Checklist/i)
    ).toBeInTheDocument();
  });

  it('renders dedicated /balances, /settlement, /templates, /stays, and 404 pages', () => {
    const r1 = renderAt('/balances');
    expect(
      screen.getByRole('heading', { level: 2, name: 'Member Balances' })
    ).toBeInTheDocument();
    r1.unmount();

    const r2 = renderAt('/settlement');
    expect(
      screen.getByRole('heading', { level: 2, name: 'Settlement Plan & History' })
    ).toBeInTheDocument();
    r2.unmount();

    const r3 = renderAt('/templates');
    expect(
      screen.getByRole('heading', { level: 2, name: /Trip Templates/i })
    ).toBeInTheDocument();
    r3.unmount();

    const r4 = renderAt('/stays');
    expect(
      screen.getByRole('heading', { level: 2, name: /Stays & Bookings/i })
    ).toBeInTheDocument();
    r4.unmount();

    const r5 = renderAt('/unknown-page-xyz');
    expect(screen.getByText('404')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Page not found' })
    ).toBeInTheDocument();
    r5.unmount();

    renderAt('/trips/non-existent-trip');
    expect(
      screen.getByRole('heading', { level: 2, name: 'Trip not found' })
    ).toBeInTheDocument();
  });

  it('creates a trip longer than 7 days, edits trip details, archives, and deletes it', () => {
    const { unmount } = renderAt('/trips');

    fireEvent.click(screen.getByRole('button', { name: 'Create New Trip' }));
    fireEvent.change(screen.getByLabelText(/Trip Title/i), {
      target: { value: 'Grand Kerala Expedition' },
    });
    fireEvent.change(screen.getByLabelText(/Country \/ Region/i), {
      target: { value: 'India' },
    });
    fireEvent.change(screen.getByLabelText(/Start Date/i), {
      target: { value: '2027-04-01' },
    });
    fireEvent.change(screen.getByLabelText(/End Date/i), {
      target: { value: '2027-04-12' },
    });
    fireEvent.change(screen.getByLabelText(/Base Currency/i), {
      target: { value: 'INR' },
    });
    fireEvent.change(screen.getByLabelText(/Group Budget/i), {
      target: { value: '180000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Create Trip$/i }));

    // Verify 12-day duration (no 7-day cap)
    expect(screen.getByText(/12 days/i)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Grand Kerala Expedition' })
    ).toBeInTheDocument();

    // Edit the trip
    fireEvent.click(screen.getByRole('button', { name: /Edit trip details/i }));
    fireEvent.change(screen.getByLabelText(/Trip Title/i), {
      target: { value: 'Kerala & Coorg Escape' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Trip Changes/i }));

    expect(
      screen.getByRole('heading', { level: 2, name: 'Kerala & Coorg Escape' })
    ).toBeInTheDocument();

    // Verify persisted after refresh
    const savedRaw = localStorage.getItem('tripsplit_state_v1')!;
    const saved = JSON.parse(savedRaw);
    const createdTrip = saved.trips.find(
      (t: { title: string }) => t.title === 'Kerala & Coorg Escape'
    );
    expect(createdTrip).toBeDefined();
    expect(createdTrip.days).toHaveLength(12);
    expect(createdTrip.baseCurrency).toBe('INR');

    unmount();
    renderAt(`/trips/${createdTrip.id}`);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Kerala & Coorg Escape' })
    ).toBeInTheDocument();

    // Archive & Restore
    fireEvent.click(screen.getByRole('button', { name: /Archive trip/i }));
    expect(screen.getByText('Archived')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Restore trip/i }));
    expect(screen.getByText('Planning')).toBeInTheDocument();

    // Delete with confirmation
    fireEvent.click(screen.getByRole('button', { name: /Delete trip/i }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Delete Trip/i }));
    expect(
      screen.getByRole('heading', { level: 2, name: /My Trips/i })
    ).toBeInTheDocument();
  });

  it('syncs AddStopModal defaultDayIndex, edits a stop, and moves a stop between days', () => {
    renderAt('/trips/trip-amalfi');

    // Click "+ Stop" on Day 3
    const addButtons = screen.getAllByRole('button', { name: /\+ Stop/i });
    fireEvent.click(addButtons[2]); // Day 3 (index 2)
    const daySelect = screen.getByLabelText(/Trip Day/i) as HTMLSelectElement;
    expect(daySelect.value).toBe('2');

    // Close and open on Day 1
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    fireEvent.click(addButtons[0]); // Day 1 (index 0)
    expect((screen.getByLabelText(/Trip Day/i) as HTMLSelectElement).value).toBe(
      '0'
    );
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));

    // Edit an existing stop (stop-a5: Villa Belvedere Sorrento) which has linked expense exp-1
    fireEvent.click(
      screen.getByRole('button', { name: /Edit Villa Belvedere Sorrento/i })
    );
    fireEvent.change(screen.getByLabelText(/Place or Activity Name/i), {
      target: { value: 'Villa Belvedere Cliffside' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Stop Changes/i }));
    expect(
      screen.getByRole('heading', { name: 'Villa Belvedere Cliffside' })
    ).toBeInTheDocument();

    // Move stop from Day 2 (index 1) to Day 4 (index 3) via inline selector
    const moveSelect = screen.getByLabelText(
      /Move Villa Belvedere Cliffside to day/i
    ) as HTMLSelectElement;
    fireEvent.change(moveSelect, { target: { value: '3' } });

    const saved = JSON.parse(localStorage.getItem('tripsplit_state_v1')!);
    const amalfi = saved.trips.find((t: { id: string }) => t.id === 'trip-amalfi');
    const movedStop = amalfi.stops.find(
      (s: { id: string }) => s.id === 'stop-a5'
    );
    expect(movedStop.dayIndex).toBe(3);

    // Linked expense remains intact
    const linkedExp = saved.expenses.find(
      (e: { id: string }) => e.id === 'exp-1'
    );
    expect(linkedExp.linkedStopId).toBe('stop-a5');
  });

  it('adds, edits, and deletes bookings and manages checklist items & assignees', () => {
    renderAt('/trips/trip-amalfi?tab=logistics');

    // Add a new "other" booking
    fireEvent.click(screen.getByRole('button', { name: /Add Booking/i }));
    fireEvent.change(screen.getByLabelText(/Booking Type/i), {
      target: { value: 'other' },
    });
    fireEvent.change(screen.getByLabelText(/Booking Title/i), {
      target: { value: 'Pompeii Skip-the-Line Passes' },
    });
    fireEvent.change(screen.getByLabelText(/Confirmation #/i), {
      target: { value: 'POM-4410' },
    });
    const modal = screen.getByRole('dialog');
    fireEvent.click(within(modal).getByRole('button', { name: /Add Booking/i }));

    expect(
      screen.getByRole('heading', { name: 'Pompeii Skip-the-Line Passes' })
    ).toBeInTheDocument();

    // Edit the booking
    fireEvent.click(
      screen.getByRole('button', { name: /Edit Pompeii Skip-the-Line Passes/i })
    );
    fireEvent.change(screen.getByLabelText(/Booking Title/i), {
      target: { value: 'Pompeii Private Guide & Passes' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Booking/i }));
    expect(
      screen.getByRole('heading', { name: 'Pompeii Private Guide & Passes' })
    ).toBeInTheDocument();

    // Delete the booking
    fireEvent.click(
      screen.getByRole('button', { name: /Delete Pompeii Private Guide & Passes/i })
    );
    const confirmModal = screen.getByRole('dialog');
    fireEvent.click(
      within(confirmModal).getByRole('button', { name: /^Delete$/i })
    );
    expect(
      screen.queryByRole('heading', { name: 'Pompeii Private Guide & Passes' })
    ).not.toBeInTheDocument();

    // Checklist: Add, toggle completion, reassign member (preserving completion), delete
    fireEvent.change(screen.getByLabelText(/New checklist task/i), {
      target: { value: 'Bring waterproof phone pouch' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add checklist item/i }));
    const taskText = screen.getByText('Bring waterproof phone pouch');
    expect(taskText).toBeInTheDocument();

    // Toggle completed
    fireEvent.click(taskText);
    expect(taskText.className).toContain('line-through');

    // Reassign to Maya (m2) while preserving completed state
    const reassignSelect = screen.getByLabelText(
      /Reassign Bring waterproof phone pouch/i
    ) as HTMLSelectElement;
    fireEvent.change(reassignSelect, { target: { value: 'm2' } });
    expect(reassignSelect.value).toBe('m2');
    expect(
      screen.getByText('Bring waterproof phone pouch').className
    ).toContain('line-through');

    // Delete checklist item
    fireEvent.click(
      screen.getByRole('button', { name: /Delete Bring waterproof phone pouch/i })
    );
    expect(
      screen.queryByLabelText(/Reassign Bring waterproof phone pouch/i)
    ).not.toBeInTheDocument();
  });
});
