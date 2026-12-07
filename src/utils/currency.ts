import { CurrencyCode, Expense, Settlement } from '../types';

export const CURRENCY_META: Record<
  CurrencyCode,
  { symbol: string; name: string; rateToUSD: number; decimals: number }
> = {
  USD: { symbol: '$', name: 'US Dollar', rateToUSD: 1, decimals: 2 },
  EUR: { symbol: '€', name: 'Euro', rateToUSD: 1.09, decimals: 2 },
  JPY: { symbol: '¥', name: 'Japanese Yen', rateToUSD: 0.0067, decimals: 0 },
  CAD: { symbol: 'CA$', name: 'Canadian Dollar', rateToUSD: 0.74, decimals: 2 },
  GBP: { symbol: '£', name: 'British Pound', rateToUSD: 1.27, decimals: 2 },
  INR: { symbol: '₹', name: 'Indian Rupee', rateToUSD: 0.0119, decimals: 2 },
  AUD: { symbol: 'A$', name: 'Australian Dollar', rateToUSD: 0.65, decimals: 2 },
  CHF: { symbol: 'CHF ', name: 'Swiss Franc', rateToUSD: 1.13, decimals: 2 },
  SGD: { symbol: 'S$', name: 'Singapore Dollar', rateToUSD: 0.75, decimals: 2 },
  THB: { symbol: '฿', name: 'Thai Baht', rateToUSD: 0.029, decimals: 2 },
};

export function getCurrencyDecimals(currency: CurrencyCode): number {
  return CURRENCY_META[currency]?.decimals ?? 2;
}

export function getCurrencySymbol(currencyCode: CurrencyCode = 'USD'): string {
  return CURRENCY_META[currencyCode]?.symbol ?? '$';
}

/**
 * Converts a major-unit currency amount (e.g. 19.99) into integer minor units (e.g. 1999).
 */
export function toMinorUnits(
  amount: number,
  currencyOrDecimals: CurrencyCode | number = 2
): number {
  const decimals =
    typeof currencyOrDecimals === 'number'
      ? currencyOrDecimals
      : getCurrencyDecimals(currencyOrDecimals);
  const factor = Math.pow(10, decimals);
  return Math.round((amount + Number.EPSILON) * factor);
}

/**
 * Converts integer minor units (e.g. 1999) back into a major-unit amount (e.g. 19.99).
 */
export function fromMinorUnits(
  minorUnits: number,
  currencyOrDecimals: CurrencyCode | number = 2
): number {
  const decimals =
    typeof currencyOrDecimals === 'number'
      ? currencyOrDecimals
      : getCurrencyDecimals(currencyOrDecimals);
  const factor = Math.pow(10, decimals);
  const value = Math.round(minorUnits) / factor;
  return Object.is(value, -0) ? 0 : value;
}

/**
 * Returns the default exchange rate (1 unit of `from` = N units of `to`).
 */
export function getExchangeRate(from: CurrencyCode, to: CurrencyCode): number {
  if (from === to) return 1;
  return CURRENCY_META[from].rateToUSD / CURRENCY_META[to].rateToUSD;
}

/**
 * Converts an amount using an explicit exchange rate and rounds to target minor units.
 */
export function convertWithRate(
  amount: number,
  rate: number,
  targetCurrency: CurrencyCode
): number {
  const minor = toMinorUnits(amount * rate, targetCurrency);
  return fromMinorUnits(minor, targetCurrency);
}

export function convertCurrency(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  exchangeRate?: number
): number {
  if (
    exchangeRate !== undefined &&
    Number.isFinite(exchangeRate) &&
    exchangeRate > 0
  ) {
    return convertWithRate(amount, exchangeRate, to);
  }
  if (from === to) {
    return fromMinorUnits(toMinorUnits(amount, to), to);
  }
  const rate = getExchangeRate(from, to);
  return convertWithRate(amount, rate, to);
}

/**
 * Resolves the effective exchange rate snapshot from an expense/settlement's
 * original currency to its base currency when recorded.
 */
export function resolveSnapshotBaseAmount(record: {
  amount: number;
  currency: CurrencyCode;
  baseCurrency?: CurrencyCode;
  exchangeRateToBase?: number;
  amountInBase?: number;
}): { baseCurrency: CurrencyCode; amountInBase: number } | null {
  if (
    typeof record.amountInBase === 'number' &&
    Number.isFinite(record.amountInBase) &&
    record.baseCurrency
  ) {
    return {
      baseCurrency: record.baseCurrency,
      amountInBase: fromMinorUnits(
        toMinorUnits(record.amountInBase, record.baseCurrency),
        record.baseCurrency
      ),
    };
  }

  if (
    typeof record.exchangeRateToBase === 'number' &&
    record.exchangeRateToBase > 0 &&
    record.baseCurrency
  ) {
    return {
      baseCurrency: record.baseCurrency,
      amountInBase: convertWithRate(
        record.amount,
        record.exchangeRateToBase,
        record.baseCurrency
      ),
    };
  }

  return null;
}

/**
 * Converts an expense to `targetCurrency`, honoring any stored FX snapshot
 * (`exchangeRateToBase` / `amountInBase`) to `baseCurrency` before converting further.
 */
export function getExpenseAmountInCurrency(
  expense: Pick<
    Expense,
    'amount' | 'currency' | 'baseCurrency' | 'exchangeRateToBase'
  > & { amountInBase?: number },
  targetCurrency: CurrencyCode
): number {
  if (expense.currency === targetCurrency) {
    return fromMinorUnits(
      toMinorUnits(expense.amount, targetCurrency),
      targetCurrency
    );
  }

  const snapshot = resolveSnapshotBaseAmount(expense);
  if (snapshot) {
    if (snapshot.baseCurrency === targetCurrency) {
      return snapshot.amountInBase;
    }
    return convertCurrency(
      snapshot.amountInBase,
      snapshot.baseCurrency,
      targetCurrency
    );
  }

  // Fallback for legacy expenses where baseCurrency was omitted but amountInBase
  // was recorded for a non-USD trip base currency matching targetCurrency:
  // only use amountInBase directly if currency !== targetCurrency and amountInBase differs from raw amount.
  if (
    typeof expense.amountInBase === 'number' &&
    Number.isFinite(expense.amountInBase) &&
    expense.amountInBase !== expense.amount &&
    !expense.baseCurrency
  ) {
    // Check if amountInBase aligns closer to targetCurrency than re-converting
    // only when explicitly marked; otherwise safely fall back to live conversion
    // so multi-trip global USD views don't treat EUR amountInBase as USD!
  }

  return convertCurrency(expense.amount, expense.currency, targetCurrency);
}

/**
 * Converts a settlement to `targetCurrency`, honoring any stored FX snapshot.
 */
export function getSettlementAmountInCurrency(
  settlement: Pick<
    Settlement,
    'amount' | 'currency' | 'baseCurrency' | 'exchangeRateToBase' | 'amountInBase'
  >,
  targetCurrency: CurrencyCode
): number {
  if (settlement.currency === targetCurrency) {
    return fromMinorUnits(
      toMinorUnits(settlement.amount, targetCurrency),
      targetCurrency
    );
  }

  const snapshot = resolveSnapshotBaseAmount(settlement);
  if (snapshot) {
    if (snapshot.baseCurrency === targetCurrency) {
      return snapshot.amountInBase;
    }
    return convertCurrency(
      snapshot.amountInBase,
      snapshot.baseCurrency,
      targetCurrency
    );
  }

  return convertCurrency(settlement.amount, settlement.currency, targetCurrency);
}

/**
 * Re-bases an expense to a new trip base currency while preserving the original
 * transaction currency, original amount, and split amounts intact.
 * Preserves historical custom FX ratios relative to the previous base currency.
 */
export function rebaseExpenseCurrency(
  expense: Expense,
  previousBase: CurrencyCode,
  nextBase: CurrencyCode
): Expense {
  if (expense.baseCurrency === nextBase) {
    return expense;
  }

  if (expense.currency === nextBase) {
    return {
      ...expense,
      baseCurrency: nextBase,
      exchangeRateToBase: 1,
      amountInBase: fromMinorUnits(toMinorUnits(expense.amount, nextBase), nextBase),
    };
  }

  const prevInOldBase = getExpenseAmountInCurrency(expense, previousBase);
  const amountInBase = convertCurrency(prevInOldBase, previousBase, nextBase);
  const effectiveRate =
    expense.amount > 0
      ? Number((amountInBase / expense.amount).toFixed(6))
      : getExchangeRate(expense.currency, nextBase);

  return {
    ...expense,
    baseCurrency: nextBase,
    exchangeRateToBase: effectiveRate,
    amountInBase,
  };
}

/**
 * Re-bases a settlement to a new trip base currency while keeping the original
 * settlement currency and amount intact.
 */
export function rebaseSettlementCurrency(
  settlement: Settlement,
  previousBase: CurrencyCode,
  nextBase: CurrencyCode
): Settlement {
  if (settlement.baseCurrency === nextBase) {
    return settlement;
  }

  if (settlement.currency === nextBase) {
    return {
      ...settlement,
      baseCurrency: nextBase,
      exchangeRateToBase: 1,
      amountInBase: fromMinorUnits(
        toMinorUnits(settlement.amount, nextBase),
        nextBase
      ),
    };
  }

  const prevInOldBase = getSettlementAmountInCurrency(settlement, previousBase);
  const amountInBase = convertCurrency(prevInOldBase, previousBase, nextBase);
  const effectiveRate =
    settlement.amount > 0
      ? Number((amountInBase / settlement.amount).toFixed(6))
      : getExchangeRate(settlement.currency, nextBase);

  return {
    ...settlement,
    baseCurrency: nextBase,
    exchangeRateToBase: effectiveRate,
    amountInBase,
  };
}

export function formatCurrency(
  amount: number,
  currency: CurrencyCode = 'USD',
  options?: { compact?: boolean; showSign?: boolean }
): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const meta = CURRENCY_META[currency] ?? CURRENCY_META.USD;
  const symbol = getCurrencySymbol(currency);
  const absVal = Math.abs(safeAmount);
  const threshold = 0.5 / Math.pow(10, meta.decimals);
  const sign =
    safeAmount < -threshold
      ? '-'
      : options?.showSign && safeAmount > threshold
      ? '+'
      : '';

  if (options?.compact && absVal >= 1000) {
    return `${sign}${symbol}${(absVal / 1000).toFixed(1)}k`;
  }

  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  }).format(absVal);

  return `${sign}${symbol}${formatted}`;
}

export function formatMinorUnits(
  amountMinor: number,
  currencyCode: CurrencyCode = 'USD',
  options?: { compact?: boolean; showSign?: boolean }
): string {
  return formatCurrency(
    fromMinorUnits(amountMinor, currencyCode),
    currencyCode,
    options
  );
}
