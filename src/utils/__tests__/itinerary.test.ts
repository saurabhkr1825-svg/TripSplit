import { describe, expect, it } from 'vitest';
import {
  applyStopRemoval,
  applyStopReorder,
  applyStopTravelModeUpdate,
  applyStopUpdate,
  ensureTripMembers,
  normalizeDraftItineraryStops,
  recalculateStopEstimates,
  reindexDayStops,
} from '../itinerary';
import { ItineraryStop, Trip } from '../../types';

function makeStop(
  overrides: Partial<ItineraryStop> & Pick<ItineraryStop, 'id' | 'dayIndex' | 'order' | 'title'>
): ItineraryStop {
  return {
    category: 'sightseeing',
    address: 'Test Address',
    arrivalTime: '10:00',
    departureTime: '12:00',
    ...overrides,
  };
}

describe('itinerary helpers & member hydration', () => {
  it('derives default tripMembers with creator admin role only when missing', () => {
    const legacyTrip: Trip = {
      id: 'trip-legacy',
      title: 'Legacy Trip',
      subtitle: 'Sub',
      region: 'India',
      mapTheme: 'coastal',
      startDate: '2027-01-10',
      endDate: '2027-01-12',
      status: 'planning',
      baseCurrency: 'INR',
      budget: 10000,
      memberIds: ['u1', 'u2'],
      createdBy: 'u2',
      accentColor: '#3B5BDB',
      days: [{ date: '2027-01-10', label: 'Day 1', summary: 'Arrival' }],
      stops: [],
      logistics: [],
      checklist: [],
    };

    const hydrated = ensureTripMembers(legacyTrip);
    expect(hydrated.tripMembers).toHaveLength(2);
    expect(hydrated.tripMembers?.[0]).toMatchObject({
      memberId: 'u1',
      role: 'member',
      status: 'active',
      joinedAt: '2027-01-10T00:00:00Z',
    });
    expect(hydrated.tripMembers?.[1]).toMatchObject({
      memberId: 'u2',
      role: 'admin',
      status: 'active',
    });

    // Preserves explicit tripMembers unchanged
    expect(ensureTripMembers(hydrated)).toBe(hydrated);
  });

  it('reindexes day stops sequentially and updates cross-day moves accurately', () => {
    const stops: ItineraryStop[] = [
      makeStop({ id: 's1', dayIndex: 0, order: 0, title: 'Stop A', lat: 19.076, lng: 72.8777 }),
      makeStop({ id: 's2', dayIndex: 0, order: 1, title: 'Stop B', lat: 18.5204, lng: 73.8567 }),
      makeStop({ id: 's3', dayIndex: 1, order: 0, title: 'Stop C' }),
    ];

    const moved = applyStopUpdate(stops, 's1', { dayIndex: 1, title: 'Stop A Moved' });
    expect(moved).not.toBeNull();

    const day0 = moved!.nextStops.filter((s) => s.dayIndex === 0);
    const day1 = moved!.nextStops
      .filter((s) => s.dayIndex === 1)
      .sort((a, b) => a.order - b.order);

    expect(day0.map((s) => [s.id, s.order])).toEqual([['s2', 0]]);
    expect(day1.map((s) => [s.id, s.order, s.title])).toEqual([
      ['s3', 0, 'Stop C'],
      ['s1', 1, 'Stop A Moved'],
    ]);
    expect(moved!.changedStops.map((s) => s.id)).toContain('s1');
    expect(moved!.changedStops.map((s) => s.id)).toContain('s2');
  });

  it('removes stops, reindexes remaining day stops, and handles boundary reorders safely', () => {
    const stops: ItineraryStop[] = [
      makeStop({ id: 's1', dayIndex: 0, order: 0, title: 'First', lat: 19.0, lng: 72.8, transitToNext: { mode: 'walk', durationLabel: '—', distanceLabel: '—', isEstimate: true, source: 'straight-line' } }),
      makeStop({ id: 's2', dayIndex: 0, order: 1, title: 'Second', lat: 19.1, lng: 72.9 }),
      makeStop({ id: 's3', dayIndex: 0, order: 2, title: 'Third', lat: 19.2, lng: 73.0 }),
    ];

    // Out-of-bounds reorders return null without mutating
    expect(applyStopReorder(stops, 's1', 'up')).toBeNull();
    expect(applyStopReorder(stops, 's3', 'down')).toBeNull();

    const swapped = applyStopReorder(stops, 's2', 'up')!;
    expect(
      swapped.nextStops
        .sort((a, b) => a.order - b.order)
        .map((s) => s.id)
    ).toEqual(['s2', 's1', 's3']);

    const removed = applyStopRemoval(stops, 's1')!;
    expect(removed.removed.id).toBe('s1');
    expect(
      removed.nextStops
        .sort((a, b) => a.order - b.order)
        .map((s) => [s.id, s.order])
    ).toEqual([
      ['s2', 0],
      ['s3', 1],
    ]);
  });

  it('updates stop travel modes, calculates straight-line estimates, and clamps shrunk draft days', () => {
    const stops: ItineraryStop[] = [
      makeStop({ id: 's1', dayIndex: 0, order: 0, title: 'Origin', lat: 19.076, lng: 72.8777 }),
      makeStop({ id: 's2', dayIndex: 4, order: 5, title: 'Far Day', lat: 18.5204, lng: 73.8567 }),
    ];

    const modeUpdated = applyStopTravelModeUpdate(stops, 's1', 'train')!;
    const updatedS1 = modeUpdated.updatedStop;
    expect(updatedS1.transitToNext?.mode).toBe('train');
    expect(updatedS1.transitToNext?.source).toBe('straight-line');
    expect(updatedS1.transitToNext?.distanceLabel).not.toBe('—');

    const clamped = normalizeDraftItineraryStops(modeUpdated.nextStops, 1);
    expect(clamped.find((s) => s.id === 's2')?.dayIndex).toBe(1);
    expect(clamped.find((s) => s.id === 's2')?.order).toBe(0);
    expect(
      reindexDayStops(clamped, 1)
        .filter((s) => s.dayIndex === 1)
        .every((s, idx) => s.order === idx)
    ).toBe(true);
    expect(recalculateStopEstimates(clamped)[0].transitToNext?.mode).toBe('train');
  });
});
