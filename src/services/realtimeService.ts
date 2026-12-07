import { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseClient } from '../lib/supabase';

const REALTIME_TABLES = [
  'trips',
  'trip_members',
  'itinerary_stops',
  'travel_logistics',
  'checklist_items',
  'expenses',
  'expense_splits',
  'settlements',
  'activity_logs',
  'trip_templates',
  'trip_template_stops',
] as const;

export function subscribeToWorkspaceRealtime(
  userId: string,
  onWorkspaceChanged: () => void
): () => void {
  const supabase = getSupabaseClient();
  if (!supabase) return () => {};

  let timer: ReturnType<typeof setTimeout> | null = null;
  const scheduleRefresh = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      onWorkspaceChanged();
    }, 250);
  };

  let channel: RealtimeChannel = supabase.channel(`workspace-${userId}`);
  for (const table of REALTIME_TABLES) {
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table },
      () => scheduleRefresh()
    );
  }

  channel.subscribe();

  return () => {
    if (timer) clearTimeout(timer);
    void supabase.removeChannel(channel);
  };
}
