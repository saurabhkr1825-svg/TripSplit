import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import {
  AlertTriangle,
  Crosshair,
  LocateFixed,
  Maximize2,
  Minimize2,
  Navigation,
  Pencil,
  Trash2,
  X,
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

function createDraftPinIcon(): L.DivIcon {
  return L.divIcon({
    className: 'tripsplit-draft-pin',
    html: `<div style="width:32px;height:32px;border-radius:9999px;background:#F0523A;color:#fff;border:3px solid #fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:16px;font-family:Inter,sans-serif;box-shadow:0 0 0 6px rgba(240,82,58,0.28),0 4px 10px rgba(15,23,42,0.28);">+</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

const MapClickHandler: React.FC<{
  selectionMode: boolean;
  onMapClick?: (lat: number, lng: number) => void;
}> = ({ selectionMode, onMapClick }) => {
  const selectionModeRef = useRef(selectionMode);
  const onMapClickRef = useRef(onMapClick);
  const mountedRef = useRef(true);

  selectionModeRef.current = selectionMode;
  onMapClickRef.current = onMapClick;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handlers = useMemo(
    () => ({
      click(e: L.LeafletMouseEvent) {
        if (!mountedRef.current || !selectionModeRef.current || !onMapClickRef.current) {
          return;
        }
        onMapClickRef.current(e.latlng.lat, e.latlng.lng);
      },
    }),
    []
  );

  useMapEvents(handlers);
  return null;
};

const MapViewportController: React.FC<{
  stops: PinnedStop[];
  activeStop: PinnedStop | null;
  fitNonce: number;
  expanded: boolean;
}> = ({ stops, activeStop, fitNonce, expanded }) => {
  const map = useMap();
  const stopsRef = useRef<PinnedStop[]>(stops);
  stopsRef.current = stops;

  useEffect(() => {
    const t = setTimeout(() => {
      map.invalidateSize();
    }, 150);
    return () => clearTimeout(t);
  }, [expanded, map]);

  useEffect(() => {
    const container =
      typeof map.getContainer === 'function' ? map.getContainer() : null;
    if (!container || typeof ResizeObserver === 'undefined') return;

    let lastWidth = 0;
    let lastHeight = 0;
    let rafId: number | null = null;

    const handleDimensions = (width: number, height: number) => {
      if (width <= 0 || height <= 0) {
        lastWidth = 0;
        lastHeight = 0;
        return;
      }

      if (
        Math.abs(width - lastWidth) < 1 &&
        Math.abs(height - lastHeight) < 1
      ) {
        return;
      }

      const wasHidden = lastWidth === 0 || lastHeight === 0;
      lastWidth = width;
      lastHeight = height;

      map.invalidateSize();

      if (wasHidden && stopsRef.current.length > 0) {
        if (stopsRef.current.length === 1) {
          map.setView(
            [stopsRef.current[0].lat, stopsRef.current[0].lng],
            13,
            { animate: false }
          );
        } else {
          const bounds = L.latLngBounds(
            stopsRef.current.map((s) => [s.lat, s.lng])
          );
          map.fitBounds(bounds, {
            padding: [44, 44],
            maxZoom: 14,
            animate: false,
          });
        }
      }
    };

    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(() => {
          rafId = null;
          handleDimensions(width, height);
        });
      } else {
        handleDimensions(width, height);
      }
    });

    observer.observe(container);

    return () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      observer.disconnect();
    };
  }, [map]);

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
  selectionMode?: boolean;
  draftPin?: { lat: number; lng: number; label?: string } | null;
  onMapClick?: (lat: number, lng: number) => void;
  onCancelSelection?: () => void;
  onEditStop?: (stop: ItineraryStop) => void;
  onDeleteStop?: (stop: ItineraryStop) => void;
  compactHeight?: boolean;
}

export const InteractiveRouteMap: React.FC<InteractiveRouteMapProps> = ({
  trip,
  selectedDayIndex,
  activeStopId,
  onSelectStop,
  selectionMode = false,
  draftPin = null,
  onMapClick,
  onCancelSelection,
  onEditStop,
  onDeleteStop,
  compactHeight = false,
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
      className={`bg-white rounded-2xl border overflow-hidden flex flex-col shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
        selectionMode
          ? 'border-[#3B5BDB] ring-2 ring-[#EDF2FF]'
          : 'border-[#E2E8F0]'
      } ${
        expanded
          ? 'h-[580px]'
          : compactHeight
          ? 'h-[340px] sm:h-[380px]'
          : 'h-[400px] lg:h-[540px]'
      }`}
    >
      {/* Map Header */}
      <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between gap-2 bg-white">
        <div className="flex items-center gap-2 min-w-0">
          {selectionMode ? (
            <Crosshair className="h-4 w-4 text-[#F0523A] shrink-0" />
          ) : (
            <Navigation className="h-4 w-4 text-[#3B5BDB] shrink-0" />
          )}
          <span className="text-xs font-semibold text-[#0F172A] truncate">
            {selectionMode
              ? 'Map Selection Mode · Click map to place stop'
              : `Route Map · ${pinnedStops.length} pinned${
                  unpinnedCount > 0 ? ` (${unpinnedCount} unpinned)` : ''
                }`}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {selectionMode && onCancelSelection && (
            <button
              type="button"
              onClick={onCancelSelection}
              className="inline-flex items-center gap-1 h-7 px-2 rounded-lg border border-[#E2E8F0] bg-[#FFF1F2] text-[#E11D48] hover:bg-[#FFE4E6] text-[11px] font-semibold cursor-pointer"
            >
              <X className="h-3 w-3" />
              Done Picking
            </button>
          )}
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

      {/* Selection Mode Instruction Bar (outside map canvas so zoom & legend remain clear) */}
      {selectionMode && (
        <div
          data-testid="map-selection-banner"
          className="px-4 py-2 border-b border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A] text-xs font-medium flex items-center gap-2"
        >
          <Crosshair className="h-3.5 w-3.5 text-[#F0523A] shrink-0" />
          <span>
            {draftPin
              ? 'Pin placed — configure stop below or click elsewhere on the map to move pin.'
              : 'Click anywhere on the map to select a location.'}
          </span>
        </div>
      )}

      {/* Real Geographical Map Canvas */}
      <div
        className={`relative flex-1 bg-[#EFF4F9] overflow-hidden ${
          selectionMode ? '[&_.leaflet-container]:!cursor-crosshair' : ''
        }`}
      >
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

          {selectionMode && (
            <MapClickHandler
              selectionMode={selectionMode}
              onMapClick={onMapClick}
            />
          )}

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
          {/* Temporary Draft Selection Marker */}
          {draftPin && hasValidCoordinates(draftPin) && (
            <Marker
              position={[draftPin.lat, draftPin.lng]}
              icon={createDraftPinIcon()}
            >
              <Popup>
                <div className="text-xs space-y-0.5">
                  <p className="font-bold text-[#F0523A]">
                    {draftPin.label || 'Selected Location'}
                  </p>
                  <p className="font-mono text-[11px] text-[#64748B]">
                    {draftPin.lat.toFixed(5)}, {draftPin.lng.toFixed(5)}
                  </p>
                </div>
              </Popup>
            </Marker>
          )}
        </MapContainer>

        {/* Tile Offline Notice */}
        {tileError && (
          <div className="absolute top-3 left-14 right-3 z-[400] bg-white/95 border border-[#FDE68A] rounded-lg px-3 py-1.5 flex items-center gap-2 text-[11px] text-[#92400E] shadow-xs pointer-events-none">
            <AlertTriangle className="h-3.5 w-3.5 text-[#D97706] shrink-0" />
            <span>
              Map tiles temporarily unavailable — itinerary pins &amp; route estimates remain active.
            </span>
          </div>
        )}

        {/* Empty Coordinates Overlay */}
        {pinnedStops.length === 0 && !draftPin && (
          <div className="absolute inset-0 z-[400] bg-white/70 flex items-center justify-center p-6 text-center pointer-events-none">
            <div className="max-w-xs space-y-1.5">
              <p className="text-sm font-bold text-[#0F172A]">
                {selectionMode
                  ? 'Click anywhere on the map to add your first stop'
                  : 'No pinned stops to display yet'}
              </p>
              <p className="text-xs text-[#64748B]">
                {selectionMode
                  ? 'Clicking a location drops a temporary pin and automatically looks up the place name and address.'
                  : 'Use "Add Stop on Map", search via OpenStreetMap, or enter latitude & longitude coordinates.'}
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
        {!selectionMode && activeVisibleStop && (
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
              <div className="flex items-center gap-1 shrink-0">
                {activeVisibleStop.confirmationCode && (
                  <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569] shrink-0">
                    {activeVisibleStop.confirmationCode}
                  </span>
                )}
                {onEditStop && (
                  <button
                    type="button"
                    onClick={() => onEditStop(activeVisibleStop)}
                    aria-label={`Edit selected marker ${activeVisibleStop.title}`}
                    className="p-1 rounded-md text-[#475569] hover:bg-[#EDF2FF] hover:text-[#3B5BDB] cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
                {onDeleteStop && (
                  <button
                    type="button"
                    onClick={() => onDeleteStop(activeVisibleStop)}
                    aria-label={`Remove selected marker ${activeVisibleStop.title}`}
                    className="p-1 rounded-md text-[#475569] hover:bg-[#FFF1F2] hover:text-[#E11D48] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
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
