import React, { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from 'react-leaflet';
import {
  AlertTriangle,
  LocateFixed,
  Maximize2,
  Minimize2,
  Navigation,
} from 'lucide-react';
import { ItineraryStop, TravelMode, Trip } from '../../types';
import {
  computeRouteLeg,
  estimateStraightLineRoute,
  hasValidCoordinates,
  RouteLegResult,
} from '../../utils/geo';

export const DAY_COLORS = [
  '#3B5BDB', // Day 1 Indigo
  '#0D9488', // Day 2 Teal
  '#F0523A', // Day 3 Coral
  '#D97706', // Day 4 Amber
  '#7C3AED', // Day 5 Violet
];

const MODE_DASH: Record<TravelMode, string | undefined> = {
  drive: undefined,
  train: '8 6',
  ferry: '3 6',
  walk: '3 5',
  flight: '10 6',
  transit: '6 4',
};

const MODE_COLOR: Record<TravelMode, string> = {
  drive: '#3B5BDB',
  train: '#4F46E5',
  ferry: '#0284C7',
  walk: '#059669',
  flight: '#7C3AED',
  transit: '#D97706',
};

interface NumberedStop extends ItineraryStop {
  globalIdx: number;
}

interface PinnedStop extends NumberedStop {
  lat: number;
  lng: number;
}

function createStopIcon(
  num: number,
  color: string,
  isActive: boolean
): L.DivIcon {
  const size = isActive ? 32 : 26;
  const ring = isActive
    ? `box-shadow: 0 0 0 5px ${color}33, 0 2px 8px rgba(15,23,42,0.28);`
    : 'box-shadow: 0 2px 6px rgba(15,23,42,0.25);';
  return L.divIcon({
    className: 'tripsplit-map-pin',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${color};color:#fff;border:2.5px solid #fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:${
      isActive ? 12 : 11
    }px;font-family:Inter,sans-serif;${ring}">${num}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

const MapViewportController: React.FC<{
  stops: PinnedStop[];
  activeStop: PinnedStop | null;
  fitNonce: number;
  expanded: boolean;
}> = ({ stops, activeStop, fitNonce, expanded }) => {
  const map = useMap();

  useEffect(() => {
    const t = setTimeout(() => {
      map.invalidateSize();
    }, 150);
    return () => clearTimeout(t);
  }, [expanded, map]);

  // Fit bounds whenever stops list changes or user clicks "Fit All"
  const boundsKey = stops
    .map((s) => `${s.id}:${s.lat.toFixed(4)},${s.lng.toFixed(4)}`)
    .join('|');

  useEffect(() => {
    if (stops.length === 0) return;
    if (stops.length === 1) {
      map.setView([stops[0].lat, stops[0].lng], 13, { animate: true });
      return;
    }
    const bounds = L.latLngBounds(stops.map((s) => [s.lat, s.lng]));
    map.fitBounds(bounds, { padding: [44, 44], maxZoom: 14, animate: true });
  }, [boundsKey, fitNonce, map]);

  // Pan gently when user clicks a different stop
  useEffect(() => {
    if (!activeStop) return;
    const currentBounds = map.getBounds();
    if (!currentBounds.contains([activeStop.lat, activeStop.lng])) {
      map.panTo([activeStop.lat, activeStop.lng], { animate: true });
    }
  }, [activeStop?.id, activeStop?.lat, activeStop?.lng, map]);

  return null;
};

interface InteractiveRouteMapProps {
  trip: Trip;
  selectedDayIndex: number | 'all';
  activeStopId: string | null;
  onSelectStop: (stopId: string) => void;
}

export const InteractiveRouteMap: React.FC<InteractiveRouteMapProps> = ({
  trip,
  selectedDayIndex,
  activeStopId,
  onSelectStop,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [fitNonce, setFitNonce] = useState(0);
  const [tileError, setTileError] = useState(false);
  const [legRoutes, setLegRoutes] = useState<Record<string, RouteLegResult>>({});

  // Globally number all stops so map pins match timeline numbering
  const allOrderedStops: NumberedStop[] = useMemo(
    () =>
      [...trip.stops]
        .sort((a, b) => a.dayIndex - b.dayIndex || a.order - b.order)
        .map((s, idx) => ({ ...s, globalIdx: idx + 1 })),
    [trip.stops]
  );

  const visibleStops = useMemo(
    () =>
      allOrderedStops.filter(
        (s) => selectedDayIndex === 'all' || s.dayIndex === selectedDayIndex
      ),
    [allOrderedStops, selectedDayIndex]
  );

  const pinnedStops: PinnedStop[] = useMemo(
    () =>
      visibleStops.filter((s): s is PinnedStop => hasValidCoordinates(s)),
    [visibleStops]
  );

  const unpinnedCount = visibleStops.length - pinnedStops.length;

  const activePinnedStop =
    pinnedStops.find((s) => s.id === activeStopId) ?? pinnedStops[0] ?? null;

  const activeVisibleStop =
    visibleStops.find((s) => s.id === activeStopId) ?? visibleStops[0] ?? null;

  // Compute consecutive route legs (OSRM for 'drive', straight-line estimate otherwise)
  const legsSignature = pinnedStops
    .map(
      (s) =>
        `${s.id}:${s.lat.toFixed(5)},${s.lng.toFixed(5)}:${
          s.transitToNext?.mode ?? 'drive'
        }`
    )
    .join('|');

  useEffect(() => {
    const controller = new AbortController();

    async function resolveLegs() {
      if (pinnedStops.length < 2) {
        setLegRoutes({});
        return;
      }

      const initial: Record<string, RouteLegResult> = {};
      const driveTasks: Array<{ key: string; from: PinnedStop; to: PinnedStop }> =
        [];

      for (let idx = 0; idx < pinnedStops.length - 1; idx++) {
        const curr = pinnedStops[idx];
        const next = pinnedStops[idx + 1];
        const mode = curr.transitToNext?.mode ?? 'drive';
        const key = `${curr.id}->${next.id}:${mode}`;
        initial[key] = estimateStraightLineRoute(curr, next, mode);
        if (mode === 'drive') {
          driveTasks.push({ key, from: curr, to: next });
        }
      }

      setLegRoutes(initial);

      if (driveTasks.length === 0) return;

      const resolved = await Promise.all(
        driveTasks.map(async (task) => ({
          key: task.key,
          result: await computeRouteLeg(task.from, task.to, 'drive', {
            signal: controller.signal,
          }),
        }))
      );

      if (controller.signal.aborted) return;

      setLegRoutes((prev) => {
        const nextMap = { ...prev };
        for (const item of resolved) {
          nextMap[item.key] = item.result;
        }
        return nextMap;
      });
    }

    void resolveLegs();

    return () => {
      controller.abort();
    };
  }, [legsSignature]);

  const initialCenter: [number, number] = activePinnedStop
    ? [activePinnedStop.lat, activePinnedStop.lng]
    : [20.5937, 78.9629]; // Sensible default center if no coordinates yet

  return (
    <div
      className={`bg-white rounded-2xl border border-[#E2E8F0] overflow-hidden flex flex-col shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
        expanded ? 'h-[580px]' : 'h-[400px] lg:h-[540px]'
      }`}
    >
      {/* Map Header */}
      <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between gap-2 bg-white">
        <div className="flex items-center gap-2 min-w-0">
          <Navigation className="h-4 w-4 text-[#3B5BDB] shrink-0" />
          <span className="text-xs font-semibold text-[#0F172A] truncate">
            Route Map · {pinnedStops.length} pinned
            {unpinnedCount > 0 ? ` (${unpinnedCount} unpinned)` : ''}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setFitNonce((n) => n + 1)}
            disabled={pinnedStops.length === 0}
            aria-label="Fit all stops on map"
            title="Fit all stops"
            className="h-7 w-7 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] disabled:opacity-40 flex items-center justify-center text-[#475569] cursor-pointer"
          >
            <LocateFixed className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            aria-label={expanded ? 'Collapse map' : 'Expand map'}
            className="hidden lg:inline-flex h-7 w-7 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] items-center justify-center text-[#475569] cursor-pointer"
          >
            {expanded ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Real Geographical Map Canvas */}
      <div className="relative flex-1 bg-[#EFF4F9] overflow-hidden">
        <MapContainer
          center={initialCenter}
          zoom={pinnedStops.length === 1 ? 13 : 5}
          scrollWheelZoom
          className="w-full h-full"
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            eventHandlers={{
              tileerror: () => setTileError(true),
              tileload: () => setTileError(false),
            }}
          />

          <MapViewportController
            stops={pinnedStops}
            activeStop={activePinnedStop}
            fitNonce={fitNonce}
            expanded={expanded}
          />

          {/* Consecutive Route Lines */}
          {pinnedStops.map((stop, idx) => {
            if (idx === pinnedStops.length - 1) return null;
            const next = pinnedStops[idx + 1];
            const mode = stop.transitToNext?.mode ?? 'drive';
            const key = `${stop.id}->${next.id}:${mode}`;
            const leg = legRoutes[key] ?? estimateStraightLineRoute(stop, next, mode);
            const isDashedEstimate =
              mode !== 'drive' || leg.source !== 'osrm';

            return (
              <Polyline
                key={key}
                positions={leg.geometry}
                pathOptions={{
                  color: MODE_COLOR[mode],
                  weight: mode === 'drive' && leg.source === 'osrm' ? 4 : 3,
                  opacity: 0.85,
                  dashArray: isDashedEstimate
                    ? MODE_DASH[mode] ?? '6 6'
                    : undefined,
                }}
              />
            );
          })}

          {/* Stop Markers */}
          {pinnedStops.map((stop) => {
            const color = DAY_COLORS[stop.dayIndex % DAY_COLORS.length];
            const isActive = activePinnedStop?.id === stop.id;
            return (
              <Marker
                key={stop.id}
                position={[stop.lat, stop.lng]}
                icon={createStopIcon(stop.globalIdx, color, isActive)}
                eventHandlers={{
                  click: () => onSelectStop(stop.id),
                }}
              >
                <Popup>
                  <div className="text-xs space-y-0.5 min-w-[140px]">
                    <p className="font-bold text-[#0F172A]">
                      {stop.globalIdx}. {stop.title}
                    </p>
                    <p className="text-[#64748B]">
                      Day {stop.dayIndex + 1} · {stop.arrivalTime} –{' '}
                      {stop.departureTime}
                    </p>
                    <p className="text-[#475569]">{stop.address}</p>
                  </div>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>

        {/* Tile Offline Notice */}
        {tileError && (
          <div className="absolute top-3 left-3 right-3 z-[400] bg-white/95 border border-[#FDE68A] rounded-lg px-3 py-1.5 flex items-center gap-2 text-[11px] text-[#92400E] shadow-xs">
            <AlertTriangle className="h-3.5 w-3.5 text-[#D97706] shrink-0" />
            <span>
              Map tiles temporarily unavailable — itinerary pins &amp; route estimates remain active.
            </span>
          </div>
        )}

        {/* Empty Coordinates Overlay */}
        {pinnedStops.length === 0 && (
          <div className="absolute inset-0 z-[400] bg-white/85 flex items-center justify-center p-6 text-center pointer-events-none">
            <div className="max-w-xs space-y-1.5">
              <p className="text-sm font-bold text-[#0F172A]">
                No pinned stops to display yet
              </p>
              <p className="text-xs text-[#64748B]">
                Add a stop with OpenStreetMap search or edit an existing stop to attach latitude &amp; longitude coordinates.
              </p>
            </div>
          </div>
        )}

        {/* Legend pill */}
        {pinnedStops.length > 0 && !tileError && (
          <div className="hidden sm:flex items-center gap-3 absolute top-3 right-3 z-[400] bg-white/95 rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-[10px] font-medium text-[#475569] shadow-xs">
            <span className="flex items-center gap-1">
              <span className="w-3 h-0.5 bg-[#3B5BDB] inline-block" />
              Drive (OSRM)
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3 h-0.5 border-t border-dashed border-[#4F46E5] inline-block" />
              Rail/Transit
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3 h-0.5 border-t border-dashed border-[#059669] inline-block" />
              Walk
            </span>
          </div>
        )}

        {/* Floating Active Stop Preview Card */}
        {activeVisibleStop && (
          <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:w-80 z-[400] bg-white/95 rounded-xl border border-[#E2E8F0] p-3 shadow-[0_8px_24px_rgba(15,23,42,0.12)] animate-fade-in">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-6 w-6 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor:
                      DAY_COLORS[activeVisibleStop.dayIndex % DAY_COLORS.length],
                  }}
                >
                  {activeVisibleStop.globalIdx}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0F172A] truncate">
                    {activeVisibleStop.title}
                  </p>
                  <p className="text-[11px] text-[#64748B] truncate">
                    Day {activeVisibleStop.dayIndex + 1} ·{' '}
                    {activeVisibleStop.arrivalTime} –{' '}
                    {activeVisibleStop.departureTime}
                  </p>
                </div>
              </div>
              {activeVisibleStop.confirmationCode && (
                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569] shrink-0">
                  {activeVisibleStop.confirmationCode}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#475569] mt-1.5 truncate">
              {activeVisibleStop.address}
            </p>
            {!hasValidCoordinates(activeVisibleStop) && (
              <p className="text-[10px] font-medium text-[#D97706] mt-1">
                No map coordinates — edit stop to pin location
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
