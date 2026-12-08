import React, { useState } from 'react';
import {
  BookOpen,
  Calendar,
  CopyPlus,
  Eye,
  Globe,
  Heart,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatUserFriendlySupabaseError } from '../lib/supabase';
import { CurrencyCode, Trip, TripTemplate } from '../types';
import { convertCurrency, formatCurrency } from '../utils/currency';
import { generateTripDays } from '../utils/dates';
import { SaveTemplateModal } from '../components/trips/SaveTemplateModal';
import { TemplatePreviewModal } from '../components/trips/TemplatePreviewModal';
import { UseTemplateModal } from '../components/trips/UseTemplateModal';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, WorkspaceErrorState } from '../components/ui/EmptyState';
import { TripsPageSkeleton } from '../components/ui/Skeleton';

interface GuideTemplate {
  id: string;
  title: string;
  region: string;
  category: 'Coastal' | 'City & Rail' | 'Road Trip';
  mapTheme: Trip['mapTheme'];
  daysCount: number;
  stopsCount: number;
  estimatedGroupTotal: number;
  currency: CurrencyCode;
  author: string;
  likes: number;
  summary: string;
  highlights: string[];
  highlightCoords?: { lat: number; lng: number }[];
}

const GUIDE_TEMPLATES: GuideTemplate[] = [
  {
    id: 'g1',
    title: 'Lisbon, Sintra & Porto Rail Loop',
    region: 'Portugal',
    category: 'City & Rail',
    mapTheme: 'coastal',
    daysCount: 5,
    stopsCount: 12,
    estimatedGroupTotal: 2850,
    currency: 'EUR',
    author: 'Elena Vance',
    likes: 418,
    summary:
      'Tram 28 hills, Sintra palaces, high-speed Alfa Pendular rail to Porto, and Douro riverside tastings.',
    highlights: ['Alfama Miradouros', 'Pena Palace', 'Ribeira Wine Cellars'],
    highlightCoords: [
      { lat: 38.7117, lng: -9.1303 },
      { lat: 38.7876, lng: -9.3906 },
      { lat: 41.1406, lng: -8.613 },
    ],
  },
  {
    id: 'g2',
    title: 'Kyoto Temples & Osaka Street Food',
    region: 'Japan',
    category: 'City & Rail',
    mapTheme: 'metro',
    daysCount: 4,
    stopsCount: 10,
    estimatedGroupTotal: 340000,
    currency: 'JPY',
    author: 'Kenji Sato',
    likes: 692,
    summary:
      'Balanced 4-day Kansai itinerary combining sunrise shrine walks with Dotonbori food crawls and shared ryokan budgeting.',
    highlights: ['Fushimi Inari', 'Nishiki Market', 'Dotonbori Canal'],
    highlightCoords: [
      { lat: 34.9671, lng: 135.7727 },
      { lat: 35.005, lng: 135.7649 },
      { lat: 34.6687, lng: 135.5013 },
    ],
  },
  {
    id: 'g3',
    title: 'Mallorca Serra de Tramuntana Drive',
    region: 'Spain',
    category: 'Coastal',
    mapTheme: 'coastal',
    daysCount: 4,
    stopsCount: 9,
    estimatedGroupTotal: 2240,
    currency: 'EUR',
    author: 'Marco Bellini',
    likes: 305,
    summary:
      'Cliffside villages from Valldemossa to Sóller and Formentor lighthouse with shared rental car and villa splits.',
    highlights: ['Deià Cove', 'Port de Sóller', 'Cap de Formentor'],
    highlightCoords: [
      { lat: 39.7595, lng: 2.641 },
      { lat: 39.7945, lng: 2.6946 },
      { lat: 39.9612, lng: 3.2121 },
    ],
  },
  {
    id: 'g4',
    title: 'Vancouver Island & Tofino Surf Route',
    region: 'Canada',
    category: 'Road Trip',
    mapTheme: 'alpine',
    daysCount: 3,
    stopsCount: 8,
    estimatedGroupTotal: 1950,
    currency: 'CAD',
    author: 'Hannah Lin',
    likes: 264,
    summary:
      'BC Ferries crossing, Cathedral Grove old-growth trails, and cedar cabin nights split across 4 friends.',
    highlights: ['Horseshoe Bay Ferry', 'Cathedral Grove', 'Cox Bay'],
    highlightCoords: [
      { lat: 49.3736, lng: -123.2719 },
      { lat: 49.2889, lng: -124.6669 },
      { lat: 49.0977, lng: -125.8819 },
    ],
  },
];

export const GuidesPage: React.FC = () => {
  const {
    addTrip,
    members,
    currentUserId,
    preferredCurrency,
    pushToast,
    customTemplates,
    templatesLoading,
    templatesError,
    refreshCustomTemplates,
    deleteCustomTemplate,
    showConfirm,
    setActiveNav,
  } = useApp();
  const [activeTab, setActiveTab] = useState<'explore' | 'my'>('explore');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [likedIds, setLikedIds] = useState<string[]>([]);
  const [previewTemplate, setPreviewTemplate] = useState<TripTemplate | null>(
    null
  );
  const [editingTemplate, setEditingTemplate] = useState<TripTemplate | null>(
    null
  );
  const [creatingBlankTemplate, setCreatingBlankTemplate] = useState(false);
  const [usingTemplate, setUsingTemplate] = useState<TripTemplate | null>(null);

  const filtered = GUIDE_TEMPLATES.filter((g) => {
    const matchesCat = category === 'All' || g.category === category;
    const q = query.trim().toLowerCase();
    const matchesQ =
      !q ||
      g.title.toLowerCase().includes(q) ||
      g.region.toLowerCase().includes(q) ||
      g.summary.toLowerCase().includes(q);
    return matchesCat && matchesQ;
  });

  const filteredCustom = customTemplates.filter((tpl) => {
    const matchesCat = category === 'All' || tpl.category === category;
    const q = query.trim().toLowerCase();
    const matchesQ =
      !q ||
      tpl.name.toLowerCase().includes(q) ||
      tpl.destination.toLowerCase().includes(q) ||
      tpl.description.toLowerCase().includes(q);
    return matchesCat && matchesQ;
  });

  const handleCloneGuide = (guide: GuideTemplate) => {
    const startDate = '2027-03-10';
    const days = Array.from({ length: guide.daysCount }, (_, i) => ({
      ...generateTripDays(startDate, startDate)[0],
      date: '',
      label: `Day ${i + 1}`,
      summary: guide.highlights[i] ?? 'Explore & shared group meals',
    }));
    const safeDays = generateTripDays(
      startDate,
      new Date(Date.UTC(2027, 2, 10 + guide.daysCount - 1))
        .toISOString()
        .slice(0, 10),
      days
    );

    const newTrip: Trip = {
      id: `trip-guide-${Date.now()}`,
      title: guide.title,
      subtitle: `Created from ${guide.author}'s template`,
      region: guide.region,
      mapTheme: guide.mapTheme,
      startDate: safeDays[0].date,
      endDate: safeDays[safeDays.length - 1].date,
      status: 'planning',
      baseCurrency: preferredCurrency,
      budget: convertCurrency(
        guide.estimatedGroupTotal,
        guide.currency,
        preferredCurrency
      ),
      memberIds: members.map((m) => m.id),
      accentColor: '#3B5BDB',
      days: safeDays,
      stops: guide.highlights.map((hl, idx) => ({
        id: `stop-g-${Date.now()}-${idx}`,
        dayIndex: Math.min(idx, days.length - 1),
        order: 0,
        title: hl,
        category: idx === 0 ? 'transit' : 'sightseeing',
        address: guide.region,
        arrivalTime: '10:00',
        departureTime: '12:30',
        lat: guide.highlightCoords?.[idx]?.lat,
        lng: guide.highlightCoords?.[idx]?.lng,
        transitToNext:
          idx < guide.highlights.length - 1
            ? {
                mode: 'train',
                durationLabel: '~35 min',
                distanceLabel: '~18 km',
                isEstimate: true,
                source: 'straight-line',
              }
            : undefined,
      })),
      logistics: [],
      checklist: [
        {
          id: `chk-g-${Date.now()}`,
          label: 'Confirm group accommodation & split deposit',
          assignedTo: currentUserId,
          completed: false,
          group: 'Bookings',
        },
      ],
    };

    addTrip(newTrip);
  };

  const toggleLike = (id: string) => {
    setLikedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    pushToast({
      type: 'info',
      title: 'Saved to your guide bookmarks',
    });
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F172A] tracking-tight">
            Trip Templates &amp; Starter Itineraries
          </h2>
          <p className="text-sm text-[#64748B] mt-0.5">
            Start a new trip from curated guides or manage your own reusable custom trip templates.
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={() => setCreatingBlankTemplate(true)}
        >
          <Plus className="h-4 w-4" />
          New Custom Template
        </Button>
      </div>

      {/* Primary Section Tabs */}
      <div className="flex items-center gap-2 border-b border-[#E2E8F0] pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('explore')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
            activeTab === 'explore'
              ? 'bg-[#3B5BDB] text-white'
              : 'bg-white border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
          }`}
        >
          Explore Templates ({GUIDE_TEMPLATES.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('my')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
            activeTab === 'my'
              ? 'bg-[#3B5BDB] text-white'
              : 'bg-white border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
          }`}
        >
          My Templates ({customTemplates.length})
        </button>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(activeTab === 'explore'
            ? ['All', 'City & Rail', 'Coastal', 'Road Trip']
            : ['All', 'City & Rail', 'Coastal', 'Road Trip', 'Cultural', 'Adventure', 'Custom']
          ).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                category === cat
                  ? 'bg-[#0F172A] text-white'
                  : 'bg-white border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              activeTab === 'explore'
                ? 'Search destination guides…'
                : 'Search my templates…'
            }
            aria-label="Search travel guides"
            className="w-full h-9 pl-9 pr-3 rounded-xl border border-[#E2E8F0] bg-white text-xs focus:outline-none focus:ring-2 focus:ring-[#3B5BDB]"
          />
        </div>
      </div>

      {activeTab === 'explore' ? (
        filtered.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="h-5 w-5" />}
            title="No guides match your search"
            description="Clear the search filter to browse all curated trip templates."
            actionLabel="Reset Filters"
            onAction={() => {
              setQuery('');
              setCategory('All');
            }}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {filtered.map((guide) => {
              const liked = likedIds.includes(guide.id);
              const perPerson = guide.estimatedGroupTotal / 4;
              return (
                <Card key={guide.id} className="p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge variant="indigo">{guide.category}</Badge>
                          <span className="text-xs font-medium text-[#64748B]">
                            {guide.region}
                          </span>
                        </div>
                        <h3 className="text-lg font-bold text-[#0F172A] mt-1.5">
                          {guide.title}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleLike(guide.id)}
                        aria-label={`Like ${guide.title}`}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-semibold cursor-pointer transition-colors ${
                          liked
                            ? 'bg-[#FFF1F2] border-[#FFE4E6] text-[#E11D48]'
                            : 'bg-white border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A]'
                        }`}
                      >
                        <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} />
                        {guide.likes + (liked ? 1 : 0)}
                      </button>
                    </div>

                    <p className="text-xs text-[#475569] leading-relaxed">
                      {guide.summary}
                    </p>

                    <div className="flex flex-wrap gap-1.5">
                      {guide.highlights.map((h) => (
                        <span
                          key={h}
                          className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#F1F5F9] text-[#334155]"
                        >
                          {h}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#F1F5F9] flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3 text-xs text-[#64748B] tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        {guide.daysCount}d
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {guide.stopsCount} stops
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#0F172A]">
                        <Users className="h-3.5 w-3.5 text-[#3B5BDB]" />
                        ~{formatCurrency(
                          convertCurrency(perPerson, guide.currency, preferredCurrency),
                          preferredCurrency
                        )}
                        /person
                      </span>
                    </div>

                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => handleCloneGuide(guide)}
                    >
                      <CopyPlus className="h-3.5 w-3.5" />
                      Use Template
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : templatesLoading && customTemplates.length === 0 ? (
        <TripsPageSkeleton />
      ) : templatesError && customTemplates.length === 0 ? (
        <WorkspaceErrorState
          title="Unable to load custom templates"
          message={templatesError}
          onRetry={() => void refreshCustomTemplates()}
          retrying={templatesLoading}
        />
      ) : customTemplates.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-5 w-5" />}
          title="No custom templates yet"
          description="Open any trip and click 'Save as Template', or create a reusable template from scratch."
          actionLabel="Browse My Trips"
          onAction={() => setActiveNav('trips')}
        />
      ) : filteredCustom.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-5 w-5" />}
          title="No templates match your filters"
          description="Clear the search filter or category to view your saved custom templates."
          actionLabel="Reset Filters"
          onAction={() => {
            setQuery('');
            setCategory('All');
          }}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredCustom.map((tpl) => {
            const isOwner = !currentUserId || tpl.ownerId === currentUserId;
            return (
              <Card
                key={tpl.id}
                className="p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant="indigo">{tpl.category || 'Custom'}</Badge>
                        <Badge
                          variant={
                            tpl.visibility === 'public' ? 'emerald' : 'neutral'
                          }
                        >
                          {tpl.visibility === 'public' ? (
                            <span className="inline-flex items-center gap-1">
                              <Globe className="h-3 w-3" />
                              Public
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <Lock className="h-3 w-3" />
                              Private
                            </span>
                          )}
                        </Badge>
                        {tpl.destination && (
                          <span className="text-xs font-medium text-[#64748B]">
                            {tpl.destination}
                          </span>
                        )}
                      </div>
                      <h3 className="text-lg font-bold text-[#0F172A] mt-1.5 truncate">
                        {tpl.name}
                      </h3>
                    </div>
                  </div>

                  {tpl.description && (
                    <p className="text-xs text-[#475569] leading-relaxed line-clamp-2">
                      {tpl.description}
                    </p>
                  )}

                  <div className="flex items-center gap-3 flex-wrap text-xs text-[#64748B] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {tpl.durationDays}d
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" />
                      {tpl.stops.length}{' '}
                      {tpl.stops.length === 1 ? 'stop' : 'stops'}
                    </span>
                    {tpl.estimatedBudget !== null &&
                      tpl.estimatedBudget !== undefined && (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#0F172A]">
                          <Wallet className="h-3.5 w-3.5 text-[#3B5BDB]" />
                          Est.{' '}
                          {formatCurrency(
                            tpl.estimatedBudget,
                            tpl.baseCurrency
                          )}
                        </span>
                      )}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#F1F5F9] flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] text-[#64748B]">
                    Updated {new Date(tpl.updatedAt).toLocaleDateString()}
                  </span>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setPreviewTemplate(tpl)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Preview
                    </Button>
                    {isOwner && (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={`Edit ${tpl.name}`}
                          onClick={() => setEditingTemplate(tpl)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={`Delete ${tpl.name}`}
                          onClick={() =>
                            showConfirm({
                              title: 'Delete custom template?',
                              description: `Delete "${tpl.name}"? Trips previously created from this template will not be affected.`,
                              confirmLabel: 'Delete Template',
                              variant: 'danger',
                              onConfirm: () => {
                                void deleteCustomTemplate(tpl.id).catch((err) => {
                                  pushToast({
                                    type: 'error',
                                    title: 'Could not delete template',
                                    description: formatUserFriendlySupabaseError(
                                      err,
                                      'Permission denied.'
                                    ),
                                  });
                                });
                              },
                            })
                          }
                          className="text-[#E11D48] hover:bg-[#FFF1F2] hover:border-[#FECDD3]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setUsingTemplate(tpl)}
                    >
                      <CopyPlus className="h-3.5 w-3.5" />
                      Use Template
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <TemplatePreviewModal
        open={Boolean(previewTemplate)}
        onClose={() => setPreviewTemplate(null)}
        template={previewTemplate}
        isOwner={
          Boolean(previewTemplate) &&
          (!currentUserId || previewTemplate?.ownerId === currentUserId)
        }
        onUseTemplate={(tpl) => setUsingTemplate(tpl)}
        onEditTemplate={(tpl) => setEditingTemplate(tpl)}
      />

      <SaveTemplateModal
        open={creatingBlankTemplate || Boolean(editingTemplate)}
        onClose={() => {
          setCreatingBlankTemplate(false);
          setEditingTemplate(null);
        }}
        editingTemplate={editingTemplate}
      />

      <UseTemplateModal
        open={Boolean(usingTemplate)}
        onClose={() => setUsingTemplate(null)}
        template={usingTemplate}
      />
    </div>
  );
};
