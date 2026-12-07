import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CopyPlus,
  Globe,
  Lock,
  MapPin,
  Pencil,
  Route,
  Wallet,
} from 'lucide-react';
import { TripTemplate } from '../../types';
import { formatCurrency } from '../../utils/currency';
import { templateToPreviewTrip } from '../../utils/templates';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { InteractiveRouteMap } from './InteractiveRouteMap';
import { ItineraryTimeline } from './ItineraryTimeline';

interface TemplatePreviewModalProps {
  open: boolean;
  onClose: () => void;
  template: TripTemplate | null;
  isOwner?: boolean;
  onUseTemplate?: (template: TripTemplate) => void;
  onEditTemplate?: (template: TripTemplate) => void;
}

export const TemplatePreviewModal: React.FC<TemplatePreviewModalProps> = ({
  open,
  onClose,
  template,
  isOwner = false,
  onUseTemplate,
  onEditTemplate,
}) => {
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | 'all'>('all');
  const [activeStopId, setActiveStopId] = useState<string | null>(null);

  const previewTrip = useMemo(
    () => (template ? templateToPreviewTrip(template) : null),
    [template]
  );

  useEffect(() => {
    setSelectedDayIndex('all');
    setActiveStopId(previewTrip?.stops[0]?.id ?? null);
  }, [template?.id]);

  if (!template || !previewTrip) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={template.name}
      subtitle={`${template.destination || 'Flexible Destination'} · Read-only template preview`}
      maxWidth="xl"
    >
      <div className="space-y-5">
        {/* Metadata Strip */}
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="indigo">{template.category || 'Custom'}</Badge>
          <Badge variant={template.visibility === 'public' ? 'emerald' : 'neutral'}>
            {template.visibility === 'public' ? (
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
          <span className="inline-flex items-center gap-1 text-xs text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 py-1">
            <Calendar className="h-3.5 w-3.5 text-[#3B5BDB]" />
            {template.durationDays}{' '}
            {template.durationDays === 1 ? 'day' : 'days'}
          </span>
          <span className="inline-flex items-center gap-1 text-xs text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 py-1">
            <MapPin className="h-3.5 w-3.5 text-[#0D9488]" />
            {template.stops.length}{' '}
            {template.stops.length === 1 ? 'stop' : 'stops'}
          </span>
          {template.estimatedBudget !== null &&
            template.estimatedBudget !== undefined && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F172A] bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 py-1 tabular-nums">
                <Wallet className="h-3.5 w-3.5 text-[#3B5BDB]" />
                Est. budget:{' '}
                {formatCurrency(template.estimatedBudget, template.baseCurrency)}
              </span>
            )}
        </div>

        {template.description && (
          <p className="text-xs sm:text-sm text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3 leading-relaxed">
            {template.description}
          </p>
        )}

        {template.reusableLogistics.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#334155] flex items-center gap-1.5">
              <Route className="h-3.5 w-3.5 text-[#3B5BDB]" />
              Reusable Travel &amp; Stay Outline ({template.reusableLogistics.length})
            </p>
            <div className="flex flex-wrap gap-1.5">
              {template.reusableLogistics.map((item, idx) => (
                <span
                  key={`${item.title}-${idx}`}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-[#F1F5F9] text-[#334155] border border-[#E2E8F0]"
                >
                  <strong className="capitalize">{item.type}:</strong> {item.title}
                  {item.provider ? ` · ${item.provider}` : ''}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Day-by-Day Itinerary + Interactive Map */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-6">
            <ItineraryTimeline
              trip={previewTrip}
              selectedDayIndex={selectedDayIndex}
              onSelectDay={setSelectedDayIndex}
              activeStopId={activeStopId}
              onSelectStop={setActiveStopId}
              readOnly
            />
          </div>
          <div className="lg:col-span-6">
            <InteractiveRouteMap
              trip={previewTrip}
              selectedDayIndex={selectedDayIndex}
              activeStopId={activeStopId}
              onSelectStop={setActiveStopId}
            />
          </div>
        </div>

        <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[11px] text-[#64748B]">
            Updated {new Date(template.updatedAt).toLocaleDateString()}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
            {isOwner && onEditTemplate && (
              <Button
                variant="secondary"
                onClick={() => {
                  onClose();
                  onEditTemplate(template);
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit Template
              </Button>
            )}
            {onUseTemplate && (
              <Button
                variant="primary"
                onClick={() => {
                  onClose();
                  onUseTemplate(template);
                }}
              >
                <CopyPlus className="h-3.5 w-3.5" />
                Use Template
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
