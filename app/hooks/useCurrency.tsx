import { useCallback, useMemo } from 'react';

/**
 * Returns a function formatting an amount of YNAB milliunits (1/1000 of the
 * currency unit) as currency. Amounts are bigint (or a safe-integer number)
 * and are converted to an exact decimal string for `Intl.NumberFormat`, so
 * large balances never lose precision.
 */
export function useCurrency(isoCode: string) {
  const formatter = useMemo(
    () =>
      new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: isoCode,
      }),
    [isoCode],
  );

  return useCallback(
    (milliunits: bigint | number) =>
      // format() accepts exact decimal strings (ES2023), but tsconfig's
      // ES2022 lib only declares number | bigint
      formatter.format(
        milliunitsToDecimalString(milliunits) as unknown as number,
      ),
    [formatter],
  );
}

/** 1234567n → "1234.567", -5n → "-0.005" */
export function milliunitsToDecimalString(milliunits: bigint | number): string {
  const value = BigInt(milliunits);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / 1000n;
  const fraction = (abs % 1000n).toString().padStart(3, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}
