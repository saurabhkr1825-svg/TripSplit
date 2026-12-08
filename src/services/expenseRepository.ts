import { getSupabaseClient } from '../lib/supabase';
import { CurrencyCode, Expense, Settlement } from '../types';
import {
  DbExpenseRow,
  DbSettlementRow,
  mapDbExpenseToExpense,
  mapDbSettlementToSettlement,
} from '../types/database';
import { toMinorUnits } from '../utils/currency';

export async function createExpenseInDb(
  payload: Omit<Expense, 'id' | 'createdAt'>,
  createdBy: string
): Promise<Expense> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const baseCurrency = payload.baseCurrency ?? payload.currency;
  const rowPayload: Record<string, unknown> = {
    trip_id: payload.tripId,
    title: payload.title,
    amount_minor: toMinorUnits(payload.amount, payload.currency),
    currency: payload.currency,
    base_currency: baseCurrency,
    exchange_rate_to_base: payload.exchangeRateToBase ?? 1,
    amount_in_base_minor: toMinorUnits(payload.amountInBase, baseCurrency),
    expense_date: payload.date,
    category: payload.category,
    paid_by: payload.paidById,
    split_type: payload.splitType,
    is_fixed_cost: Boolean(payload.isFixedCost),
    linked_stop_id: payload.linkedStopId ?? null,
    notes: payload.notes ?? null,
    created_by: createdBy,
  };

  let { data: expRow, error: expErr } = await supabase
    .from('expenses')
    .insert(rowPayload)
    .select('*')
    .single();

  if (
    expErr &&
    !payload.isFixedCost &&
    expErr.message.toLowerCase().includes('is_fixed_cost')
  ) {
    delete rowPayload.is_fixed_cost;
    ({ data: expRow, error: expErr } = await supabase
      .from('expenses')
      .insert(rowPayload)
      .select('*')
      .single());
  }

  if (expErr || !expRow) {
    throw new Error(expErr?.message ?? 'Failed to save expense');
  }

  const splitRows = payload.splits.map((s) => ({
    expense_id: (expRow as DbExpenseRow).id,
    member_id: s.memberId,
    amount_minor: toMinorUnits(s.amount, payload.currency),
    raw_value: s.rawValue ?? null,
  }));

  if (splitRows.length > 0) {
    const { error: splitsErr } = await supabase
      .from('expense_splits')
      .insert(splitRows);
    if (splitsErr) {
      await supabase
        .from('expenses')
        .delete()
        .eq('id', (expRow as DbExpenseRow).id);
      throw new Error(splitsErr.message);
    }
  }

  return mapDbExpenseToExpense({
    ...(expRow as DbExpenseRow),
    expense_splits: splitRows,
  });
}

export async function updateExpenseInDb(
  expenseId: string,
  payload: Omit<Expense, 'id' | 'createdAt'>
): Promise<Expense> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const baseCurrency = payload.baseCurrency ?? payload.currency;
  const rowPatch: Record<string, unknown> = {
    trip_id: payload.tripId,
    title: payload.title,
    amount_minor: toMinorUnits(payload.amount, payload.currency),
    currency: payload.currency,
    base_currency: baseCurrency,
    exchange_rate_to_base: payload.exchangeRateToBase ?? 1,
    amount_in_base_minor: toMinorUnits(payload.amountInBase, baseCurrency),
    expense_date: payload.date,
    category: payload.category,
    paid_by: payload.paidById,
    split_type: payload.splitType,
    is_fixed_cost: Boolean(payload.isFixedCost),
    linked_stop_id: payload.linkedStopId ?? null,
    notes: payload.notes ?? null,
  };

  let { data: expRow, error: expErr } = await supabase
    .from('expenses')
    .update(rowPatch)
    .eq('id', expenseId)
    .select('*')
    .single();

  if (
    expErr &&
    !payload.isFixedCost &&
    expErr.message.toLowerCase().includes('is_fixed_cost')
  ) {
    delete rowPatch.is_fixed_cost;
    ({ data: expRow, error: expErr } = await supabase
      .from('expenses')
      .update(rowPatch)
      .eq('id', expenseId)
      .select('*')
      .single());
  }

  if (expErr || !expRow) {
    throw new Error(expErr?.message ?? 'Failed to update expense');
  }

  const { error: delErr } = await supabase
    .from('expense_splits')
    .delete()
    .eq('expense_id', expenseId);
  if (delErr) throw new Error(delErr.message);

  const splitRows = payload.splits.map((s) => ({
    expense_id: expenseId,
    member_id: s.memberId,
    amount_minor: toMinorUnits(s.amount, payload.currency),
    raw_value: s.rawValue ?? null,
  }));

  if (splitRows.length > 0) {
    const { error: splitsErr } = await supabase
      .from('expense_splits')
      .insert(splitRows);
    if (splitsErr) throw new Error(splitsErr.message);
  }

  return mapDbExpenseToExpense({
    ...(expRow as DbExpenseRow),
    expense_splits: splitRows,
  });
}

export async function deleteExpenseInDb(expenseId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('expenses')
    .delete()
    .eq('id', expenseId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Expense not found or you do not have permission to delete it.');
  }
}

export async function createSettlementInDb(
  payload: Omit<Settlement, 'id'>,
  createdBy: string
): Promise<Settlement> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const baseCurrency = payload.baseCurrency ?? payload.currency;
  const amountInBase = payload.amountInBase ?? payload.amount;
  const status = payload.status ?? 'confirmed';

  const { data, error } = await supabase
    .from('settlements')
    .insert({
      trip_id: payload.tripId,
      from_member_id: payload.fromMemberId,
      to_member_id: payload.toMemberId,
      amount_minor: toMinorUnits(payload.amount, payload.currency),
      currency: payload.currency,
      base_currency: baseCurrency,
      exchange_rate_to_base: payload.exchangeRateToBase ?? 1,
      amount_in_base_minor: toMinorUnits(amountInBase, baseCurrency),
      method: payload.method,
      settled_date: payload.date,
      status,
      confirmed_at:
        status === 'confirmed'
          ? payload.confirmedAt ?? new Date().toISOString()
          : null,
      confirmed_by:
        status === 'confirmed' ? payload.confirmedById ?? createdBy : null,
      note: payload.note ?? null,
      created_by: createdBy,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to record settlement');
  }
  return mapDbSettlementToSettlement(data as DbSettlementRow);
}

export async function confirmSettlementInDb(
  settlementId: string,
  confirmedBy: string
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('settlements')
    .update({
      status: 'confirmed',
      confirmed_at: new Date().toISOString(),
      confirmed_by: confirmedBy,
    })
    .eq('id', settlementId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error(
      'Settlement not found or only the payment recipient or a trip admin can confirm it.'
    );
  }
}

export async function deleteSettlementInDb(settlementId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('settlements')
    .delete()
    .eq('id', settlementId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Settlement not found or you do not have permission to delete it.');
  }
}

export async function updateExpenseBaseSnapshotInDb(
  expenseId: string,
  snapshot: {
    baseCurrency: CurrencyCode;
    exchangeRateToBase: number;
    amountInBase: number;
  }
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('expenses')
    .update({
      base_currency: snapshot.baseCurrency,
      exchange_rate_to_base: snapshot.exchangeRateToBase,
      amount_in_base_minor: toMinorUnits(
        snapshot.amountInBase,
        snapshot.baseCurrency
      ),
    })
    .eq('id', expenseId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Expense not found or you do not have permission to update it.');
  }
}

export async function updateSettlementBaseSnapshotInDb(
  settlementId: string,
  snapshot: {
    baseCurrency: CurrencyCode;
    exchangeRateToBase: number;
    amountInBase: number;
  }
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase client not configured');

  const { data, error } = await supabase
    .from('settlements')
    .update({
      base_currency: snapshot.baseCurrency,
      exchange_rate_to_base: snapshot.exchangeRateToBase,
      amount_in_base_minor: toMinorUnits(
        snapshot.amountInBase,
        snapshot.baseCurrency
      ),
    })
    .eq('id', settlementId)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('Settlement not found or you do not have permission to update it.');
  }
}
