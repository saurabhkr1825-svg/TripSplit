import { describe, expect, it } from 'vitest';
import {
  allocateMinorUnits,
  calculateDirectDebts,
  calculateMemberBalances,
  calculateStopExpensesTotal,
  computeSplits,
  getEligibleParticipantIds,
  isMemberEligibleForExpense,
  simplifyDebts,
} from '../settlements';
import { fromMinorUnits, toMinorUnits } from '../currency';
import { CurrencyCode, Expense, Settlement, Trip } from '../../types';
import {
  INITIAL_EXPENSES,
  INITIAL_SETTLEMENTS,
  INITIAL_TRIPS,
} from '../../data/mockData';

function sumSplitsMinor(
  splits: { amount: number }[],
  currency: CurrencyCode
): number {
  return splits.reduce((acc, s) => acc + toMinorUnits(s.amount, currency), 0);
}

function makeExpense(overrides: Partial<Expense> & Pick<Expense, 'id' | 'amount' | 'currency' | 'paidById' | 'splits'>): Expense {
  return {
    tripId: 'trip-1',
    title: 'Test expense',
    amountInBase: overrides.amountInBase ?? overrides.amount,
    date: '2026-12-07',
    category: 'Food & Dining',
    splitType: 'equal',
    createdAt: '2026-12-07T12:00:00Z',
    ...overrides,
  };
}

describe('split rounding & exact minor-unit allocation', () => {
  it('allocates equal splits without losing or inventing minor units', () => {
    const cases: { amount: number; currency: CurrencyCode; count: number }[] = [
      { amount: 100, currency: 'USD', count: 3 },
      { amount: 100.01, currency: 'INR', count: 3 },
      { amount: 1000, currency: 'JPY', count: 3 },
      { amount: 0.05, currency: 'USD', count: 3 },
      { amount: 999.99, currency: 'EUR', count: 7 },
    ];

    for (const c of cases) {
      const ids = Array.from({ length: c.count }, (_, i) => `m${i + 1}`);
      const decimals = c.currency === 'JPY' ? 0 : 2;
      const splits = computeSplits(c.amount, ids, 'equal', {}, decimals);
      expect(splits).toHaveLength(c.count);
      expect(sumSplitsMinor(splits, c.currency)).toBe(
        toMinorUnits(c.amount, c.currency)
      );
    }
  });

  it('fixes percentage split rounding so total always equals original expense amount', () => {
    // Previously 33.33 + 33.33 + 33.34 of $1.00 = 0.33 + 0.33 + 0.33 = $0.99
    const splits1 = computeSplits(
      1.0,
      ['a', 'b', 'c'],
      'percentage',
      { a: 33.33, b: 33.33, c: 33.34 },
      2
    );
    expect(sumSplitsMinor(splits1, 'USD')).toBe(100);
    expect(splits1.map((s) => s.amount)).toEqual([0.33, 0.33, 0.34]);

    // Weird decimals in INR
    const splits2 = computeSplits(
      100.01,
      ['a', 'b', 'c'],
      'percentage',
      { a: 12.5, b: 37.5, c: 50 },
      2
    );
    expect(sumSplitsMinor(splits2, 'INR')).toBe(toMinorUnits(100.01, 'INR'));

    // Slight rounding in UI percentages (33.3 * 3 = 99.9) still distributes 100% of totalMinor
    const splits3 = computeSplits(
      100,
      ['a', 'b', 'c'],
      'percentage',
      { a: 33.3, b: 33.3, c: 33.3 },
      2
    );
    expect(sumSplitsMinor(splits3, 'USD')).toBe(10000);

    // Zero-decimal currency (JPY)
    const splitsJpy = computeSplits(
      1000,
      ['a', 'b', 'c'],
      'percentage',
      { a: 33.3, b: 33.3, c: 33.4 },
      0
    );
    expect(sumSplitsMinor(splitsJpy, 'JPY')).toBe(1000);
  });

  it('fixes shares split rounding so total always equals original expense amount', () => {
    // Previously 1:1:1 of $100 gave 33.33 * 3 = $99.99
    const splits1 = computeSplits(
      100,
      ['a', 'b', 'c'],
      'shares',
      { a: 1, b: 1, c: 1 },
      2
    );
    expect(sumSplitsMinor(splits1, 'USD')).toBe(10000);
    expect(splits1.map((s) => s.amount)).toEqual([33.34, 33.33, 33.33]);

    // Weighted shares in INR
    const splits2 = computeSplits(
      99.99,
      ['a', 'b', 'c'],
      'shares',
      { a: 2, b: 3, c: 5 },
      2
    );
    expect(sumSplitsMinor(splits2, 'INR')).toBe(toMinorUnits(99.99, 'INR'));

    // Zero-share participant gets 0 while others get full total
    const splits3 = computeSplits(
      50,
      ['a', 'b', 'c'],
      'shares',
      { a: 0, b: 1, c: 2 },
      2
    );
    expect(splits3[0].amount).toBe(0);
    expect(sumSplitsMinor(splits3, 'USD')).toBe(5000);
  });

  it('handles allocateMinorUnits edge cases deterministically', () => {
    expect(allocateMinorUnits(100, [])).toEqual([]);
    expect(allocateMinorUnits(0, [1, 2])).toEqual([0, 0]);
    expect(allocateMinorUnits(100, [0, 0])).toEqual([0, 0]);
    expect(allocateMinorUnits(10, [1, 1, 1])).toEqual([4, 3, 3]);
  });
});

describe('circular debts & minimum-transaction settlement', () => {
  it('cancels a pure 3-member circular debt (A->B->C->A) to 0 transactions', () => {
    const members = ['A', 'B', 'C'];
    const expenses: Expense[] = [
      // B paid $50 for A
      makeExpense({
        id: 'e1',
        amount: 50,
        currency: 'USD',
        paidById: 'B',
        splits: [{ memberId: 'A', amount: 50 }],
      }),
      // C paid $50 for B
      makeExpense({
        id: 'e2',
        amount: 50,
        currency: 'USD',
        paidById: 'C',
        splits: [{ memberId: 'B', amount: 50 }],
      }),
      // A paid $50 for C
      makeExpense({
        id: 'e3',
        amount: 50,
        currency: 'USD',
        paidById: 'A',
        splits: [{ memberId: 'C', amount: 50 }],
      }),
    ];

    const direct = calculateDirectDebts(members, expenses, [], 'USD');
    expect(direct).toHaveLength(3);

    const balances = calculateMemberBalances(members, expenses, [], 'USD');
    expect(balances.every((b) => b.netBalance === 0)).toBe(true);

    const simplified = simplifyDebts(balances, 'USD');
    expect(simplified).toEqual([]);
  });

  it('collapses a 4-member linear debt chain (A->B->C->D) into 1 transaction', () => {
    const members = ['A', 'B', 'C', 'D'];
    const expenses: Expense[] = [
      makeExpense({
        id: 'e1',
        amount: 100,
        currency: 'INR',
        paidById: 'B',
        splits: [{ memberId: 'A', amount: 100 }],
      }),
      makeExpense({
        id: 'e2',
        amount: 100,
        currency: 'INR',
        paidById: 'C',
        splits: [{ memberId: 'B', amount: 100 }],
      }),
      makeExpense({
        id: 'e3',
        amount: 100,
        currency: 'INR',
        paidById: 'D',
        splits: [{ memberId: 'C', amount: 100 }],
      }),
    ];

    const balances = calculateMemberBalances(members, expenses, [], 'INR');
    const simplified = simplifyDebts(balances, 'INR');
    expect(simplified).toEqual([
      { fromMemberId: 'A', toMemberId: 'D', amount: 100 },
    ]);
  });

  it('simplifies asymmetric circular debt & reduces transactions via exact pair matching', () => {
    // Net balances: A: -50, B: -30, C: +50, D: +30 -> should match A->C (50) and B->D (30) in 2 transfers
    const transfers = simplifyDebts(
      [
        { memberId: 'A', paid: 0, consumed: 50, settlementsPaid: 0, settlementsReceived: 0, netBalance: -50 },
        { memberId: 'B', paid: 0, consumed: 30, settlementsPaid: 0, settlementsReceived: 0, netBalance: -30 },
        { memberId: 'C', paid: 50, consumed: 0, settlementsPaid: 0, settlementsReceived: 0, netBalance: 50 },
        { memberId: 'D', paid: 30, consumed: 0, settlementsPaid: 0, settlementsReceived: 0, netBalance: 30 },
      ],
      'USD'
    );
    expect(transfers).toHaveLength(2);
    expect(transfers).toContainEqual({ fromMemberId: 'A', toMemberId: 'C', amount: 50 });
    expect(transfers).toContainEqual({ fromMemberId: 'B', toMemberId: 'D', amount: 30 });
  });

  it('zeroes out all net balances when suggested transfers are applied as confirmed settlements', () => {
    const members = ['A', 'B', 'C', 'D'];
    const expenses: Expense[] = [
      makeExpense({
        id: 'e1',
        amount: 123.45,
        currency: 'INR',
        paidById: 'A',
        splits: computeSplits(123.45, members, 'equal', {}, 2),
      }),
      makeExpense({
        id: 'e2',
        amount: 87.13,
        currency: 'INR',
        paidById: 'B',
        splits: computeSplits(87.13, ['B', 'C', 'D'], 'shares', { B: 1, C: 2, D: 3 }, 2),
      }),
      makeExpense({
        id: 'e3',
        amount: 45,
        currency: 'USD',
        baseCurrency: 'INR',
        exchangeRateToBase: 84,
        amountInBase: 3780,
        paidById: 'C',
        splits: computeSplits(45, ['A', 'C'], 'percentage', { A: 30, C: 70 }, 2),
      }),
    ];

    const initialBalances = calculateMemberBalances(members, expenses, [], 'INR');
    // Conservation of money check in minor units
    const netSumMinor = initialBalances.reduce(
      (acc, b) => acc + toMinorUnits(b.netBalance, 'INR'),
      0
    );
    expect(netSumMinor).toBe(0);

    const plan = simplifyDebts(initialBalances, 'INR');
    expect(plan.length).toBeLessThanOrEqual(members.length - 1);

    const settlements: Settlement[] = plan.map((tr, i) => ({
      id: `s-${i}`,
      tripId: 'trip-1',
      fromMemberId: tr.fromMemberId,
      toMemberId: tr.toMemberId,
      amount: tr.amount,
      currency: 'INR',
      method: 'Wise',
      date: '2026-12-07',
      status: 'confirmed',
    }));

    const finalBalances = calculateMemberBalances(
      members,
      expenses,
      settlements,
      'INR'
    );
    expect(finalBalances.every((b) => b.netBalance === 0)).toBe(true);
    expect(simplifyDebts(finalBalances, 'INR')).toEqual([]);
  });
});

describe('settlement confirmation, deletion & mixed-currency stop totals', () => {
  it('excludes pending settlements until confirmed and restores balance on deletion', () => {
    const members = ['A', 'B'];
    const expenses: Expense[] = [
      makeExpense({
        id: 'e1',
        amount: 1000,
        currency: 'INR',
        paidById: 'A',
        splits: [
          { memberId: 'A', amount: 500 },
          { memberId: 'B', amount: 500 },
        ],
      }),
    ];

    const pendingSettlement: Settlement = {
      id: 'set-p1',
      tripId: 'trip-1',
      fromMemberId: 'B',
      toMemberId: 'A',
      amount: 500,
      currency: 'INR',
      method: 'Wise',
      date: '2026-12-07',
      status: 'pending',
    };

    // Pending settlement does NOT clear debt yet
    const balPending = calculateMemberBalances(
      members,
      expenses,
      [pendingSettlement],
      'INR'
    );
    expect(balPending.find((b) => b.memberId === 'B')?.netBalance).toBe(-500);
    expect(simplifyDebts(balPending, 'INR')).toEqual([
      { fromMemberId: 'B', toMemberId: 'A', amount: 500 },
    ]);
    expect(calculateDirectDebts(members, expenses, [pendingSettlement], 'INR')).toEqual([
      { fromMemberId: 'B', toMemberId: 'A', amount: 500 },
    ]);

    // Once confirmed, debt is cleared
    const confirmedSettlement: Settlement = {
      ...pendingSettlement,
      status: 'confirmed',
    };
    const balConfirmed = calculateMemberBalances(
      members,
      expenses,
      [confirmedSettlement],
      'INR'
    );
    expect(balConfirmed.every((b) => b.netBalance === 0)).toBe(true);
    expect(simplifyDebts(balConfirmed, 'INR')).toEqual([]);

    // Deleting the settlement restores the original debt
    const balDeleted = calculateMemberBalances(members, expenses, [], 'INR');
    expect(balDeleted.find((b) => b.memberId === 'B')?.netBalance).toBe(-500);
  });

  it('computes mixed-currency stop totals accurately using FX snapshots', () => {
    const expenses: Expense[] = [
      makeExpense({
        id: 'e1',
        amount: 100,
        currency: 'EUR',
        baseCurrency: 'EUR',
        amountInBase: 100,
        paidById: 'A',
        splits: [{ memberId: 'A', amount: 100 }],
        linkedStopId: 'stop-1',
      }),
      makeExpense({
        id: 'e2',
        amount: 100,
        currency: 'USD',
        baseCurrency: 'EUR',
        exchangeRateToBase: 0.92,
        amountInBase: 92,
        paidById: 'A',
        splits: [{ memberId: 'A', amount: 100 }],
        linkedStopId: 'stop-1',
      }),
      makeExpense({
        id: 'e3',
        amount: 8400,
        currency: 'INR',
        baseCurrency: 'EUR',
        exchangeRateToBase: 0.011,
        amountInBase: 92.4,
        paidById: 'A',
        splits: [{ memberId: 'A', amount: 8400 }],
        linkedStopId: 'stop-1',
      }),
      makeExpense({
        id: 'e4',
        amount: 50,
        currency: 'EUR',
        paidById: 'A',
        splits: [{ memberId: 'A', amount: 50 }],
        linkedStopId: 'stop-other',
      }),
    ];

    const totalEur = calculateStopExpensesTotal(expenses, 'stop-1', 'EUR');
    expect(totalEur).toBe(fromMinorUnits(10000 + 9200 + 9240, 'EUR'));
    expect(totalEur).toBe(284.4);
  });

  it('validates zero-sum conservation across all preloaded mock trips', () => {
    for (const trip of INITIAL_TRIPS) {
      const tripExps = INITIAL_EXPENSES.filter((e) => e.tripId === trip.id);
      const tripSets = INITIAL_SETTLEMENTS.filter((s) => s.tripId === trip.id);
      const balances = calculateMemberBalances(
        trip.memberIds,
        tripExps,
        tripSets,
        trip.baseCurrency
      );
      const sumMinor = balances.reduce(
        (acc, b) => acc + toMinorUnits(b.netBalance, trip.baseCurrency),
        0
      );
      expect(sumMinor).toBe(0);

      if (trip.id === 'trip-banff') {
        expect(simplifyDebts(balances, trip.baseCurrency)).toEqual([]);
      }
    }
  });
});

describe('late-joiner protection & early-departure handling', () => {
  const tripFixture: Pick<Trip, 'memberIds' | 'tripMembers'> = {
    memberIds: ['admin', 'early-leaver', 'late-joiner', 'paused'],
    tripMembers: [
      {
        id: 'tm-1',
        tripId: 'trip-1',
        memberId: 'admin',
        role: 'admin',
        status: 'active',
        joinedAt: '2026-07-01T00:00:00Z',
        leftAt: null,
      },
      {
        id: 'tm-2',
        tripId: 'trip-1',
        memberId: 'early-leaver',
        role: 'member',
        status: 'departed',
        joinedAt: '2026-07-01T00:00:00Z',
        leftAt: '2026-07-03T18:00:00Z',
      },
      {
        id: 'tm-3',
        tripId: 'trip-1',
        memberId: 'late-joiner',
        role: 'member',
        status: 'active',
        joinedAt: '2026-07-04T09:00:00Z',
        leftAt: null,
      },
      {
        id: 'tm-4',
        tripId: 'trip-1',
        memberId: 'paused',
        role: 'member',
        status: 'inactive',
        joinedAt: '2026-07-01T00:00:00Z',
        leftAt: null,
      },
    ],
  };

  it('excludes late joiners from pre-join expenses and inactive members without leftAt', () => {
    expect(getEligibleParticipantIds(tripFixture, '2026-07-02')).toEqual([
      'admin',
      'early-leaver',
    ]);
  });

  it('keeps early-departure members eligible on or before leftAt, and excludes them after', () => {
    expect(
      isMemberEligibleForExpense(tripFixture.tripMembers![1], '2026-07-03')
    ).toBe(true);
    expect(
      isMemberEligibleForExpense(tripFixture.tripMembers![1], '2026-07-04')
    ).toBe(false);

    // On July 4, late-joiner is now eligible while early-leaver has departed
    expect(getEligibleParticipantIds(tripFixture, '2026-07-04')).toEqual([
      'admin',
      'late-joiner',
    ]);
  });

  it('falls back cleanly to memberIds for legacy trips without tripMembers', () => {
    expect(
      getEligibleParticipantIds(
        { memberIds: ['m1', 'm2'] },
        '2026-07-02'
      )
    ).toEqual(['m1', 'm2']);
  });

  it('offers all active members for fixed trip costs regardless of join/departure dates', () => {
    // Ordinary expense on July 2 excludes late-joiner; Fixed cost includes all active members
    expect(getEligibleParticipantIds(tripFixture, '2026-07-02', false)).toEqual([
      'admin',
      'early-leaver',
    ]);
    expect(getEligibleParticipantIds(tripFixture, '2026-07-02', true)).toEqual([
      'admin',
      'late-joiner',
    ]);
  });

  it('treats expenseDate equal to joinedAt as eligible and dates prior as ineligible, keeping post-join balance clean', () => {
    const members = ['admin', 'late-joiner'];
    const partialTrip: Pick<Trip, 'memberIds' | 'tripMembers'> = {
      memberIds: members,
      tripMembers: [
        tripFixture.tripMembers![0],
        tripFixture.tripMembers![2], // joined 2026-07-04T09:00:00Z
      ],
    };

    // Day before join (2026-07-03): late-joiner excluded
    expect(getEligibleParticipantIds(partialTrip, '2026-07-03')).toEqual(['admin']);
    // Join day itself (2026-07-04): late-joiner IS eligible
    expect(getEligibleParticipantIds(partialTrip, '2026-07-04')).toEqual([
      'admin',
      'late-joiner',
    ]);

    const preJoinExp = makeExpense({
      id: 'exp-pre',
      amount: 1000,
      currency: 'INR',
      date: '2026-07-02',
      paidById: 'admin',
      splits: computeSplits(1000, getEligibleParticipantIds(partialTrip, '2026-07-02'), 'equal', {}, 2),
    });
    const postJoinExp = makeExpense({
      id: 'exp-post',
      amount: 400,
      currency: 'INR',
      date: '2026-07-04',
      paidById: 'admin',
      splits: computeSplits(400, getEligibleParticipantIds(partialTrip, '2026-07-04'), 'equal', {}, 2),
    });

    const balances = calculateMemberBalances(
      members,
      [preJoinExp, postJoinExp],
      [],
      'INR'
    );
    expect(balances.find((b) => b.memberId === 'late-joiner')?.consumed).toBe(200);
    expect(balances.find((b) => b.memberId === 'late-joiner')?.netBalance).toBe(-200);
    expect(balances.find((b) => b.memberId === 'admin')?.netBalance).toBe(200);
  });
});

describe('exact splits, invalid inputs, editing/deletion, and complex 5-member graphs', () => {
  it('handles exact splits with paise-level precision and clamps negative custom values cleanly', () => {
    const exact = computeSplits(
      100.01,
      ['a', 'b', 'c'],
      'exact',
      { a: 33.34, b: 33.34, c: 33.33 },
      2
    );
    expect(sumSplitsMinor(exact, 'INR')).toBe(toMinorUnits(100.01, 'INR'));

    const clamped = computeSplits(
      50,
      ['a', 'b'],
      'exact',
      { a: -20, b: 50 },
      2
    );
    expect(clamped[0].amount).toBe(0);
    expect(clamped[1].amount).toBe(50);

    // IEEE-754 tricky amounts & 1-paise across 3 participants conserve minor units
    const onePaise = computeSplits(0.01, ['a', 'b', 'c'], 'equal', {}, 2);
    expect(onePaise.map((s) => s.amount)).toEqual([0.01, 0, 0]);

    const oddInr = computeSplits(100.07, ['a', 'b', 'c', 'd', 'e', 'f'], 'equal', {}, 2);
    expect(sumSplitsMinor(oddInr, 'INR')).toBe(10007);
  });

  it('guards zero, negative, NaN, Infinity, and empty-participant split inputs cleanly', () => {
    expect(computeSplits(0, ['a', 'b'], 'equal', {})).toEqual([]);
    expect(computeSplits(-100, ['a', 'b'], 'equal', {})).toEqual([]);
    expect(computeSplits(Number.NaN, ['a', 'b'], 'equal', {})).toEqual([]);
    expect(computeSplits(Number.POSITIVE_INFINITY, ['a', 'b'], 'equal', {})).toEqual([]);
    expect(computeSplits(100, [], 'equal', {})).toEqual([]);
    expect(allocateMinorUnits(Number.NaN, [1, 1])).toEqual([0, 0]);
    expect(allocateMinorUnits(-50, [1, 1])).toEqual([0, 0]);
  });

  it('recalculates balances & simplified transfers cleanly when expenses are edited or deleted', () => {
    const members = ['A', 'B', 'C'];
    const initialExpense = makeExpense({
      id: 'exp-edit-1',
      amount: 300,
      currency: 'INR',
      paidById: 'A',
      splits: computeSplits(300, members, 'equal', {}, 2),
    });

    const editedExpense = makeExpense({
      id: 'exp-edit-1',
      amount: 450,
      currency: 'INR',
      paidById: 'B',
      splits: computeSplits(450, members, 'equal', {}, 2),
    });

    const balAfterEdit = calculateMemberBalances(members, [editedExpense], [], 'INR');
    expect(balAfterEdit.find((b) => b.memberId === 'A')?.netBalance).toBe(-150);
    expect(balAfterEdit.find((b) => b.memberId === 'B')?.netBalance).toBe(300);
    expect(balAfterEdit.find((b) => b.memberId === 'C')?.netBalance).toBe(-150);
    expect(simplifyDebts(balAfterEdit, 'INR')).toEqual([
      { fromMemberId: 'A', toMemberId: 'B', amount: 150 },
      { fromMemberId: 'C', toMemberId: 'B', amount: 150 },
    ]);

    // Deleting the expense removes all balances completely
    expect(initialExpense.id).toBe(editedExpense.id);
    const balAfterDelete = calculateMemberBalances(members, [], [], 'INR');
    expect(balAfterDelete.every((b) => b.netBalance === 0)).toBe(true);
    expect(simplifyDebts(balAfterDelete, 'INR')).toEqual([]);
  });

  it('solves 5-member multi-debtor / multi-creditor ledger with partial settlements & JPY 0-decimal rounding', () => {
    const members = ['m1', 'm2', 'm3', 'm4', 'm5'];
    const expenses: Expense[] = [
      makeExpense({
        id: 'jpy-1',
        amount: 10000,
        currency: 'JPY',
        baseCurrency: 'JPY',
        amountInBase: 10000,
        paidById: 'm1',
        splits: computeSplits(10000, members, 'equal', {}, 0),
      }),
      makeExpense({
        id: 'jpy-2',
        amount: 4555,
        currency: 'JPY',
        baseCurrency: 'JPY',
        amountInBase: 4555,
        paidById: 'm2',
        splits: computeSplits(4555, ['m1', 'm2', 'm3'], 'shares', { m1: 1, m2: 2, m3: 1 }, 0),
      }),
    ];
    const partialSettlement: Settlement = {
      id: 'set-jpy-partial',
      tripId: 'trip-1',
      fromMemberId: 'm4',
      toMemberId: 'm1',
      amount: 1000,
      currency: 'JPY',
      baseCurrency: 'JPY',
      exchangeRateToBase: 1,
      amountInBase: 1000,
      method: 'Cash',
      date: '2026-12-07',
      status: 'confirmed',
    };

    const balances = calculateMemberBalances(members, expenses, [partialSettlement], 'JPY');
    const netSum = balances.reduce((acc, b) => acc + toMinorUnits(b.netBalance, 'JPY'), 0);
    expect(netSum).toBe(0);

    const transfers = simplifyDebts(balances, 'JPY');
    expect(transfers.length).toBeLessThanOrEqual(members.length - 1);

    const clearingSettlements: Settlement[] = [
      partialSettlement,
      ...transfers.map((tr, i) => ({
        id: `clr-${i}`,
        tripId: 'trip-1',
        fromMemberId: tr.fromMemberId,
        toMemberId: tr.toMemberId,
        amount: tr.amount,
        currency: 'JPY' as CurrencyCode,
        baseCurrency: 'JPY' as CurrencyCode,
        exchangeRateToBase: 1,
        amountInBase: tr.amount,
        method: 'Wise' as const,
        date: '2026-12-08',
        status: 'confirmed' as const,
      })),
    ];

    const settledBalances = calculateMemberBalances(
      members,
      expenses,
      clearingSettlements,
      'JPY'
    );
    expect(settledBalances.every((b) => b.netBalance === 0)).toBe(true);
    expect(simplifyDebts(settledBalances, 'JPY')).toEqual([]);
  });
});
