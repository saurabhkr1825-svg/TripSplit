import React, { useState } from 'react';
import {
  LocateFixed,
  Maximize2,
  Minimize2,
  Navigation,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ItineraryStop, TravelMode, Trip } from '../../types';

export const DAY_COLORS = [
  '#3B5BDB', // Day 1 Indigo
  '#0D9488', // Day 2 Teal
  '#F0523A', // Day 3 Coral
  '#D97706', // Day 4 Amber
  '#7C3AED', // Day 5 Violet
];

const MODE_DASH: Record<TravelMode, string | undefined> = {
  drive: undefined,
  train: '6 4',
  ferry: '2 4',
  walk: '2 3',
  flight: '8 5',
  transit: '5 3',
};

const MODE_COLOR: Record<TravelMode, string> = {
  drive: '#3B5BDB',
  train: '#4F46E5',
  ferry: '#0284C7',
  walk: '#059669',
  flight: '#7C3AED',
  transit: '#D97706',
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
  const [zoom, setZoom] = useState(1);
  const [expanded, setExpanded] = useState(false);

  const orderedStops: (ItineraryStop & { globalIdx: number })[] = [...trip.stops]
    .sort((a, b) => a.dayIndex - b.dayIndex || a.order - b.order)
    .filter((s) => selectedDayIndex === 'all' || s.dayIndex === selectedDayIndex)
    .map((s, idx) => ({ ...s, globalIdx: idx + 1 }));

  const activeStop =
    orderedStops.find((s) => s.id === activeStopId) ?? orderedStops[0] ?? null;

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
            Multi-Stop Route Map · {orderedStops.length} stops
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.85, Number((z - 0.15).toFixed(2))))}
            aria-label="Zoom out map"
            className="h-7 w-7 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] flex items-center justify-center text-[#475569] cursor-pointer"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
            aria-label="Zoom in map"
            className="h-7 w-7 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] flex items-center justify-center text-[#475569] cursor-pointer"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            aria-label="Reset map zoom"
            className="h-7 w-7 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] flex items-center justify-center text-[#475569] cursor-pointer"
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

      {/* Vector Map Canvas */}
      <div className="relative flex-1 bg-[#EFF4F9] overflow-hidden select-none">
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="xMidYMid slice"
          className="w-full h-full transition-transform duration-200"
          style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
        >
          <defs>
            <pattern
              id={`grid-${trip.id}`}
              width="10"
              height="10"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 10 0 L 0 0 0 10"
                fill="none"
                stroke="#DCE5F0"
                strokeWidth="0.22"
              />
            </pattern>
          </defs>

          {/* Base Terrain */}
          <rect width="100" height="100" fill="#F4F6F8" />
          <rect width="100" height="100" fill={`url(#grid-${trip.id})`} />

          {/* Theme-specific stylized geography */}
          {trip.mapTheme === 'coastal' && (
            <g>
              {/* Tyrrhenian Sea */}
              <path
                d="M 0 58 Q 22 45, 42 56 T 72 78 Q 84 82, 100 72 L 100 100 L 0 100 Z"
                fill="#DCECF9"
              />
              <path
                d="M 0 58 Q 22 45, 42 56 T 72 78 Q 84 82, 100 72"
                fill="none"
                stroke="#B6D5F0"
                strokeWidth="0.6"
              />
              {/* Green hills */}
              <ellipse cx="76" cy="48" rx="18" ry="12" fill="#E6F1E8" />
              <ellipse cx="28" cy="24" rx="16" ry="11" fill="#EBF0E8" />
              {/* Tiber river hint */}
              <path
                d="M 24 0 Q 29 18, 25 32 T 12 53"
                fill="none"
                stroke="#C8E0F4"
                strokeWidth="0.9"
              />
              <text x="12" y="84" fontSize="3.2" fill="#6488A8" fontWeight="600">
                TYRRHENIAN SEA
              </text>
              <text x="20" y="14" fontSize="2.7" fill="#64748B" fontWeight="600">
                ROMA
              </text>
              <text x="48" y="42" fontSize="2.5" fill="#64748B" fontWeight="600">
                NAPOLI
              </text>
              <text x="72" y="84" fontSize="2.4" fill="#6488A8" fontWeight="600">
                AMALFI COAST
              </text>
            </g>
          )}

          {trip.mapTheme === 'metro' && (
            <g>
              {/* Tokyo Bay & Pacific */}
              <path
                d="M 0 72 Q 35 68, 62 76 T 100 58 L 100 100 L 0 100 Z"
                fill="#DCECF9"
              />
              {/* Mountain ridge */}
              <path
                d="M 15 18 Q 36 30, 52 20 T 86 24"
                fill="none"
                stroke="#DCE8DF"
                strokeWidth="5"
                strokeLinecap="round"
              />
              {/* Rail corridor */}
              <path
                d="M 24 50 C 42 55, 58 48, 76 46"
                fill="none"
                stroke="#CBD5E1"
                strokeWidth="1.2"
                strokeDasharray="1.5 1.5"
              />
              <text x="22" y="40" fontSize="2.8" fill="#64748B" fontWeight="600">
                KYOTO
              </text>
              <text x="70" y="34" fontSize="2.8" fill="#64748B" fontWeight="600">
                TOKYO
              </text>
              <text x="72" y="85" fontSize="2.6" fill="#6488A8" fontWeight="600">
                PACIFIC BAY
              </text>
            </g>
          )}

          {trip.mapTheme === 'alpine' && (
            <g>
              {/* Bow River */}
              <path
                d="M 12 18 Q 36 42, 54 56 T 94 74"
                fill="none"
                stroke="#C8E0F4"
                strokeWidth="1.4"
              />
              {/* Alpine peaks & national park */}
              <polygon points="18,32 25,19 32,32" fill="#E2EBE5" />
              <polygon points="34,26 42,14 50,26" fill="#E2EBE5" />
              <ellipse cx="32" cy="44" rx="22" ry="15" fill="#E6F1E8" opacity="0.7" />
              <text x="20" y="54" fontSize="2.6" fill="#547460" fontWeight="600">
                BANFF NATIONAL PARK
              </text>
              <text x="75" y="64" fontSize="2.6" fill="#64748B" fontWeight="600">
                CALGARY
              </text>
            </g>
          )}

          {/* Route Polylines between ordered stops */}
          {orderedStops.map((stop, idx) => {
            if (idx === orderedStops.length - 1) return null;
            const next = orderedStops[idx + 1];
            const mode = stop.transitToNext?.mode ?? 'drive';
            const midX = (stop.mapX + next.mapX) / 2;
            const midY = (stop.mapY + next.mapY) / 2 - 4;
            const d = `M ${stop.mapX} ${stop.mapY} Q ${midX} ${midY}, ${next.mapX} ${next.mapY}`;

            return (
              <g key={`${stop.id}-${next.id}`}>
                <path
                  d={d}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  opacity="0.85"
                />
                <path
                  d={d}
                  fill="none"
                  stroke={MODE_COLOR[mode]}
                  strokeWidth="0.9"
                  strokeDasharray={MODE_DASH[mode]}
                  strokeLinecap="round"
                />
              </g>
            );
          })}

          {/* Stop Markers */}
          {orderedStops.map((stop) => {
            const color = DAY_COLORS[stop.dayIndex % DAY_COLORS.length];
            const isActive = activeStop?.id === stop.id;
            return (
              <g
                key={stop.id}
                transform={`translate(${stop.mapX}, ${stop.mapY})`}
                onClick={() => onSelectStop(stop.id)}
                className="cursor-pointer"
              >
                {isActive && (
                  <circle
                    r="5.2"
                    fill={color}
                    opacity="0.22"
                  />
                )}
                <circle
                  r={isActive ? '3.4' : '2.8'}
                  fill={color}
                  stroke="#FFFFFF"
                  strokeWidth="0.8"
                />
                <text
                  textAnchor="middle"
                  dy="0.95"
                  fontSize="2.4"
                  fontWeight="700"
                  fill="#FFFFFF"
                >
                  {stop.globalIdx}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Floating Active Stop Preview Card */}
        {activeStop && (
          <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:w-80 bg-white/95 rounded-xl border border-[#E2E8F0] p-3 shadow-[0_8px_24px_rgba(15,23,42,0.12)] animate-fade-in">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-6 w-6 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor:
                      DAY_COLORS[activeStop.dayIndex % DAY_COLORS.length],
                  }}
                >
                  {activeStop.globalIdx}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0F172A] truncate">
                    {activeStop.title}
                  </p>
                  <p className="text-[11px] text-[#64748B] truncate">
                    Day {activeStop.dayIndex + 1} · {activeStop.arrivalTime} –{' '}
                    {activeStop.departureTime}
                  </p>
                </div>
              </div>
              {activeStop.confirmationCode && (
                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569] shrink-0">
                  {activeStop.confirmationCode}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#475569] mt-1.5 truncate">
              {activeStop.address}
            </p>
          </div>
        )}

        {/* Legend pill */}
        <div className="hidden sm:flex items-center gap-3 absolute top-3 left-3 bg-white/95 rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-[10px] font-medium text-[#475569] shadow-xs">
          <span className="flex items-center gap-1">
            <span className="w-3 h-0.5 bg-[#4F46E5] inline-block border-t border-dashed border-[#4F46E5]" />
            Train
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-0.5 bg-[#0284C7] inline-block" />
            Ferry
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-0.5 bg-[#3B5BDB] inline-block" />
            Drive
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-0.5 bg-[#059669] inline-block" />
            Walk
          </span>
        </div>
      </div>
    </div>
  );
};
