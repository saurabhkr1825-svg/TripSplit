import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearGeoCachesForTesting,
  computeRouteLeg,
  estimateStraightLineRoute,
  formatDistanceKm,
  formatDurationMinutes,
  hasValidCoordinates,
  haversineDistanceKm,
  migrateStopsWithSeedGeo,
  reverseGeocodeCoords,
  searchPlaces,
} from '../geo';
import { ItineraryStop } from '../../types';

describe('geo utilities, Nominatim geocoding & OSRM routing', () => {
  beforeEach(() => {
    clearGeoCachesForTesting();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('validates WGS84 coordinates and computes accurate haversine distances in India', () => {
    expect(hasValidCoordinates({ lat: 18.922, lng: 72.8347 })).toBe(true);
    expect(hasValidCoordinates({ lat: 95, lng: 72.8 })).toBe(false);
    expect(hasValidCoordinates({ lat: 18.9, lng: 185 })).toBe(false);
    expect(hasValidCoordinates({ lat: undefined, lng: 72.8 })).toBe(false);

    // Mumbai (Gateway of India) to Pune (~115-125 km straight line)
    const mumbai = { lat: 18.922, lng: 72.8347 };
    const pune = { lat: 18.5204, lng: 73.8567 };
    const dist = haversineDistanceKm(mumbai, pune);
    expect(dist).toBeGreaterThan(110);
    expect(dist).toBeLessThan(125);

    expect(formatDistanceKm(0.45)).toBe('450 m');
    expect(formatDistanceKm(14.24)).toBe('14.2 km');
    expect(formatDistanceKm(472.4)).toBe('472 km');
    expect(formatDurationMinutes(42)).toBe('42 min');
    expect(formatDurationMinutes(92)).toBe('1h 32m');
  });

  it('searches places via Nominatim, caches results, and handles errors gracefully', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          place_id: 101,
          name: 'Gateway of India',
          display_name: 'Gateway of India, Apollo Bandar, Colaba, Mumbai, Maharashtra, India',
          lat: '18.921984',
          lon: '72.834654',
          type: 'attraction',
        },
      ],
    });
    vi.stubGlobal('fetch', fetchMock);

    // Short query ignored
    const shortRes = await searchPlaces('a');
    expect(shortRes.results).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    // Real query hits Nominatim
    const res1 = await searchPlaces('Gateway of India Mumbai');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res1.error).toBeUndefined();
    expect(res1.results).toHaveLength(1);
    expect(res1.results[0]).toMatchObject({
      shortName: 'Gateway of India',
      lat: 18.921984,
      lng: 72.834654,
    });

    // Cached second call does not re-fetch
    const res2 = await searchPlaces('  gateway of india mumbai  ');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res2.results).toEqual(res1.results);

    // Network failure handled gracefully
    clearGeoCachesForTesting();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('Network offline'))
    );
    const errRes = await searchPlaces('Taj Mahal Agra');
    expect(errRes.results).toEqual([]);
    expect(errRes.error).toMatch(/Unable to reach OpenStreetMap/i);
  });

  it('uses OSRM only for driving mode and falls back to labelled straight-line estimates otherwise', async () => {
    const mumbai = { lat: 18.922, lng: 72.8347 };
    const pune = { lat: 18.5204, lng: 73.8567 };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [
          {
            distance: 148500, // 148.5 km
            duration: 10800, // 3h
            geometry: {
              coordinates: [
                [72.8347, 18.922],
                [73.3, 18.75],
                [73.8567, 18.5204],
              ],
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    // Non-driving modes MUST NOT call OSRM road routing
    for (const mode of ['flight', 'train', 'ferry', 'walk', 'transit'] as const) {
      const leg = await computeRouteLeg(mumbai, pune, mode);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(leg.isEstimate).toBe(true);
      expect(leg.source).toBe('straight-line');
      expect(leg.distanceLabel.startsWith('~')).toBe(true);
    }

    // Driving mode calls OSRM and flips [lng, lat] -> [lat, lng]
    const driveLeg = await computeRouteLeg(mumbai, pune, 'drive');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(driveLeg.source).toBe('osrm');
    expect(driveLeg.isEstimate).toBe(false);
    expect(driveLeg.distanceLabel).toBe('149 km');
    expect(driveLeg.durationLabel).toBe('3h');
    expect(driveLeg.geometry).toEqual([
      [18.922, 72.8347],
      [18.75, 73.3],
      [18.5204, 73.8567],
    ]);

    // Cached OSRM result avoids redundant calls
    await computeRouteLeg(mumbai, pune, 'drive');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // OSRM failure gracefully falls back to straight-line estimate
    clearGeoCachesForTesting();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 503 })
    );
    const fallbackDrive = await computeRouteLeg(mumbai, pune, 'drive');
    expect(fallbackDrive.source).toBe('straight-line');
    expect(fallbackDrive.isEstimate).toBe(true);
    expect(fallbackDrive).toEqual(
      estimateStraightLineRoute(mumbai, pune, 'drive')
    );
  });

  it('migrates legacy stops without overwriting existing coordinates or crashing on unpinned custom stops', () => {
    const seedStops: ItineraryStop[] = [
      {
        id: 'stop-a1',
        dayIndex: 0,
        order: 0,
        title: 'Rome FCO',
        category: 'transit',
        address: 'Rome',
        arrivalTime: '09:00',
        departureTime: '10:00',
        lat: 41.8003,
        lng: 12.2389,
      },
    ];

    const legacyStops: ItineraryStop[] = [
      {
        id: 'stop-a1',
        dayIndex: 0,
        order: 0,
        title: 'Rome FCO Custom Title',
        category: 'transit',
        address: 'Rome',
        arrivalTime: '09:00',
        departureTime: '10:00',
        mapX: 16,
        mapY: 20,
      },
      {
        id: 'stop-custom-unpinned',
        dayIndex: 0,
        order: 1,
        title: 'Old Custom Spot',
        category: 'food',
        address: 'Local Street',
        arrivalTime: '12:00',
        departureTime: '13:00',
        mapX: 40,
        mapY: 50,
      },
    ];

    const migrated = migrateStopsWithSeedGeo(legacyStops, seedStops);
    expect(migrated[0].title).toBe('Rome FCO Custom Title');
    expect(migrated[0].lat).toBe(41.8003);
    expect(migrated[0].lng).toBe(12.2389);
    expect(migrated[1].lat).toBeUndefined();
    expect(migrated[1].lng).toBeUndefined();
  });

  it('reverse geocodes map coordinates via Nominatim, caches results, and retains coords on failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        name: 'Hawa Mahal',
        display_name:
          'Hawa Mahal, Badi Choupad, Pink City, Jaipur, Rajasthan, India',
        address: {
          tourism: 'Hawa Mahal',
          city: 'Jaipur',
          state: 'Rajasthan',
          country: 'India',
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const res1 = await reverseGeocodeCoords(26.92393612, 75.82674434);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('nominatim.openstreetmap.org/reverse');
    expect(calledUrl).toContain('lat=26.923936');
    expect(calledUrl).toContain('lon=75.826744');
    expect(res1).toMatchObject({
      name: 'Hawa Mahal',
      address: 'Hawa Mahal, Badi Choupad, Pink City, Jaipur, Rajasthan, India',
      lat: 26.923936,
      lng: 75.826744,
    });
    expect(res1.error).toBeUndefined();

    // Cached second call skips network
    const res2 = await reverseGeocodeCoords(26.923936, 75.826744);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res2).toEqual(res1);

    // Invalid coordinates short-circuit cleanly
    const invalidRes = await reverseGeocodeCoords(95, 75.8);
    expect(invalidRes.error).toMatch(/Invalid map coordinates/i);

    // HTTP failure retains clicked coordinates for manual entry
    clearGeoCachesForTesting();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 503 })
    );
    const failRes = await reverseGeocodeCoords(26.449895, 74.639916);
    expect(failRes.name).toBe('');
    expect(failRes.address).toBe('');
    expect(failRes.lat).toBe(26.449895);
    expect(failRes.lng).toBe(74.639916);
    expect(failRes.error).toMatch(/Coordinates are preserved/i);

    // Network offline error retains coordinates cleanly too
    clearGeoCachesForTesting();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('Network down'))
    );
    const netErr = await reverseGeocodeCoords(24.576442, 73.683511);
    expect(netErr.lat).toBe(24.576442);
    expect(netErr.lng).toBe(73.683511);
    expect(netErr.error).toMatch(/Unable to reach OpenStreetMap/i);
  });
});
