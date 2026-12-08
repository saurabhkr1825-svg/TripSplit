import {
  CurrencyCode,
  Expense,
  Member,
  Settlement,
  SplitType,
  Trip,
  TripMember,
} from '../types';
import {
  fromMinorUnits,
  getCurrencyDecimals,
  getExpenseAmountInCurrency,
  getSettlementAmountInCurrency,
  toMinorUnits,
} from './currency';

export interface MemberBalanceSummary {
  memberId: string;
  paid: number;
  consumed: number;
  settlementsPaid: number;
  settlementsReceived: number;
  /** Positive means the member is owed money; negative means they owe money */
  netBalance: number;
}

export interface SuggestedTransfer {
  fromMemberId: string;
  toMemberId: string;
  amount: number;
}

/**
 * Distributes `totalMinor` integer units proportionally across `weights`
 * using the Largest Remainder (Hamilton) method so that the sum of allocated
 * integer units strictly equals `totalMinor` whenever `sum(weights) > 0`.
 */
export function allocateMinorUnits(totalMinor: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  if (!Number.isFinite(totalMinor) || totalMinor <= 0) return weights.map(() => 0);

  const sanitized = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const totalWeight = sanitized.reduce((acc, w) => acc + w, 0);
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) return weights.map(() => 0);

  const quotas = sanitized.map((w) => (totalMinor * w) / totalWeight);
  const floors = quotas.map((q) => Math.floor(q + 1e-12));
  let remainder = totalMinor - floors.reduce((acc, f) => acc + f, 0);

  if (remainder > 0) {
    const order = quotas
      .map((q, idx) => ({ idx, frac: q - floors[idx] }))
      .sort((a, b) => {
        const diff = b.frac - a.frac;
        if (Math.abs(diff) > 1e-12) return diff;
        return a.idx - b.idx;
      });

    for (let k = 0; k < remainder; k++) {
      floors[order[k % order.length].idx] += 1;
    }
  } else if (remainder < 0) {
    // Safety guard against floating-point overshoot on exact multiples
    const order = quotas
      .map((q, idx) => ({ idx, frac: q - floors[idx] }))
      .sort((a, b) => a.frac - b.frac || a.idx - b.idx);
    let idx = 0;
    while (remainder < 0 && idx < order.length) {
      const target = order[idx].idx;
      if (floors[target] > 0) {
        floors[target] -= 1;
        remainder += 1;
      } else {
        idx += 1;
      }
    }
  }

  return floors;
}

/**
 * Converts an expense's splits into integer minor units of `targetCurrency`
 * while guaranteeing `sum(splitMinors) === paidMinor` (zero-sum conservation).
 */
export function allocateExpenseSplitsInCurrency(
  exp: Expense,
  targetCurrency: CurrencyCode
): { paidMinor: number; splitMinors: { memberId: string; minor: number }[] } {
  const paidTarget = getExpenseAmountInCurrency(exp, targetCurrency);
  const paidMinor = toMinorUnits(paidTarget, targetCurrency);

  if (exp.splits.length === 0) {
    return { paidMinor, splitMinors: [] };
  }

  const weights = exp.splits.map((s) =>
    Math.max(0, toMinorUnits(s.amount, exp.currency))
  );
  const weightSum = weights.reduce((acc, w) => acc + w, 0);

  if (weightSum <= 0) {
    return {
      paidMinor,
      splitMinors: exp.splits.map((s) => ({ memberId: s.memberId, minor: 0 })),
    };
  }

  const allocated = allocateMinorUnits(paidMinor, weights);
  return {
    paidMinor,
    splitMinors: exp.splits.map((s, idx) => ({
      memberId: s.memberId,
      minor: allocated[idx],
    })),
  };
}

/**
 * Computes each member's Paid, Consumed, and Net Balance in `targetCurrency`
 * using integer minor units throughout. Pending settlements are excluded until confirmed.
 */
export function calculateMemberBalances(
  memberIds: string[],
  expenses: Expense[],
  settlements: Settlement[],
  targetCurrency: CurrencyCode
): MemberBalanceSummary[] {
  const map = new Map<
    string,
    {
      memberId: string;
      paidMinor: number;
      consumedMinor: number;
      settlementsPaidMinor: number;
      settlementsReceivedMinor: number;
    }
  >();

  for (const id of memberIds) {
    map.set(id, {
      memberId: id,
      paidMinor: 0,
      consumedMinor: 0,
      settlementsPaidMinor: 0,
      settlementsReceivedMinor: 0,
    });
  }

  for (const exp of expenses) {
    const { paidMinor, splitMinors } = allocateExpenseSplitsInCurrency(
      exp,
      targetCurrency
    );
    const payerEntry = map.get(exp.paidById);
    if (payerEntry) {
      payerEntry.paidMinor += paidMinor;
    }

    for (const split of splitMinors) {
      const entry = map.get(split.memberId);
      if (entry) {
        entry.consumedMinor += split.minor;
      }
    }
  }

  for (const st of settlements) {
    if (st.status === 'pending') continue;
    const valTarget = getSettlementAmountInCurrency(st, targetCurrency);
    const valMinor = toMinorUnits(valTarget, targetCurrency);
    const fromEntry = map.get(st.fromMemberId);
    const toEntry = map.get(st.toMemberId);
    if (fromEntry) fromEntry.settlementsPaidMinor += valMinor;
    if (toEntry) toEntry.settlementsReceivedMinor += valMinor;
  }

  const results: MemberBalanceSummary[] = [];
  for (const entry of map.values()) {
    const netMinor =
      entry.paidMinor -
      entry.consumedMinor +
      entry.settlementsPaidMinor -
      entry.settlementsReceivedMinor;

    results.push({
      memberId: entry.memberId,
      paid: fromMinorUnits(entry.paidMinor, targetCurrency),
      consumed: fromMinorUnits(entry.consumedMinor, targetCurrency),
      settlementsPaid: fromMinorUnits(entry.settlementsPaidMinor, targetCurrency),
      settlementsReceived: fromMinorUnits(
        entry.settlementsReceivedMinor,
        targetCurrency
      ),
      netBalance: netMinor === 0 ? 0 : fromMinorUnits(netMinor, targetCurrency),
    });
  }

  return results;
}

/**
 * Minimum-transactions debt simplification algorithm operating on integer minor units.
 * First cancels exact opposing pairs, then matches remaining sorted debtors & creditors.
 */
export function simplifyDebts(
  balances: MemberBalanceSummary[],
  currencyOrDecimals: CurrencyCode | number = 2
): SuggestedTransfer[] {
  const decimals =
    typeof currencyOrDecimals === 'number'
      ? currencyOrDecimals
      : getCurrencyDecimals(currencyOrDecimals);

  const debtors = balances
    .map((b) => ({
      memberId: b.memberId,
      minor: toMinorUnits(b.netBalance, decimals),
    }))
    .filter((b) => b.minor < 0)
    .map((b) => ({ memberId: b.memberId, minor: -b.minor }))
    .sort((a, b) => b.minor - a.minor || a.memberId.localeCompare(b.memberId));

  const creditors = balances
    .map((b) => ({
      memberId: b.memberId,
      minor: toMinorUnits(b.netBalance, decimals),
    }))
    .filter((b) => b.minor > 0)
    .sort((a, b) => b.minor - a.minor || a.memberId.localeCompare(b.memberId));

  const transfers: SuggestedTransfer[] = [];

  // Pass 1: Match exact opposing debtor/creditor pairs to reduce edge count
  for (const debtor of debtors) {
    if (debtor.minor === 0) continue;
    const exactCreditor = creditors.find((c) => c.minor === debtor.minor);
    if (exactCreditor) {
      transfers.push({
        fromMemberId: debtor.memberId,
        toMemberId: exactCreditor.memberId,
        amount: fromMinorUnits(debtor.minor, decimals),
      });
      debtor.minor = 0;
      exactCreditor.minor = 0;
    }
  }

  // Pass 2: Greedy pairing on remaining non-zero balances
  const remDebtors = debtors
    .filter((d) => d.minor > 0)
    .sort((a, b) => b.minor - a.minor || a.memberId.localeCompare(b.memberId));
  const remCreditors = creditors
    .filter((c) => c.minor > 0)
    .sort((a, b) => b.minor - a.minor || a.memberId.localeCompare(b.memberId));

  let i = 0;
  let j = 0;

  while (i < remDebtors.length && j < remCreditors.length) {
    const debtor = remDebtors[i];
    const creditor = remCreditors[j];
    const transferMinor = Math.min(debtor.minor, creditor.minor);

    if (transferMinor > 0) {
      transfers.push({
        fromMemberId: debtor.memberId,
        toMemberId: creditor.memberId,
        amount: fromMinorUnits(transferMinor, decimals),
      });
    }

    debtor.minor -= transferMinor;
    creditor.minor -= transferMinor;

    if (debtor.minor === 0) i++;
    if (creditor.minor === 0) j++;
  }

  return transfers;
}

/**
 * Direct pairwise debts (without cross-member simplification) in integer minor units.
 * Pending settlements are excluded until confirmed.
 */
export function calculateDirectDebts(
  memberIds: string[],
  expenses: Expense[],
  settlements: Settlement[],
  targetCurrency: CurrencyCode
): SuggestedTransfer[] {
  const pairNetMinor = new Map<string, number>();

  const addDebtMinor = (from: string, to: string, minorAmount: number) => {
    if (from === to || minorAmount === 0) return;
    const [a, b] = from < to ? [from, to] : [to, from];
    const key = `${a}__${b}`;
    const prev = pairNetMinor.get(key) ?? 0;
    // positive means a owes b; negative means b owes a
    const delta = from === a ? minorAmount : -minorAmount;
    pairNetMinor.set(key, prev + delta);
  };

  for (const exp of expenses) {
    const { splitMinors } = allocateExpenseSplitsInCurrency(exp, targetCurrency);
    for (const split of splitMinors) {
      if (split.memberId !== exp.paidById) {
        addDebtMinor(split.memberId, exp.paidById, split.minor);
      }
    }
  }

  for (const st of settlements) {
    if (st.status === 'pending') continue;
    const valTarget = getSettlementAmountInCurrency(st, targetCurrency);
    const valMinor = toMinorUnits(valTarget, targetCurrency);
    // Payment from A to B reduces A's debt to B
    addDebtMinor(st.toMemberId, st.fromMemberId, valMinor);
  }

  const transfers: SuggestedTransfer[] = [];
  for (const [key, minorVal] of pairNetMinor.entries()) {
    if (minorVal === 0) continue;
    const [a, b] = key.split('__');
    if (!memberIds.includes(a) || !memberIds.includes(b)) continue;
    if (minorVal > 0) {
      transfers.push({
        fromMemberId: a,
        toMemberId: b,
        amount: fromMinorUnits(minorVal, targetCurrency),
      });
    } else {
      transfers.push({
        fromMemberId: b,
        toMemberId: a,
        amount: fromMinorUnits(-minorVal, targetCurrency),
      });
    }
  }

  return transfers.sort((x, y) => y.amount - x.amount);
}

/**
 * Computes participant splits in integer minor units, guaranteeing that
 * `equal`, `percentage`, and `shares` splits sum strictly to `totalAmount`.
 */
export function computeSplits(
  totalAmount: number,
  participantIds: string[],
  splitType: SplitType,
  customValues: Record<string, number>,
  decimals = 2
): { memberId: string; amount: number; rawValue?: number }[] {
  const totalMinor = toMinorUnits(totalAmount, decimals);
  if (participantIds.length === 0 || !Number.isFinite(totalMinor) || totalMinor <= 0) return [];

  if (splitType === 'equal') {
    const allocated = allocateMinorUnits(
      totalMinor,
      participantIds.map(() => 1)
    );
    return participantIds.map((memberId, idx) => ({
      memberId,
      amount: fromMinorUnits(allocated[idx], decimals),
    }));
  }

  if (splitType === 'exact') {
    return participantIds.map((memberId) => {
      const raw = Math.max(0, customValues[memberId] ?? 0);
      const minor = toMinorUnits(raw, decimals);
      return {
        memberId,
        amount: fromMinorUnits(minor, decimals),
        rawValue: fromMinorUnits(minor, decimals),
      };
    });
  }

  if (splitType === 'percentage') {
    const weights = participantIds.map((id) =>
      Math.max(0, customValues[id] ?? 0)
    );
    const allocated = allocateMinorUnits(totalMinor, weights);
    return participantIds.map((memberId, idx) => ({
      memberId,
      amount: fromMinorUnits(allocated[idx], decimals),
      rawValue: weights[idx],
    }));
  }

  // shares
  const weights = participantIds.map((id) =>
    Math.max(0, customValues[id] ?? 1)
  );
  const allocated = allocateMinorUnits(totalMinor, weights);
  return participantIds.map((memberId, idx) => ({
    memberId,
    amount: fromMinorUnits(allocated[idx], decimals),
    rawValue: weights[idx],
  }));
}

/**
 * Computes total expenses linked to a specific itinerary stop in `targetCurrency`,
 * converting mixed-currency expenses via their FX snapshots in minor units.
 */
export function calculateStopExpensesTotal(
  expenses: Expense[],
  stopId: string,
  targetCurrency: CurrencyCode
): number {
  let totalMinor = 0;
  for (const exp of expenses) {
    if (exp.linkedStopId !== stopId) continue;
    const converted = getExpenseAmountInCurrency(exp, targetCurrency);
    totalMinor += toMinorUnits(converted, targetCurrency);
  }
  return fromMinorUnits(totalMinor, targetCurrency);
}

export function getMemberById(members: Member[], id: string): Member | undefined {
  return members.find((m) => m.id === id);
}

/**
 * Join/leave timestamp rules for late-joiner protection and early-departure handling:
 * - A member is eligible for an expense on `expenseDate` (YYYY-MM-DD) only if
 *   `expenseDate >= joinedDay` AND (`!leftDay || expenseDate <= leftDay`).
 * - If `status === 'inactive'` and no `leftAt` is recorded, they are excluded from new splits.
 */
export function isMemberEligibleForExpense(
  membership: Pick<TripMember, 'status' | 'joinedAt' | 'leftAt'>,
  expenseDate: string
): boolean {
  const expDay = expenseDate.slice(0, 10);
  const joinedDay = membership.joinedAt.slice(0, 10);
  if (expDay < joinedDay) {
    return false; // Late-joiner protection
  }

  if (membership.leftAt) {
    const leftDay = membership.leftAt.slice(0, 10);
    if (expDay > leftDay) {
      return false; // Early-departure handling
    }
    return true;
  }

  return membership.status === 'active';
}

/**
 * Returns eligible participant IDs for an expense on `expenseDate`.
 * - For ordinary expenses (`isFixedCost = false`), applies join/leave date eligibility.
 * - For fixed trip costs (`isFixedCost = true`), includes all active trip members by
 *   default regardless of arrival or departure dates.
 */
export function getEligibleParticipantIds(
  trip: Pick<Trip, 'memberIds' | 'tripMembers'> | undefined,
  expenseDate: string,
  isFixedCost = false
): string[] {
  if (!trip) return [];
  if (!trip.tripMembers || trip.tripMembers.length === 0) {
    return trip.memberIds;
  }

  if (isFixedCost) {
    const activeIds = trip.tripMembers
      .filter((tm) => tm.status === 'active')
      .map((tm) => tm.memberId);
    return activeIds.length > 0 ? activeIds : trip.memberIds;
  }

  const eligible = trip.tripMembers
    .filter((tm) => isMemberEligibleForExpense(tm, expenseDate))
    .map((tm) => tm.memberId);

  return eligible;
}
