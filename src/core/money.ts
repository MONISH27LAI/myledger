/**
 * Money is always held as a whole number of minor units (paise, cents), never
 * as a decimal. 0.1 + 0.2 is not 0.3 in floating point; 10 + 20 is always 30.
 */

export const MAX_MINOR = 1e14;

const decimalsCache = new Map<string, number>();

/** How many decimal places a currency uses: 2 for INR, 0 for JPY, 3 for KWD. */
export function currencyDecimals(currency: string): number {
  let decimals = decimalsCache.get(currency);
  if (decimals === undefined) {
    decimals =
      new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
        .maximumFractionDigits ?? 2;
    decimalsCache.set(currency, decimals);
  }
  return decimals;
}

export function isCurrency(code: unknown): code is string {
  if (typeof code !== "string" || !/^[A-Z]{3}$/.test(code)) return false;
  try {
    currencyDecimals(code);
    return true;
  } catch {
    return false;
  }
}

function localeDecimalSeparator(locale?: string): "." | "," {
  const part = new Intl.NumberFormat(locale)
    .formatToParts(1.5)
    .find((p) => p.type === "decimal")?.value;
  return part === "," ? "," : ".";
}

/**
 * Reads what a person typed into minor units, or null when it is not a clear
 * amount. Both "1,234.50" and "1.234,50" work. A lone separator before exactly
 * three digits ("1,234") is a thousands separator unless the locale uses it for
 * decimals, in which case it is refused rather than guessed.
 */
export function parseAmount(text: string, currency: string, locale?: string): number | null {
  const decimals = currencyDecimals(currency);
  const s = text.trim().replace(/[\s\u00a0\u202f'’]/g, "");
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const lastSep = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  let whole = s;
  let fraction = "";

  if (lastSep >= 0) {
    const sep = s[lastSep]!;
    const other = sep === "." ? "," : ".";
    const count = s.split(sep).length - 1;
    const after = s.slice(lastSep + 1);
    const mixed = s.includes(other);

    let isDecimal: boolean;
    if (mixed) {
      if (count > 1) return null;
      isDecimal = true;
    } else if (count > 1) {
      isDecimal = false;
    } else if (after.length === 3) {
      const isLocaleDecimal = sep === localeDecimalSeparator(locale);
      if (isLocaleDecimal && decimals !== 3) return null;
      isDecimal = isLocaleDecimal;
    } else {
      isDecimal = true;
    }

    if (isDecimal) {
      whole = s.slice(0, lastSep);
      fraction = after;
      if (fraction.length > decimals) return null;
      if (mixed && !isGrouped(whole, other)) return null;
      whole = whole.replaceAll(other, "");
    } else {
      if (!isGrouped(s, sep)) return null;
      whole = s.replaceAll(sep, "");
    }
  }

  const minor = Number((whole || "0") + fraction.padEnd(decimals, "0"));
  return Number.isSafeInteger(minor) && minor <= MAX_MINOR ? minor : null;
}

/** Accepts 1,234,567 and the Indian 12,34,567. */
function isGrouped(s: string, sep: string): boolean {
  const groups = s.split(sep);
  const first = groups[0]!;
  const last = groups[groups.length - 1]!;
  return (
    groups.length > 1 &&
    /^\d{1,3}$/.test(first) &&
    last.length === 3 &&
    groups.slice(1, -1).every((g) => g.length === 2 || g.length === 3)
  );
}

const formatters = new Map<string, Intl.NumberFormat>();

export function formatMoney(minor: number, currency: string, locale?: string): string {
  const id = `${locale}/${currency}`;
  let formatter = formatters.get(id);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, { style: "currency", currency });
    formatters.set(id, formatter);
  }
  return formatter.format(minor / 10 ** currencyDecimals(currency));
}

/** Short form for chart axes: 12K, 1.5L or 4M, depending on the locale. */
export function formatCompact(minor: number, currency: string, locale?: string): string {
  const value = minor / 10 ** currencyDecimals(currency);
  return new Intl.NumberFormat(locale, {
    notation: Math.abs(value) >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: Math.abs(value) >= 10_000 ? 1 : 2,
  }).format(value);
}

/** Plain digits for spreadsheets and for filling in a form: 1234.50 */
export function toPlainDecimal(minor: number, currency: string): string {
  return (minor / 10 ** currencyDecimals(currency)).toFixed(currencyDecimals(currency));
}

const REGION_CURRENCY: Record<string, string> = {
  IN: "INR", US: "USD", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", SG: "SGD", MY: "MYR",
  AE: "AED", SA: "SAR", QA: "QAR", KW: "KWD", OM: "OMR", BH: "BHD", PK: "PKR", BD: "BDT",
  LK: "LKR", NP: "NPR", BT: "BTN", MM: "MMK", TH: "THB", VN: "VND", ID: "IDR", PH: "PHP",
  JP: "JPY", KR: "KRW", CN: "CNY", HK: "HKD", TW: "TWD", CH: "CHF", SE: "SEK", NO: "NOK",
  DK: "DKK", PL: "PLN", CZ: "CZK", HU: "HUF", RO: "RON", TR: "TRY", IL: "ILS", EG: "EGP",
  ZA: "ZAR", NG: "NGN", KE: "KES", GH: "GHS", BR: "BRL", MX: "MXN", AR: "ARS", CL: "CLP",
  CO: "COP", DE: "EUR", FR: "EUR", ES: "EUR", IT: "EUR", NL: "EUR", BE: "EUR", AT: "EUR",
  IE: "EUR", PT: "EUR", GR: "EUR", FI: "EUR", BG: "EUR", HR: "EUR",
};

/** A sensible starting currency from the phone's region. The person can change it. */
export function guessCurrency(locale: string): string {
  const region = locale.split("-").find((part) => /^[A-Z]{2}$/.test(part));
  return (region && REGION_CURRENCY[region]) || "USD";
}

export function currencyList(): string[] {
  const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
  return supported ? supported("currency") : [...new Set(Object.values(REGION_CURRENCY))].sort();
}
