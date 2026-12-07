import { describe, expect, it } from 'vitest';
import {
  buildTripPayloadFromTemplate,
  computeStayDurationLabel,
  extractTemplateDraftFromTrip,
  normalizeTemplateStops,
  templateToPreviewTrip,
  validateTemplateDraft,
} from '../templates';
import { Trip, TripTemplate } from '../../types';

describe('custom trip template utilities & validation', () => {
  const sampleTrip: Trip = {
    id: 'trip-raj-1',
    title: 'Rajasthan Heritage Trail',
    subtitle: 'Forts, stepwells & desert routes',
    region: 'Rajasthan, India',
    mapTheme: 'coastal',
    startDate: '2026-10-01',
    endDate: '2026-10-04',
    status: 'active',
    baseCurrency: 'INR',
    budget: 24000,
    memberIds: ['user-a', 'user-b'],
    accentColor: '#3B5BDB',
    days: [
      { date: '2026-10-01', label: 'Day 1', summary: 'Jaipur Arrival' },
      { date: '2026-10-02', label: 'Day 2', summary: 'Amber & City Palace' },
      { date: '2026-10-03', label: 'Day 3', summary: 'Ajmer Transit' },
      { date: '2026-10-04', label: 'Day 4', summary: 'Pushkar Lake' },
    ],
    stops: [
      {
        id: 'st-1',
        dayIndex: 0,
        order: 0,
        title: 'Jaipur Hotel',
        category: 'stay',
        address: 'MI Road, Jaipur',
        arrivalTime: '14:00',
        departureTime: '16:00',
        notes: 'Check-in & courtyard tea',
        confirmationCode: 'SECRET-CONF-999',
        lat: 26.9124,
        lng: 75.7873,
        transitToNext: {
          mode: 'drive',
          durationLabel: '2h 10m',
          distanceLabel: '135 km',
          isEstimate: false,
          source: 'osrm',
        },
      },
      {
        id: 'st-2',
        dayIndex: 2,
        order: 0,
        title: 'Ajmer Sharif Dargah',
        category: 'sightseeing',
        address: 'Ajmer, Rajasthan',
        arrivalTime: '09:30',
        departureTime: '12:00',
        lat: 26.4499,
        lng: 74.6399,
        transitToNext: {
          mode: 'train',
          durationLabel: '30m',
          distanceLabel: '15 km',
          isEstimate: true,
          source: 'straight-line',
        },
      },
    ],
    logistics: [
      {
        id: 'log-1',
        type: 'train',
        direction: 'transfer',
        title: 'Shatabdi Express',
        provider: 'Indian Railways',
        code: '12015',
        confirmationNumber: 'PNR-8821923',
        startDateTime: '2026-10-03T06:05',
        endDateTime: '2026-10-03T08:15',
        origin: 'Jaipur',
        destination: 'Ajmer',
        status: 'Confirmed',
      },
    ],
    checklist: [],
  };

  it('extracts reusable itinerary, times, stayDuration, coordinates, transport modes, and stripped logistics without secrets or members', () => {
    const draft = extractTemplateDraftFromTrip(sampleTrip);

    expect(draft.name).toBe('Rajasthan Heritage Trail Template');
    expect(draft.destination).toBe('Rajasthan, India');
    expect(draft.durationDays).toBe(4);
    expect(draft.visibility).toBe('private');
    expect(draft.stops).toHaveLength(2);
    expect(draft.stops[0]).toMatchObject({
      dayNumber: 1,
      order: 0,
      name: 'Jaipur Hotel',
      stayDuration: '2h',
      lat: 26.9124,
      lng: 75.7873,
    });
    expect(draft.stops[0].transitToNext?.mode).toBe('drive');
    expect(draft.stops[1]).toMatchObject({
      dayNumber: 3,
      order: 0,
      name: 'Ajmer Sharif Dargah',
      stayDuration: '2h 30m',
    });
    expect(draft.stops[1].transitToNext?.mode).toBe('train');

    // Reusable logistics retains only descriptive fields without confirmation codes/PNR
    expect(draft.reusableLogistics).toEqual([
      {
        type: 'train',
        direction: 'transfer',
        title: 'Shatabdi Express',
        provider: 'Indian Railways',
        origin: 'Jaipur',
        destination: 'Ajmer',
      },
    ]);
    expect(JSON.stringify(draft)).not.toContain('SECRET-CONF-999');
    expect(JSON.stringify(draft)).not.toContain('PNR-8821923');
    expect(JSON.stringify(draft)).not.toContain('user-b');
  });

  it('normalizes duplicate orders, out-of-range days, duplicate stop names, and empty coordinates cleanly', () => {
    const normalized = normalizeTemplateStops(
      [
        {
          dayNumber: 10,
          order: 0,
          name: 'Local Café',
          category: 'food',
          address: 'Center',
          arrivalTime: '09:00',
          departureTime: '09:45',
          stayDuration: '',
          lat: 26.9,
          lng: undefined, // partial coordinate must be cleared cleanly
        },
        {
          dayNumber: 1,
          order: 0,
          name: 'Local Café',
          category: 'food',
          address: 'North',
          arrivalTime: '11:00',
          departureTime: '12:15',
          stayDuration: '',
        },
        {
          dayNumber: 0,
          order: 0,
          name: 'Hotel Lobby',
          category: 'stay',
          address: 'Main',
          arrivalTime: '08:00',
          departureTime: '09:00',
          stayDuration: '',
        },
      ],
      3
    );

    expect(normalized).toHaveLength(3);
    expect(normalized[0]).toMatchObject({ dayNumber: 1, order: 0, name: 'Hotel Lobby' });
    expect(normalized[1]).toMatchObject({ dayNumber: 1, order: 1, name: 'Local Café', stayDuration: '1h 15m' });
    expect(normalized[2]).toMatchObject({
      dayNumber: 3,
      order: 0,
      name: 'Local Café',
      stayDuration: '45m',
      lat: undefined,
      lng: undefined,
    });
  });

  it('validates invalid template metadata & partial stop coordinates', () => {
    const draft = extractTemplateDraftFromTrip(sampleTrip);
    expect(validateTemplateDraft(draft)).toBeNull();
    expect(validateTemplateDraft({ ...draft, name: '   ' })).toMatch(/name is required/i);
    expect(validateTemplateDraft({ ...draft, durationDays: 0 })).toMatch(/duration/i);
    expect(validateTemplateDraft({ ...draft, estimatedBudget: -50 })).toMatch(/budget/i);
    expect(
      validateTemplateDraft({
        ...draft,
        stops: [{ ...draft.stops[0], lat: 26.9, lng: undefined }],
      })
    ).toMatch(/latitude and longitude/i);
  });

  it('builds an independent trip from a template with new IDs, recalculated dates, preserved leg modes, and preview helper', () => {
    const tpl: TripTemplate = {
      id: 'tpl-1',
      ownerId: 'user-a',
      ...extractTemplateDraftFromTrip(sampleTrip),
      stops: extractTemplateDraftFromTrip(sampleTrip).stops.map((s, i) => ({
        ...s,
        id: `tpl-stop-${i}`,
        templateId: 'tpl-1',
      })),
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };

    const created = buildTripPayloadFromTemplate(tpl, {
      title: 'Winter Rajasthan Run',
      destination: 'Rajasthan',
      startDate: '2027-02-10',
      endDate: '2027-02-13',
      baseCurrency: 'INR',
      budget: 30000,
      memberIds: ['user-a'],
      currentUserId: 'user-a',
    });

    expect(created.id).not.toBe(sampleTrip.id);
    expect(created.days.map((d) => d.date)).toEqual([
      '2027-02-10',
      '2027-02-11',
      '2027-02-12',
      '2027-02-13',
    ]);
    expect(created.stops.map((s) => s.id)).not.toContain('tpl-stop-0');
    expect(created.stops[0]).toMatchObject({
      dayIndex: 0,
      order: 0,
      title: 'Jaipur Hotel',
      lat: 26.9124,
      lng: 75.7873,
    });
    expect(created.stops[1]).toMatchObject({
      dayIndex: 2,
      order: 0,
      title: 'Ajmer Sharif Dargah',
    });
    expect(created.stops[1].transitToNext?.mode).toBe('train');
    expect(created.logistics[0].confirmationNumber).toBe('');

    const preview = templateToPreviewTrip(tpl);
    expect(preview.stops).toHaveLength(2);
    expect(computeStayDurationLabel('10:00', '10:00')).toBe('');
  });
});
