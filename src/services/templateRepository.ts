import { getSupabaseClient } from '../lib/supabase';
import {
  CurrencyCode,
  Trip,
  TripTemplate,
  TripTemplateDraft,
  TripTemplateStop,
} from '../types';
import {
  DbTripTemplateRow,
  DbTripTemplateStopRow,
  mapDbTemplateStopToStop,
  mapDbTemplateToTemplate,
} from '../types/database';
import { toMinorUnits } from '../utils/currency';
import {
  normalizeTemplateStops,
  validateTemplateDraft,
} from '../utils/templates';

export async function fetchCustomTemplatesFromDb(): Promise<TripTemplate[]> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data: templateRows, error: tplErr } = await supabase
    .from('trip_templates')
    .select('*')
    .order('updated_at', { ascending: false });

  if (tplErr) {
    throw new Error(tplErr.message);
  }

  const typedTemplates = (templateRows ?? []) as DbTripTemplateRow[];
  if (typedTemplates.length === 0) return [];

  const templateIds = typedTemplates.map((t) => t.id);
  const { data: stopRows, error: stopsErr } = await supabase
    .from('trip_template_stops')
    .select('*')
    .in('template_id', templateIds)
    .order('day_number', { ascending: true })
    .order('sort_order', { ascending: true });

  if (stopsErr) {
    throw new Error(stopsErr.message);
  }

  const stopsByTemplate = new Map<string, TripTemplateStop[]>();
  for (const row of (stopRows ?? []) as DbTripTemplateStopRow[]) {
    const list = stopsByTemplate.get(row.template_id) ?? [];
    list.push(mapDbTemplateStopToStop(row));
    stopsByTemplate.set(row.template_id, list);
  }

  return typedTemplates.map((row) =>
    mapDbTemplateToTemplate(row, stopsByTemplate.get(row.id) ?? [])
  );
}

function buildStopInsertRows(
  templateId: string,
  draft: TripTemplateDraft
): Array<Record<string, unknown>> {
  const normalizedStops = normalizeTemplateStops(draft.stops, draft.durationDays);
  return normalizedStops.map((stop) => ({
    template_id: templateId,
    name: stop.name,
    address: stop.address ?? '',
    latitude: stop.lat ?? null,
    longitude: stop.lng ?? null,
    day_number: stop.dayNumber,
    sort_order: stop.order,
    arrival_time: stop.arrivalTime || '10:00',
    departure_time: stop.departureTime || '12:00',
    stay_duration: stop.stayDuration ?? '',
    notes: stop.notes ?? null,
    category: stop.category,
    transit_to_next: stop.transitToNext ?? null,
  }));
}

export async function createCustomTemplateInDb(
  ownerId: string,
  draft: TripTemplateDraft
): Promise<TripTemplate> {
  const validationError = validateTemplateDraft(draft);
  if (validationError) {
    throw new Error(validationError);
  }

  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const estimatedBudgetMinor =
    draft.estimatedBudget !== null &&
    draft.estimatedBudget !== undefined &&
    Number.isFinite(draft.estimatedBudget)
      ? toMinorUnits(draft.estimatedBudget, draft.baseCurrency)
      : null;

  const { data: createdRow, error: createErr } = await supabase
    .from('trip_templates')
    .insert({
      owner_id: ownerId,
      source_trip_id: draft.sourceTripId ?? null,
      name: draft.name.trim(),
      description: draft.description.trim(),
      destination: draft.destination.trim(),
      category: draft.category.trim() || 'Custom',
      map_theme: draft.mapTheme,
      base_currency: draft.baseCurrency,
      estimated_budget_minor: estimatedBudgetMinor,
      duration_days: draft.durationDays,
      visibility: draft.visibility,
      days_meta: draft.daysMeta,
      reusable_logistics: draft.reusableLogistics,
    })
    .select('*')
    .single();

  if (createErr || !createdRow) {
    throw new Error(createErr?.message ?? 'Failed to save custom template.');
  }

  const templateRow = createdRow as DbTripTemplateRow;
  const stopPayload = buildStopInsertRows(templateRow.id, draft);
  let savedStops: TripTemplateStop[] = [];

  if (stopPayload.length > 0) {
    const { data: insertedStops, error: stopsErr } = await supabase
      .from('trip_template_stops')
      .insert(stopPayload)
      .select('*');

    if (stopsErr) {
      // Compensating cleanup so partial templates without stops are never left behind
      await supabase.from('trip_templates').delete().eq('id', templateRow.id);
      throw new Error(stopsErr.message);
    }

    savedStops = ((insertedStops ?? []) as DbTripTemplateStopRow[]).map(
      mapDbTemplateStopToStop
    );
  }

  return mapDbTemplateToTemplate(templateRow, savedStops);
}

export async function updateCustomTemplateInDb(
  templateId: string,
  draft: TripTemplateDraft
): Promise<TripTemplate> {
  const validationError = validateTemplateDraft(draft);
  if (validationError) {
    throw new Error(validationError);
  }

  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data: existingStopsData } = await supabase
    .from('trip_template_stops')
    .select('*')
    .eq('template_id', templateId);
  const previousStops = (existingStopsData ?? []) as DbTripTemplateStopRow[];

  const estimatedBudgetMinor =
    draft.estimatedBudget !== null &&
    draft.estimatedBudget !== undefined &&
    Number.isFinite(draft.estimatedBudget)
      ? toMinorUnits(draft.estimatedBudget, draft.baseCurrency)
      : null;

  const { data: updatedRow, error: updateErr } = await supabase
    .from('trip_templates')
    .update({
      name: draft.name.trim(),
      description: draft.description.trim(),
      destination: draft.destination.trim(),
      category: draft.category.trim() || 'Custom',
      map_theme: draft.mapTheme,
      base_currency: draft.baseCurrency,
      estimated_budget_minor: estimatedBudgetMinor,
      duration_days: draft.durationDays,
      visibility: draft.visibility,
      days_meta: draft.daysMeta,
      reusable_logistics: draft.reusableLogistics,
    })
    .eq('id', templateId)
    .select('*')
    .maybeSingle();

  if (updateErr || !updatedRow) {
    throw new Error(
      updateErr?.message ?? 'Template not found or you do not have permission to edit it.'
    );
  }

  const { error: deleteStopsErr } = await supabase
    .from('trip_template_stops')
    .delete()
    .eq('template_id', templateId);

  if (deleteStopsErr) {
    throw new Error(deleteStopsErr.message);
  }

  const nextStopRows = buildStopInsertRows(templateId, draft);
  let savedStops: TripTemplateStop[] = [];

  if (nextStopRows.length > 0) {
    const { data: insertedStops, error: insertStopsErr } = await supabase
      .from('trip_template_stops')
      .insert(nextStopRows)
      .select('*');

    if (insertStopsErr) {
      if (previousStops.length > 0) {
        await supabase.from('trip_template_stops').insert(
          previousStops.map((s) => ({
            template_id: templateId,
            name: s.name,
            address: s.address,
            latitude: s.latitude,
            longitude: s.longitude,
            day_number: s.day_number,
            sort_order: s.sort_order,
            arrival_time: s.arrival_time,
            departure_time: s.departure_time,
            stay_duration: s.stay_duration,
            notes: s.notes,
            category: s.category,
            transit_to_next: s.transit_to_next,
          }))
        );
      }
      throw new Error(insertStopsErr.message);
    }

    savedStops = ((insertedStops ?? []) as DbTripTemplateStopRow[]).map(
      mapDbTemplateStopToStop
    );
  }

  return mapDbTemplateToTemplate(updatedRow as DbTripTemplateRow, savedStops);
}

export async function deleteCustomTemplateInDb(
  templateId: string
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('trip_templates')
    .delete()
    .eq('id', templateId)
    .select('id');

  if (error) {
    throw new Error(error.message);
  }
  if (!data || data.length === 0) {
    throw new Error('Template not found or you do not have permission to delete it.');
  }
}

export interface CreateTripFromTemplateRpcParams {
  templateId: string;
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  baseCurrency: CurrencyCode;
  budget?: number | null;
  mapTheme?: Trip['mapTheme'];
}

export async function createTripFromTemplateInDb(
  params: CreateTripFromTemplateRpcParams
): Promise<string> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const budgetMinor =
    params.budget !== null &&
    params.budget !== undefined &&
    Number.isFinite(params.budget)
      ? toMinorUnits(params.budget, params.baseCurrency)
      : null;

  const { data, error } = await supabase.rpc('create_trip_from_template', {
    p_template_id: params.templateId,
    p_title: params.title.trim(),
    p_region: params.destination.trim(),
    p_start_date: params.startDate,
    p_end_date: params.endDate,
    p_base_currency: params.baseCurrency,
    p_budget_minor: budgetMinor,
    p_map_theme: params.mapTheme ?? null,
  });

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to create trip from template.');
  }

  return String(data);
}
