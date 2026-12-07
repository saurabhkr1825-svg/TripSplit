import { ItineraryStop, TransitSegment, TravelMode } from '../types';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface GeocodeResult {
  placeId: string;
  displayName: string;
  shortName: string;
  lat: number;
  lng: number;
  type?: string;
}

export interface GeocodeResponse {
  results: GeocodeResult[];
  error?: string;
}

export interface ReverseGeocodeResponse {
  name: string;
  address: string;
  lat: number;
  lng: number;
  error?: string;
}

export interface RouteLegResult {
  mode: TravelMode;
  geometry: [number, number][]; // [lat, lng][]
  distanceKm: number;
  durationMin: number;
  distanceLabel: string;
  durationLabel: string;
  isEstimate: boolean;
  source: 'osrm' | 'straight-line';
}

const EARTH_RADIUS_KM = 6371;
const MIN_NOMINATIM_INTERVAL_MS = 1000;

const MODE_SPEED_KMH: Record<TravelMode, number> = {
  walk: 4.8,
  drive: 58,
  transit: 32,
  ferry: 34,
  train: 110,
  flight: 750,
};

const geocodeCache = new Map<string, GeocodeResult[]>();
const reverseGeocodeCache = new Map<string, ReverseGeocodeResponse>();
const osrmRouteCache = new Map<string, RouteLegResult>();
let lastNominatimRequestAt = 0;

async function waitForNominatimSlot(signal?: AbortSignal): Promise<boolean> {
  const now = Date.now();
  const elapsed = now - lastNominatimRequestAt;
  if (elapsed < MIN_NOMINATIM_INTERVAL_MS) {
    await new Promise((resolve) =>
      setTimeout(resolve, MIN_NOMINATIM_INTERVAL_MS - elapsed)
    );
  }
  if (signal?.aborted) {
    return false;
  }
  lastNominatimRequestAt = Date.now();
  return true;
}

export function hasValidCoordinates(
  stop?: Partial<GeoPoint> | null
): stop is GeoPoint {
  if (!stop) return false;
  return (
    typeof stop.lat === 'number' &&
    typeof stop.lng === 'number' &&
    Number.isFinite(stop.lat) &&
    Number.isFinite(stop.lng) &&
    stop.lat >= -90 &&
    stop.lat <= 90 &&
    stop.lng >= -180 &&
    stop.lng <= 180
  );
}

export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '0 km';
  if (km < 1) {
    return `${Math.max(10, Math.round(km * 1000))} m`;
  }
  if (km < 100) {
    return `${km.toFixed(1)} km`;
  }
  return `${Math.round(km)} km`;
}

export function formatDurationMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '1 min';
  const totalMin = Math.max(1, Math.round(minutes));
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hrs === 0) return `${mins} min`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

/**
 * Computes a clearly labelled straight-line distance & duration estimate.
 */
export function estimateStraightLineRoute(
  from: GeoPoint,
  to: GeoPoint,
  mode: TravelMode
): RouteLegResult {
  const straightKm = haversineDistanceKm(from, bPoint(to));
  const speed = MODE_SPEED_KMH[mode] ?? 50;
  const baseMinutes = (straightKm / speed) * 60;
  const bufferMinutes = mode === 'flight' && straightKm > 50 ? 25 : 0;
  const durationMin = Math.max(1, Math.round(baseMinutes + bufferMinutes));

  return {
    mode,
    geometry: [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ],
    distanceKm: straightKm,
    durationMin,
    distanceLabel: `~${formatDistanceKm(straightKm)}`,
    durationLabel: `~${formatDurationMinutes(durationMin)}`,
    isEstimate: true,
    source: 'straight-line',
  };
}

function bPoint(p: GeoPoint): GeoPoint {
  return { lat: p.lat, lng: p.lng };
}

/**
 * Queries OpenStreetMap Nominatim with caching, request throttling, and graceful error handling.
 */
export async function searchPlaces(
  query: string,
  options?: { signal?: AbortSignal; limit?: number }
): Promise<GeocodeResponse> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return { results: [] };
  }

  const cacheKey = `${trimmed.toLowerCase()}__${options?.limit ?? 6}`;
  const cached = geocodeCache.get(cacheKey);
  if (cached) {
    return { results: cached };
  }

  // Respect Nominatim 1 req/sec rate limit
  const allowed = await waitForNominatimSlot(options?.signal);
  if (!allowed) {
    return { results: [] };
  }

  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('limit', String(options?.limit ?? 6));
    url.searchParams.set('q', trimmed);

    const res = await fetch(url.toString(), {
      method: 'GET',
      signal: options?.signal,
      headers: {
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      return {
        results: [],
        error: `Location search temporarily unavailable (${res.status}).`,
      };
    }

    const raw = (await res.json()) as Array<{
      place_id: number | string;
      display_name: string;
      name?: string;
      lat: string;
      lon: string;
      type?: string;
    }>;

    const results: GeocodeResult[] = raw
      .map((item) => {
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        const parts = item.display_name.split(',').map((p) => p.trim());
        const shortName = item.name?.trim() || parts[0] || item.display_name;
        return {
          placeId: String(item.place_id),
          displayName: item.display_name,
          shortName,
          lat,
          lng,
          type: item.type,
        };
      })
      .filter((r) => hasValidCoordinates(r));

    geocodeCache.set(cacheKey, results);
    return { results };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { results: [] };
    }
    return {
      results: [],
      error:
        'Unable to reach OpenStreetMap location search. You can still enter address and coordinates manually.',
    };
  }
}

/**
 * Reverse-geocodes WGS84 coordinates via OpenStreetMap Nominatim while sharing the
 * 1 req/sec rate limiter and preserving clicked coordinates on failure.
 */
export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
  options?: { signal?: AbortSignal }
): Promise<ReverseGeocodeResponse> {
  if (!hasValidCoordinates({ lat, lng })) {
    return {
      name: '',
      address: '',
      lat,
      lng,
      error: 'Invalid map coordinates selected.',
    };
  }

  const fixedLat = Number(lat.toFixed(6));
  const fixedLng = Number(lng.toFixed(6));
  const cacheKey = `${fixedLat.toFixed(5)},${fixedLng.toFixed(5)}`;
  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const allowed = await waitForNominatimSlot(options?.signal);
  if (!allowed) {
    return { name: '', address: '', lat: fixedLat, lng: fixedLng };
  }

  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('lat', String(fixedLat));
    url.searchParams.set('lon', String(fixedLng));

    const res = await fetch(url.toString(), {
      method: 'GET',
      signal: options?.signal,
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      return {
        name: '',
        address: '',
        lat: fixedLat,
        lng: fixedLng,
        error: `Unable to look up address (${res.status}). Coordinates are preserved—enter stop details manually.`,
      };
    }

    const data = (await res.json()) as {
      name?: string;
      display_name?: string;
      error?: string;
      address?: Record<string, string | undefined>;
    };

    if (data.error || (!data.display_name && !data.name)) {
      return {
        name: '',
        address: '',
        lat: fixedLat,
        lng: fixedLng,
        error:
          'No address found for this pin. Coordinates are preserved—enter a stop name manually.',
      };
    }

    const addrObj = data.address ?? {};
    const firstDisplayPart = data.display_name
      ? data.display_name.split(',')[0]?.trim()
      : '';
    const shortName =
      data.name?.trim() ||
      addrObj.tourism ||
      addrObj.historic ||
      addrObj.amenity ||
      addrObj.leisure ||
      addrObj.hotel ||
      addrObj.building ||
      addrObj.road ||
      addrObj.neighbourhood ||
      addrObj.suburb ||
      addrObj.city ||
      addrObj.town ||
      addrObj.village ||
      firstDisplayPart ||
      'Selected Stop';

    const result: ReverseGeocodeResponse = {
      name: shortName,
      address: data.display_name?.trim() || shortName,
      lat: fixedLat,
      lng: fixedLng,
    };
    reverseGeocodeCache.set(cacheKey, result);
    return result;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { name: '', address: '', lat: fixedLat, lng: fixedLng };
    }
    return {
      name: '',
      address: '',
      lat: fixedLat,
      lng: fixedLng,
      error:
        'Unable to reach OpenStreetMap reverse geocoding. Coordinates are preserved—enter stop details manually.',
    };
  }
}

/**
 * Computes route leg between two stops.
 * Uses OSRM driving API ONLY when `mode === 'drive'`.
 * Flights, trains, ferries, transit, and walking use straight-line estimates without calling OSRM road routing.
 */
export async function computeRouteLeg(
  from: GeoPoint,
  to: GeoPoint,
  mode: TravelMode,
  options?: { signal?: AbortSignal }
): Promise<RouteLegResult> {
  if (mode !== 'drive') {
    return estimateStraightLineRoute(from, to, mode);
  }

  const cacheKey = `${from.lat.toFixed(5)},${from.lng.toFixed(
    5
  )}->${to.lat.toFixed(5)},${to.lng.toFixed(5)}`;
  const cached = osrmRouteCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    const res = await fetch(url, {
      method: 'GET',
      signal: options?.signal,
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      return estimateStraightLineRoute(from, to, 'drive');
    }

    const data = (await res.json()) as {
      code?: string;
      routes?: Array<{
        distance: number; // meters
        duration: number; // seconds
        geometry?: {
          coordinates: [number, number][]; // [lng, lat][]
        };
      }>;
    };

    const route = data.routes?.[0];
    if (data.code !== 'Ok' || !route) {
      return estimateStraightLineRoute(from, to, 'drive');
    }

    const distanceKm = route.distance / 1000;
    const durationMin = Math.max(1, Math.round(route.duration / 60));
    const geometry: [number, number][] = route.geometry?.coordinates?.length
      ? route.geometry.coordinates.map(([lng, lat]) => [lat, lng])
      : [
          [from.lat, from.lng],
          [to.lat, to.lng],
        ];

    const result: RouteLegResult = {
      mode: 'drive',
      geometry,
      distanceKm,
      durationMin,
      distanceLabel: formatDistanceKm(distanceKm),
      durationLabel: formatDurationMinutes(durationMin),
      isEstimate: false,
      source: 'osrm',
    };

    osrmRouteCache.set(cacheKey, result);
    return result;
  } catch {
    return estimateStraightLineRoute(from, to, 'drive');
  }
}

export function clearGeoCachesForTesting(): void {
  geocodeCache.clear();
  reverseGeocodeCache.clear();
  osrmRouteCache.clear();
  lastNominatimRequestAt = 0;
}

/**
 * Builds an updated TransitSegment from a RouteLegResult while preserving user notes.
 */
export function transitSegmentFromRoute(
  leg: RouteLegResult,
  existingNotes?: string
): TransitSegment {
  return {
    mode: leg.mode,
    durationLabel: leg.durationLabel,
    distanceLabel: leg.distanceLabel,
    notes: existingNotes,
    isEstimate: leg.isEstimate,
    source: leg.source,
  };
}

/**
 * Backfills coordinates on legacy persisted stops matching seeded trips without losing edits.
 */
export function migrateStopsWithSeedGeo(
  stops: ItineraryStop[],
  seedStops: ItineraryStop[]
): ItineraryStop[] {
  const seedById = new Map(seedStops.map((s) => [s.id, s]));
  return stops.map((stop) => {
    if (hasValidCoordinates(stop)) return stop;
    const seed = seedById.get(stop.id);
    if (seed && hasValidCoordinates(seed)) {
      return {
        ...stop,
        lat: seed.lat,
        lng: seed.lng,
      };
    }
    return stop;
  });
}
