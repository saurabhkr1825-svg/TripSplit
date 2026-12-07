import { describe, expect, it } from 'vitest';
import {
  CURRENCY_META,
  convertCurrency,
  convertWithRate,
  formatCurrency,
  fromMinorUnits,
  getCurrencyDecimals,
  getExchangeRate,
  getExpenseAmountInCurrency,
  getSettlementAmountInCurrency,
  toMinorUnits,
} from '../currency';
import { CurrencyCode } from '../../types';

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

  it('formats INR and zero-decimal currencies properly', () => {
    expect(formatCurrency(125000, 'INR')).toBe('₹1,25,000.00');
    expect(formatCurrency(-0.4, 'JPY')).toBe('¥0');
    expect(formatCurrency(45.5, 'USD', { showSign: true })).toBe('+$45.50');
    expect(formatCurrency(-45.5, 'EUR', { showSign: true })).toBe('-€45.50');
  });

  it('converts currencies including INR via USD pivot in target minor units', () => {
    const inrToUsd = convertCurrency(1000, 'INR', 'USD');
    expect(inrToUsd).toBe(11.9);

    const usdToJpy = convertCurrency(10, 'USD', 'JPY');
    expect(Number.isInteger(usdToJpy)).toBe(true);
    expect(usdToJpy).toBe(Math.round(10 / CURRENCY_META.JPY.rateToUSD));

    expect(convertCurrency(100, 'INR', 'INR')).toBe(100);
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
});
