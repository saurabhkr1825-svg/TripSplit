import { describe, expect, it } from 'vitest';
import {
  CURRENCY_META,
  convertCurrency,
  convertWithRate,
  formatCurrency,
  formatMinorUnits,
  fromMinorUnits,
  getCurrencyDecimals,
  getCurrencySymbol,
  getExchangeRate,
  getExpenseAmountInCurrency,
  getSettlementAmountInCurrency,
  rebaseExpenseCurrency,
  rebaseSettlementCurrency,
  toMinorUnits,
} from '../currency';
import { CurrencyCode, Expense, Settlement } from '../../types';
import { calculateMemberBalances } from '../settlements';

describe('currency utilities & minor units', () => {
  it('includes expanded currencies including INR with valid metadata', () => {
    const expected: CurrencyCode[] = [
      'USD',
      'EUR',
      'JPY',
      'CAD',
      'GBP',
      'INR',
      'AUD',
      'CHF',
      'SGD',
      'THB',
    ];
    for (const code of expected) {
      expect(CURRENCY_META[code]).toBeDefined();
      expect(CURRENCY_META[code].rateToUSD).toBeGreaterThan(0);
    }
    expect(CURRENCY_META.INR.symbol).toBe('₹');
    expect(CURRENCY_META.INR.decimals).toBe(2);
    expect(getCurrencyDecimals('JPY')).toBe(0);
    expect(getCurrencyDecimals('INR')).toBe(2);
  });

  it('converts cleanly to and from integer minor units without IEEE-754 drift', () => {
    expect(toMinorUnits(19.99, 'USD')).toBe(1999);
    expect(toMinorUnits(0.1 + 0.2, 'USD')).toBe(30);
    expect(toMinorUnits(1250, 'JPY')).toBe(1250);
    expect(toMinorUnits(1234.56, 'INR')).toBe(123456);

    expect(fromMinorUnits(1999, 'USD')).toBe(19.99);
    expect(fromMinorUnits(1250, 'JPY')).toBe(1250);
    expect(fromMinorUnits(-0, 'USD')).toBe(0);
  });

  it('formats INR, USD, EUR, GBP, JPY symbols and minor units consistently', () => {
    expect(getCurrencySymbol('INR')).toBe('₹');
    expect(getCurrencySymbol('USD')).toBe('$');
    expect(getCurrencySymbol('EUR')).toBe('€');
    expect(getCurrencySymbol('GBP')).toBe('£');
    expect(getCurrencySymbol('JPY')).toBe('¥');

    expect(formatCurrency(125000, 'INR')).toBe('₹1,25,000.00');
    expect(formatCurrency(42.5, 'GBP')).toBe('£42.50');
    expect(formatCurrency(-0.4, 'JPY')).toBe('¥0');
    expect(formatCurrency(45.5, 'USD', { showSign: true })).toBe('+$45.50');
    expect(formatCurrency(-45.5, 'EUR', { showSign: true })).toBe('-€45.50');

    expect(formatMinorUnits(123456, 'INR')).toBe('₹1,234.56');
    expect(formatMinorUnits(1250, 'JPY')).toBe('¥1,250');
    expect(formatMinorUnits(1999, 'USD')).toBe('$19.99');
  });

  it('converts currencies including explicit FX rates via USD pivot in target minor units', () => {
    const inrToUsd = convertCurrency(1000, 'INR', 'USD');
    expect(inrToUsd).toBe(11.9);

    const usdToJpy = convertCurrency(10, 'USD', 'JPY');
    expect(Number.isInteger(usdToJpy)).toBe(true);
    expect(usdToJpy).toBe(Math.round(10 / CURRENCY_META.JPY.rateToUSD));

    expect(convertCurrency(100, 'INR', 'INR')).toBe(100);
    expect(convertCurrency(100, 'USD', 'INR', 85.25)).toBe(8525);
    expect(convertWithRate(100, 84.25, 'INR')).toBe(8425);
  });

  it('honors locked exchange-rate snapshots on expenses and settlements', () => {
    const customExpense = {
      amount: 100,
      currency: 'USD' as CurrencyCode,
      baseCurrency: 'INR' as CurrencyCode,
      exchangeRateToBase: 85.5, // differs from static CURRENCY_META rate
      amountInBase: 8550,
    };

    // Direct match to trip baseCurrency uses snapshot amountInBase (₹8550)
    expect(getExpenseAmountInCurrency(customExpense, 'INR')).toBe(8550);

    // Converting to original currency returns original exact amount
    expect(getExpenseAmountInCurrency(customExpense, 'USD')).toBe(100);

    // Converting to a 3rd currency chains via locked base snapshot (8550 INR -> EUR)
    const viaSnapshotEur = getExpenseAmountInCurrency(customExpense, 'EUR');
    expect(viaSnapshotEur).toBe(convertCurrency(8550, 'INR', 'EUR'));

    // Snapshot with exchangeRateToBase only (no amountInBase) still computes snapshot
    const rateOnlyExpense = {
      amount: 200,
      currency: 'EUR' as CurrencyCode,
      baseCurrency: 'INR' as CurrencyCode,
      exchangeRateToBase: 92.5,
    };
    expect(getExpenseAmountInCurrency(rateOnlyExpense, 'INR')).toBe(18500);

    // Settlements also honor snapshot rate
    const settlement = {
      amount: 50,
      currency: 'USD' as CurrencyCode,
      baseCurrency: 'EUR' as CurrencyCode,
      exchangeRateToBase: 0.9,
      amountInBase: 45,
    };
    expect(getSettlementAmountInCurrency(settlement, 'EUR')).toBe(45);
    expect(getSettlementAmountInCurrency(settlement, 'USD')).toBe(50);

    expect(getExchangeRate('USD', 'USD')).toBe(1);
  });

  it('rebases trip base currency safely without overwriting original expense currency or splits', () => {
    const eurExpense: Expense = {
      id: 'exp-1',
      tripId: 'trip-1',
      title: 'Hotel Deposit',
      amount: 200,
      currency: 'EUR',
      baseCurrency: 'USD',
      exchangeRateToBase: 1.1, // custom historical rate -> $220 USD
      amountInBase: 220,
      date: '2026-07-10',
      category: 'Accommodation',
      paidById: 'm1',
      splitType: 'equal',
      splits: [
        { memberId: 'm1', amount: 100 },
        { memberId: 'm2', amount: 100 },
      ],
      createdAt: '2026-07-10T10:00:00Z',
    };

    const rebasedToInr = rebaseExpenseCurrency(eurExpense, 'USD', 'INR');
    // Original transaction currency, amount, and split values stay intact
    expect(rebasedToInr.currency).toBe('EUR');
    expect(rebasedToInr.amount).toBe(200);
    expect(rebasedToInr.splits).toEqual(eurExpense.splits);
    expect(rebasedToInr.baseCurrency).toBe('INR');
    // Historical USD snapshot ($220) converts cleanly into INR rather than resetting to EUR->INR spot
    expect(rebasedToInr.amountInBase).toBe(convertCurrency(220, 'USD', 'INR'));

    // Rebasing back to EUR restores exact 1:1 original EUR value
    const rebasedBackToEur = rebaseExpenseCurrency(rebasedToInr, 'INR', 'EUR');
    expect(rebasedBackToEur.baseCurrency).toBe('EUR');
    expect(rebasedBackToEur.exchangeRateToBase).toBe(1);
    expect(rebasedBackToEur.amountInBase).toBe(200);

    // Zero-sum balances in new base currency remain consistent
    const settlement: Settlement = {
      id: 'set-1',
      tripId: 'trip-1',
      fromMemberId: 'm2',
      toMemberId: 'm1',
      amount: 50,
      currency: 'USD',
      baseCurrency: 'USD',
      exchangeRateToBase: 1,
      amountInBase: 50,
      method: 'Wise',
      date: '2026-07-11',
      status: 'confirmed',
    };
    const rebasedSettlement = rebaseSettlementCurrency(settlement, 'USD', 'INR');
    expect(rebasedSettlement.currency).toBe('USD');
    expect(rebasedSettlement.amount).toBe(50);
    expect(rebasedSettlement.baseCurrency).toBe('INR');
    expect(rebasedSettlement.amountInBase).toBe(convertCurrency(50, 'USD', 'INR'));

    const balancesInInr = calculateMemberBalances(
      ['m1', 'm2'],
      [rebasedToInr],
      [rebasedSettlement],
      'INR'
    );
    const m1Bal = balancesInInr.find((b) => b.memberId === 'm1')!;
    const m2Bal = balancesInInr.find((b) => b.memberId === 'm2')!;
    // Total net balances conserve zero-sum across members
    expect(toMinorUnits(m1Bal.netBalance + m2Bal.netBalance, 'INR')).toBe(0);
    expect(m1Bal.netBalance).toBeGreaterThan(0);
  });

  it('guards non-finite amounts safely without propagating NaN or negative zero', () => {
    expect(toMinorUnits(Number.NaN, 'INR')).toBe(0);
    expect(toMinorUnits(Number.POSITIVE_INFINITY, 'USD')).toBe(0);
    expect(toMinorUnits(-0, 'USD')).toBe(0);
    expect(formatCurrency(Number.NaN, 'USD')).toBe('$0.00');
  });
});
