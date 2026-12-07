import React, { useState } from 'react';
import {
  BedDouble,
  BellRing,
  Check,
  MapPin,
  Plus,
  Search,
  Star,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { CurrencyCode } from '../types';
import { convertCurrency, formatCurrency, getCurrencyDecimals } from '../utils/currency';
import { computeSplits } from '../utils/settlements';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

interface StayListing {
  id: string;
  name: string;
  location: string;
  type: 'Boutique Hotel' | 'Coastal Villa' | 'Design Loft';
  rating: number;
  reviews: number;
  nights: number;
  totalPrice: number; // taxes & fees included
  currency: CurrencyCode;
  highlights: string[];
  distanceLabel: string;
  lat: number;
  lng: number;
}

const STAY_LISTINGS: StayListing[] = [
  {
    id: 'stay-1',
    name: 'Palazzo Mariale Cliffside Suites',
    location: 'Positano, Amalfi Coast',
    type: 'Coastal Villa',
    rating: 4.9,
    reviews: 214,
    nights: 3,
    totalPrice: 1180,
    currency: 'EUR',
    highlights: ['All taxes included', '4 guests · 2 bedrooms', 'Sea-view terrace'],
    distanceLabel: '4 min walk to Spiaggia Grande',
    lat: 40.6288,
    lng: 14.4848,
  },
  {
    id: 'stay-2',
    name: 'Hotel Aurelia Trastevere',
    location: 'Rome, Italy',
    type: 'Boutique Hotel',
    rating: 4.8,
    reviews: 342,
    nights: 2,
    totalPrice: 540,
    currency: 'EUR',
    highlights: ['Free cancellation', 'Breakfast included', '2 adjoining rooms'],
    distanceLabel: '6 min walk to Campo de’ Fiori',
    lat: 41.8902,
    lng: 12.4706,
  },
  {
    id: 'stay-3',
    name: 'Kamo River Machiya Residence',
    location: 'Kyoto, Japan',
    type: 'Design Loft',
    rating: 4.9,
    reviews: 189,
    nights: 3,
    totalPrice: 144000,
    currency: 'JPY',
    highlights: ['All fees upfront', 'Sleeps up to 4', 'Private cedar bath'],
    distanceLabel: '5 min walk to Gion-Shijo Station',
    lat: 35.0037,
    lng: 135.7722,
  },
  {
    id: 'stay-4',
    name: 'Bow Valley Timber Lodge',
    location: 'Banff, Canada',
    type: 'Boutique Hotel',
    rating: 4.7,
    reviews: 158,
    nights: 2,
    totalPrice: 860,
    currency: 'CAD',
    highlights: ['Zero hidden resort fees', 'Heated parking included', 'Fireplace'],
    distanceLabel: '8 min drive to Banff Ave',
    lat: 51.1784,
    lng: -115.5708,
  },
];

export const HotelsPage: React.FC = () => {
  const {
    trips,
    currentUserId,
    preferredCurrency,
    addItineraryStop,
    addLogisticsItem,
    addOrUpdateExpense,
    openTripWorkspace,
    pushToast,
  } = useApp();

  const [query, setQuery] = useState('');
  const [groupSize, setGroupSize] = useState(4);
  const [targetTripId, setTargetTripId] = useState(trips[0]?.id ?? '');
  const [watchedIds, setWatchedIds] = useState<string[]>(['stay-1']);

  const selectedTrip =
    trips.find((t) => t.id === targetTripId) ?? trips[0];
  const displayCurrency = selectedTrip?.baseCurrency ?? preferredCurrency;

  const filtered = STAY_LISTINGS.filter((s) => {
    const q = query.trim().toLowerCase();
    return (
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.location.toLowerCase().includes(q) ||
      s.type.toLowerCase().includes(q)
    );
  });

  const toggleAlert = (stay: StayListing) => {
    const exists = watchedIds.includes(stay.id);
    setWatchedIds((prev) =>
      exists ? prev.filter((x) => x !== stay.id) : [...prev, stay.id]
    );
    pushToast({
      type: 'info',
      title: exists ? 'Price drop alert paused' : 'Price drop alert active',
      description: `${stay.name} — we'll notify the group if rates dip.`,
    });
  };

  const handleAddStayToTrip = (stay: StayListing) => {
    if (!selectedTrip) return;
    addItineraryStop(selectedTrip.id, {
      dayIndex: 0,
      title: stay.name,
      category: 'stay',
      address: stay.location,
      arrivalTime: '15:00',
      departureTime: '11:00',
      notes: `${stay.nights} nights · ${stay.highlights.join(' · ')}`,
      lat: stay.lat,
      lng: stay.lng,
    });

    addLogisticsItem(selectedTrip.id, {
      type: 'hotel',
      direction: 'stay',
      title: `${stay.name} (${stay.nights} nights)`,
      provider: stay.type,
      code: 'Check-in 15:00',
      confirmationNumber: `STAY-${stay.id.toUpperCase()}`,
      startDateTime: `${selectedTrip.startDate}, 15:00`,
      endDateTime: `${selectedTrip.endDate}, 11:00`,
      destination: stay.location,
      status: 'Confirmed',
    });

    const amountInBase = convertCurrency(
      stay.totalPrice,
      stay.currency,
      selectedTrip.baseCurrency
    );
    const splits = computeSplits(
      stay.totalPrice,
      selectedTrip.memberIds,
      'equal',
      {},
      getCurrencyDecimals(stay.currency)
    );

    addOrUpdateExpense({
      tripId: selectedTrip.id,
      title: `${stay.name} (${stay.nights} nights)`,
      amount: stay.totalPrice,
      currency: stay.currency,
      baseCurrency: selectedTrip.baseCurrency,
      amountInBase,
      date: selectedTrip.startDate,
      category: 'Accommodation',
      paidById: selectedTrip.memberIds.includes(currentUserId)
        ? currentUserId
        : selectedTrip.memberIds[0],
      splitType: 'equal',
      splits,
      notes: 'Added from Stays & Bookings with transparent total upfront',
    });
    openTripWorkspace(selectedTrip.id, 'expenses');
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F172A] tracking-tight">
            Stays &amp; Bookings
          </h2>
          <p className="text-sm text-[#64748B] mt-0.5">
            Compare hotels and villas with full taxes upfront, attach bookings to your trip logistics, and split costs automatically.
          </p>
        </div>
      </div>

      {/* Search & Group Split Controls */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-5">
            <label
              htmlFor="stay-search"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Destination or Property
            </label>
            <div className="relative">
              <Search className="h-4 w-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="stay-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rome, Positano, Kyoto, Banff…"
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-[#E2E8F0] text-sm focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
              />
            </div>
          </div>

          <div className="sm:col-span-3">
            <label
              htmlFor="stay-guests"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Split Between Travelers
            </label>
            <select
              id="stay-guests"
              value={groupSize}
              onChange={(e) => setGroupSize(Number(e.target.value))}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] bg-white text-sm"
            >
              {[2, 3, 4, 5, 6, 8].map((n) => (
                <option key={n} value={n}>
                  {n} travelers
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-4">
            <label
              htmlFor="stay-target-trip"
              className="block text-xs font-semibold text-[#334155] mb-1.5"
            >
              Target Trip Workspace
            </label>
            <select
              id="stay-target-trip"
              value={targetTripId}
              onChange={(e) => setTargetTripId(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E8F0] bg-white text-sm"
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} ({t.baseCurrency})
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {/* Stay Listings */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {filtered.map((stay) => {
          const perPersonTotal = stay.totalPrice / groupSize;
          const perPersonNight = perPersonTotal / stay.nights;
          const watching = watchedIds.includes(stay.id);

          return (
            <Card key={stay.id} className="p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="indigo">
                        <BedDouble className="h-3 w-3" />
                        {stay.type}
                      </Badge>
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0F172A]">
                        <Star className="h-3.5 w-3.5 text-[#D97706] fill-current" />
                        {stay.rating}
                        <span className="font-normal text-[#64748B]">
                          ({stay.reviews})
                        </span>
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-[#0F172A] mt-1.5">
                      {stay.name}
                    </h3>
                    <p className="text-xs text-[#64748B] flex items-center gap-1 mt-0.5">
                      <MapPin className="h-3 w-3" />
                      {stay.location} · {stay.distanceLabel}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {stay.highlights.map((h) => (
                    <span
                      key={h}
                      className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#F1F5F9] text-[#334155]"
                    >
                      <Check className="h-3 w-3 text-[#059669]" />
                      {h}
                    </span>
                  ))}
                </div>
              </div>

              {/* Transparent Upfront Price + Per-Person Split */}
              <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <span className="text-[11px] text-[#64748B] block">
                    Total upfront ({stay.nights} nights, taxes incl.)
                  </span>
                  <span className="text-lg font-extrabold text-[#0F172A] tabular-nums">
                    {formatCurrency(
                      convertCurrency(stay.totalPrice, stay.currency, displayCurrency),
                      displayCurrency
                    )}
                  </span>
                  {stay.currency !== displayCurrency && (
                    <span className="text-[11px] text-[#64748B] block tabular-nums">
                      Listed at {formatCurrency(stay.totalPrice, stay.currency)}
                    </span>
                  )}
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-[#64748B] flex items-center justify-end gap-1">
                    <Users className="h-3 w-3 text-[#3B5BDB]" />
                    Split {groupSize} ways
                  </span>
                  <span className="text-sm font-bold text-[#059669] tabular-nums">
                    {formatCurrency(
                      convertCurrency(perPersonNight, stay.currency, displayCurrency),
                      displayCurrency
                    )}{' '}
                    / night each
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <Button
                  size="sm"
                  variant={watching ? 'secondary' : 'ghost'}
                  onClick={() => toggleAlert(stay)}
                >
                  <BellRing
                    className={`h-3.5 w-3.5 ${
                      watching ? 'text-[#3B5BDB]' : 'text-[#64748B]'
                    }`}
                  />
                  {watching ? 'Price Alert Active' : 'Watch Price'}
                </Button>

                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => handleAddStayToTrip(stay)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add to Trip &amp; Split
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
