import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  BedDouble,
  Bus,
  Camera,
  Car,
  Clock,
  Footprints,
  MapPin,
  Pencil,
  Plane,
  Plus,
  Receipt,
  Ship,
  Sparkles,
  Trash2,
  Train,
  Utensils,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Expense, ItineraryStop, StopCategory, TravelMode, Trip } from '../../types';
import { formatCurrency } from '../../utils/currency';
import { hasValidCoordinates } from '../../utils/geo';
import { calculateStopExpensesTotal } from '../../utils/settlements';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { DAY_COLORS } from './InteractiveRouteMap';

const CATEGORY_META: Record<
  StopCategory,
  { label: string; icon: React.FC<{ className?: string }>; badge: 'indigo' | 'emerald' | 'amber' | 'sky' | 'neutral' }
> = {
  stay: { label: 'Stay', icon: BedDouble, badge: 'indigo' },
  food: { label: 'Dining', icon: Utensils, badge: 'amber' },
  sightseeing: { label: 'Sightseeing', icon: Camera, badge: 'emerald' },
  transit: { label: 'Transit', icon: Train, badge: 'sky' },
  activity: { label: 'Activity', icon: Sparkles, badge: 'neutral' },
};

const TRAVEL_MODES: {
  id: TravelMode;
  label: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'walk', label: 'Walk', icon: Footprints },
  { id: 'train', label: 'Train', icon: Train },
  { id: 'ferry', label: 'Ferry', icon: Ship },
  { id: 'drive', label: 'Drive', icon: Car },
  { id: 'transit', label: 'Transit', icon: Bus },
  { id: 'flight', label: 'Flight', icon: Plane },
];

interface ItineraryTimelineProps {
  trip: Trip;
  selectedDayIndex: number | 'all';
  onSelectDay: (day: number | 'all') => void;
  activeStopId: string | null;
  onSelectStop: (stopId: string) => void;
  onOpenAddStop?: (dayIndex?: number) => void;
  onOpenEditStop?: (stop: ItineraryStop) => void;
  onMoveStop?: (stopId: string, direction: 'up' | 'down') => void;
  onMoveStopToDay?: (stopId: string, targetDayIndex: number) => void;
  onDeleteStop?: (stop: ItineraryStop) => void;
  onChangeTravelMode?: (stopId: string, mode: TravelMode) => void;
  hideExpenseLinks?: boolean;
  readOnly?: boolean;
}

export const ItineraryTimeline: React.FC<ItineraryTimelineProps> = ({
  trip,
  selectedDayIndex,
  onSelectDay,
  activeStopId,
  onSelectStop,
  onOpenAddStop,
  onOpenEditStop,
  onMoveStop,
  onMoveStopToDay,
  onDeleteStop,
  onChangeTravelMode,
  hideExpenseLinks = false,
  readOnly = false,
}) => {
  const {
    expenses,
    openQuickExpense,
    moveItineraryStop,
    moveStopToDay,
    deleteItineraryStop,
    updateStopTravelMode,
    showConfirm,
  } = useApp();

  const sortedStops = [...trip.stops].sort(
    (a, b) => a.dayIndex - b.dayIndex || a.order - b.order
  );

  // Number stops globally so map pin # matches timeline #
  const globalIndexMap = new Map<string, number>();
  sortedStops.forEach((s, idx) => globalIndexMap.set(s.id, idx + 1));

  const visibleDays =
    selectedDayIndex === 'all'
      ? trip.days.map((d, i) => ({ ...d, index: i }))
      : trip.days
          .map((d, i) => ({ ...d, index: i }))
          .filter((d) => d.index === selectedDayIndex);

  return (
    <div className="space-y-4 min-w-0 max-w-full">
      {/* Day Filter Strip */}
      <div className="flex items-center justify-between gap-3 flex-wrap min-w-0">
        <div
          data-testid="day-filter-list"
          className="flex items-center gap-1.5 flex-wrap pb-1 max-w-full min-w-0"
        >
          <button
            type="button"
            onClick={() => onSelectDay('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              selectedDayIndex === 'all'
                ? 'bg-[#0F172A] text-white'
                : 'bg-white border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
            }`}
          >
            All Days ({trip.days.length})
          </button>
          {trip.days.map((d, idx) => {
            const active = selectedDayIndex === idx;
            return (
              <button
                key={d.date}
                type="button"
                onClick={() => onSelectDay(idx)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? 'bg-[#EDF2FF] text-[#3B5BDB] border border-[#C7D2FE]'
                    : 'bg-white border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: DAY_COLORS[idx % DAY_COLORS.length] }}
                />
                {d.label}
              </button>
            );
          })}
        </div>

        {!readOnly && onOpenAddStop && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              onOpenAddStop(selectedDayIndex === 'all' ? 0 : selectedDayIndex)
            }
          >
            <Plus className="h-3.5 w-3.5" />
            Add Stop
          </Button>
        )}
      </div>

      {/* Day Sections */}
      {sortedStops.length === 0 ? (
        <EmptyState
          icon={<MapPin className="h-5 w-5" />}
          title="No itinerary stops yet"
          description={
            readOnly
              ? 'This template has no saved stops yet.'
              : 'Add your first hotel, flight, restaurant, or landmark to build a collaborative route.'
          }
          actionLabel={!readOnly && onOpenAddStop ? 'Add First Stop' : undefined}
          onAction={
            !readOnly && onOpenAddStop ? () => onOpenAddStop(0) : undefined
          }
        />
      ) : (
        <div className="space-y-6">
          {visibleDays.map((day) => {
            const dayStops = sortedStops.filter(
              (s) => s.dayIndex === day.index
            );
            const dayColor = DAY_COLORS[day.index % DAY_COLORS.length];

            return (
              <section key={day.date} className="space-y-3">
                <div className="flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-3 w-3 rounded-full shrink-0"
                      style={{ backgroundColor: dayColor }}
                    />
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[#0F172A] truncate">
                        {day.label}
                        {!readOnly && (
                          <>
                            {' '}
                            ·{' '}
                            <span className="font-medium text-[#64748B]">
                              {day.date}
                            </span>
                          </>
                        )}
                      </h3>
                      <p className="text-xs text-[#64748B] truncate">
                        {day.summary}
                      </p>
                    </div>
                  </div>
                  {!readOnly && onOpenAddStop && (
                    <button
                      type="button"
                      onClick={() => onOpenAddStop(day.index)}
                      className="text-xs font-semibold text-[#3B5BDB] hover:underline shrink-0 cursor-pointer"
                    >
                      + Stop
                    </button>
                  )}
                </div>

                {dayStops.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-4 py-5 text-center text-xs text-[#64748B]">
                    {readOnly || !onOpenAddStop ? (
                      'Free day — no stops planned'
                    ) : (
                      <>
                        Free day —{' '}
                        <button
                          type="button"
                          onClick={() => onOpenAddStop(day.index)}
                          className="text-[#3B5BDB] font-semibold hover:underline cursor-pointer"
                        >
                          add a stop
                        </button>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {dayStops.map((stop, idx) => (
                      <StopCard
                        key={stop.id}
                        stop={stop}
                        globalNum={globalIndexMap.get(stop.id) ?? idx + 1}
                        dayColor={dayColor}
                        isActive={activeStopId === stop.id}
                        isFirst={idx === 0}
                        isLast={idx === dayStops.length - 1}
                        linkedExpenses={expenses.filter(
                          (e) => e.linkedStopId === stop.id
                        )}
                        tripCurrency={trip.baseCurrency}
                        onSelect={() => onSelectStop(stop.id)}
                        onMoveUp={() =>
                          onMoveStop
                            ? onMoveStop(stop.id, 'up')
                            : moveItineraryStop(trip.id, stop.id, 'up')
                        }
                        onMoveDown={() =>
                          onMoveStop
                            ? onMoveStop(stop.id, 'down')
                            : moveItineraryStop(trip.id, stop.id, 'down')
                        }
                        onEdit={() => onOpenEditStop?.(stop)}
                        tripDays={trip.days}
                        hideExpenseLinks={hideExpenseLinks}
                        readOnly={readOnly}
                        onMoveToDay={(targetDay) =>
                          onMoveStopToDay
                            ? onMoveStopToDay(stop.id, targetDay)
                            : moveStopToDay(trip.id, stop.id, targetDay)
                        }
                        onDelete={() =>
                          onDeleteStop
                            ? onDeleteStop(stop)
                            : showConfirm({
                                title: 'Remove itinerary stop?',
                                description: `Remove "${stop.title}" from ${day.label}? Linked expenses will remain in your ledger.`,
                                confirmLabel: 'Remove Stop',
                                variant: 'danger',
                                onConfirm: () =>
                                  deleteItineraryStop(trip.id, stop.id),
                              })
                        }
                        onLogExpense={() =>
                          openQuickExpense({ tripId: trip.id, stopId: stop.id })
                        }
                        onChangeMode={(mode) =>
                          onChangeTravelMode
                            ? onChangeTravelMode(stop.id, mode)
                            : updateStopTravelMode(trip.id, stop.id, mode)
                        }
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface StopCardProps {
  stop: ItineraryStop;
  globalNum: number;
  dayColor: string;
  isActive: boolean;
  isFirst: boolean;
  isLast: boolean;
  linkedExpenses: Expense[];
  tripCurrency: Trip['baseCurrency'];
  tripDays: Trip['days'];
  onSelect: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onEdit: () => void;
  onMoveToDay: (targetDayIndex: number) => void;
  onDelete: () => void;
  onLogExpense: () => void;
  onChangeMode: (mode: TravelMode) => void;
  hideExpenseLinks?: boolean;
  readOnly?: boolean;
}

const StopCard: React.FC<StopCardProps> = ({
  stop,
  globalNum,
  dayColor,
  isActive,
  isFirst,
  isLast,
  linkedExpenses,
  tripCurrency,
  tripDays,
  onSelect,
  onMoveUp,
  onMoveDown,
  onEdit,
  onMoveToDay,
  onDelete,
  onLogExpense,
  onChangeMode,
  hideExpenseLinks = false,
  readOnly = false,
}) => {
  const cat = CATEGORY_META[stop.category];
  const CatIcon = cat.icon;
  const linkedTotal = calculateStopExpensesTotal(
    linkedExpenses,
    stop.id,
    tripCurrency
  );

  return (
    <div>
      <div
        onClick={onSelect}
        className={`group rounded-xl border bg-white p-3.5 transition-all cursor-pointer ${
          isActive
            ? 'border-[#3B5BDB] ring-2 ring-[#EDF2FF] shadow-sm'
            : 'border-[#E2E8F0] hover:border-[#CBD5E1]'
        }`}
      >
        <div className="flex items-start gap-3">
          <span
            className="h-6 w-6 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5"
            style={{ backgroundColor: dayColor }}
          >
            {globalNum}
          </span>

          <div className="flex-1 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-semibold text-[#0F172A] break-words">
                    {stop.title}
                  </h4>
                  <Badge variant={cat.badge}>
                    <CatIcon className="h-3 w-3" />
                    {cat.label}
                  </Badge>
                  {!hasValidCoordinates(stop) && (
                    <Badge variant="amber">Unpinned</Badge>
                  )}
                </div>
                <p className="text-xs text-[#64748B] mt-0.5 break-words sm:truncate">
                  {stop.address}
                </p>
              </div>

              {/* Stop Controls */}
              {!readOnly && (
              <div
                className="flex items-center gap-0.5 flex-wrap shrink-0 transition-opacity"
                onClick={(e) => e.stopPropagation()}
              >
                {tripDays.length > 1 && (
                  <select
                    aria-label={`Move ${stop.title} to day`}
                    value={stop.dayIndex}
                    onChange={(e) => onMoveToDay(Number(e.target.value))}
                    className="h-6 text-[11px] bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-1 text-[#475569] mr-0.5 cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#3B5BDB]"
                  >
                    {tripDays.map((d, idx) => (
                      <option key={d.date} value={idx}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={onEdit}
                  aria-label={`Edit ${stop.title}`}
                  className="p-1 rounded-md text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={isFirst}
                  onClick={onMoveUp}
                  aria-label="Move stop up"
                  className="p-1 rounded-md text-[#64748B] hover:bg-[#F1F5F9] disabled:opacity-30 cursor-pointer"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={isLast}
                  onClick={onMoveDown}
                  aria-label="Move stop down"
                  className="p-1 rounded-md text-[#64748B] hover:bg-[#F1F5F9] disabled:opacity-30 cursor-pointer"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  aria-label={`Delete ${stop.title}`}
                  className="p-1 rounded-md text-[#64748B] hover:text-[#E11D48] hover:bg-[#FFF1F2] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              )}
            </div>

            {/* Timing & Confirmation */}
            <div className="flex items-center gap-3 flex-wrap mt-2 text-xs text-[#475569]">
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Clock className="h-3 w-3 text-[#94A3B8]" />
                {stop.arrivalTime} – {stop.departureTime}
              </span>
              {!readOnly && stop.confirmationCode && (
                <span className="font-mono text-[11px] bg-[#F1F5F9] text-[#334155] px-1.5 py-0.5 rounded">
                  Ref: {stop.confirmationCode}
                </span>
              )}
              {!readOnly && !hideExpenseLinks && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onLogExpense();
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3B5BDB] hover:underline cursor-pointer"
                >
                  <Receipt className="h-3 w-3" />
                  {linkedTotal > 0
                    ? `${formatCurrency(linkedTotal, tripCurrency)} logged`
                    : 'Log expense'}
                </button>
              )}
            </div>

            {stop.notes && (
              <p className="text-xs text-[#64748B] mt-2 bg-[#F8FAFC] rounded-lg px-2.5 py-1.5 border border-[#F1F5F9]">
                {stop.notes}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Travel Mode Connector to next stop */}
      {stop.transitToNext && (
        <div
          className="ml-6 pl-4 border-l-2 border-dashed border-[#CBD5E1] py-2 flex items-center justify-between gap-2 flex-wrap"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
            {(() => {
              const found =
                TRAVEL_MODES.find((m) => m.id === stop.transitToNext?.mode) ??
                TRAVEL_MODES[0];
              const Icon = found.icon;
              return (
                <>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#334155] bg-white border border-[#E2E8F0] rounded-full px-2 py-0.5">
                    <Icon className="h-3 w-3 text-[#3B5BDB]" />
                    {found.label}
                  </span>
                  <span className="tabular-nums">
                    {stop.transitToNext.durationLabel} ·{' '}
                    {stop.transitToNext.distanceLabel}
                    {stop.transitToNext.isEstimate
                      ? ' (est.)'
                      : stop.transitToNext.source === 'osrm'
                      ? ' (OSRM)'
                      : ''}
                  </span>
                  {stop.transitToNext.notes && (
                    <span className="hidden sm:inline text-[#94A3B8]">
                      · {stop.transitToNext.notes}
                    </span>
                  )}
                </>
              );
            })()}
          </div>

          {!readOnly && (
            <select
              aria-label="Travel mode to next stop"
              value={stop.transitToNext.mode}
              onChange={(e) => onChangeMode(e.target.value as TravelMode)}
              className="text-[11px] bg-white border border-[#E2E8F0] rounded-md px-1.5 py-0.5 text-[#475569] cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#3B5BDB]"
            >
              {TRAVEL_MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
    </div>
  );
};
