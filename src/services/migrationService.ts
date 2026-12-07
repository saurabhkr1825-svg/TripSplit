import { INITIAL_TRIPS } from '../data/mockData';
import { Expense, Trip } from '../types';
import { createExpenseInDb } from './expenseRepository';
import {
  createTripInDb,
  insertChecklistInDb,
  insertLogisticsInDb,
  insertStopInDb,
} from './tripRepository';

const LEGACY_STORAGE_KEY = 'tripsplit_state_v1';
const SEED_TRIP_IDS = new Set(INITIAL_TRIPS.map((t) => t.id));
const SEED_TRIP_TITLES = new Set(
  INITIAL_TRIPS.map((t) => t.title.trim().toLowerCase())
);

export interface LocalBackupPayload {
  trips: Trip[];
  expenses: Expense[];
}

export function readLocalTripsForMigration(): LocalBackupPayload | null {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalBackupPayload>;
    const customTrips = (parsed.trips ?? []).filter(
      (t) =>
        !SEED_TRIP_IDS.has(t.id) &&
        !SEED_TRIP_TITLES.has((t.title ?? '').trim().toLowerCase())
    );
    if (customTrips.length === 0) return null;
    return {
      trips: customTrips,
      expenses: parsed.expenses ?? [],
    };
  } catch {
    return null;
  }
}

export interface MigrationSummary {
  importedTrips: number;
  importedStops: number;
  importedExpenses: number;
  errors: string[];
}

/**
 * Safely imports user-created localStorage trips (along with stops, logistics, checklist,
 * and self-paid expenses) into Supabase without silently discarding localStorage data.
 */
export async function importLocalTripsToSupabase(
  userId: string,
  existingCloudTitles: string[]
): Promise<MigrationSummary> {
  const local = readLocalTripsForMigration();
  if (!local) {
    return {
      importedTrips: 0,
      importedStops: 0,
      importedExpenses: 0,
      errors: [],
    };
  }

  const existingSet = new Set(
    existingCloudTitles.map((t) => t.trim().toLowerCase())
  );
  const summary: MigrationSummary = {
    importedTrips: 0,
    importedStops: 0,
    importedExpenses: 0,
    errors: [],
  };

  for (const trip of local.trips) {
    if (existingSet.has(trip.title.trim().toLowerCase())) {
      continue;
    }

    try {
      const newTripId = await createTripInDb({
        ...trip,
        memberIds: [userId],
      });
      summary.importedTrips += 1;

      const stopIdMap = new Map<string, string>();
      for (const stop of trip.stops) {
        const createdStop = await insertStopInDb(newTripId, {
          dayIndex: stop.dayIndex,
          order: stop.order,
          title: stop.title,
          category: stop.category,
          address: stop.address,
          arrivalTime: stop.arrivalTime,
          departureTime: stop.departureTime,
          notes: stop.notes,
          confirmationCode: stop.confirmationCode,
          lat: stop.lat,
          lng: stop.lng,
          transitToNext: stop.transitToNext,
        });
        stopIdMap.set(stop.id, createdStop.id);
        summary.importedStops += 1;
      }

      for (const logItem of trip.logistics) {
        await insertLogisticsInDb(newTripId, {
          type: logItem.type,
          direction: logItem.direction,
          title: logItem.title,
          provider: logItem.provider,
          code: logItem.code,
          confirmationNumber: logItem.confirmationNumber,
          startDateTime: logItem.startDateTime,
          endDateTime: logItem.endDateTime,
          origin: logItem.origin,
          destination: logItem.destination,
          terminalOrPlatform: logItem.terminalOrPlatform,
          status: logItem.status,
        });
      }

      for (const chk of trip.checklist) {
        await insertChecklistInDb(newTripId, {
          label: chk.label,
          assignedTo: userId,
          completed: chk.completed,
          group: chk.group,
        });
      }

      const tripExpenses = local.expenses.filter((e) => e.tripId === trip.id);
      for (const exp of tripExpenses) {
        await createExpenseInDb(
          {
            tripId: newTripId,
            title: exp.title,
            amount: exp.amount,
            currency: exp.currency,
            baseCurrency: exp.baseCurrency ?? trip.baseCurrency,
            exchangeRateToBase: exp.exchangeRateToBase ?? 1,
            amountInBase: exp.amountInBase,
            date: exp.date,
            category: exp.category,
            paidById: userId,
            splitType: 'equal',
            splits: [{ memberId: userId, amount: exp.amount }],
            linkedStopId: exp.linkedStopId
              ? stopIdMap.get(exp.linkedStopId)
              : undefined,
            notes: exp.notes,
          },
          userId
        );
        summary.importedExpenses += 1;
      }
    } catch (err) {
      summary.errors.push(
        err instanceof Error ? err.message : `Failed importing ${trip.title}`
      );
    }
  }

  return summary;
}
