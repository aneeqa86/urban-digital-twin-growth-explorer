import en from "./en.json";
import ar from "./ar.json";
import type { Locale } from "../state/urlState.ts";

export type MessageKey = keyof typeof en;
type Messages = Record<MessageKey, string>;

const catalogues: Record<Locale, Messages> = { en, ar: ar as Messages };

/** Intl locale tags. Arabic uses the Gregorian calendar so land-cover years read as years. */
export const INTL_LOCALE: Record<Locale, string> = { en: "en-GB", ar: "ar-SA-u-ca-gregory" };

export function isRtl(locale: Locale): boolean {
  return locale === "ar";
}

export function interpolate(template: string, params: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match));
}

export interface I18n {
  locale: Locale;
  t(key: MessageKey, params?: Record<string, string | number>): string;
  /** Translates a key that comes from data (e.g. compliance reasons); falls back to the key. */
  tk(key: string, params?: Record<string, string | number>): string;
  number(value: number, digits?: number): string;
  year(value: number): string;
  date(value: Date, options?: Intl.DateTimeFormatOptions): string;
  percent(value: number, digits?: number): string;
}

export function createI18n(locale: Locale): I18n {
  const messages = catalogues[locale];
  const tag = INTL_LOCALE[locale];
  const numberFormats = new Map<number, Intl.NumberFormat>();
  const numberFormat = (digits: number) => {
    let f = numberFormats.get(digits);
    if (!f) {
      f = new Intl.NumberFormat(tag, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
      numberFormats.set(digits, f);
    }
    return f;
  };
  const yearFormat = new Intl.NumberFormat(tag, { useGrouping: false });
  const formatParams = (params?: Record<string, string | number>) =>
    params
      ? Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === "number" ? numberFormat(2).format(v) : v]))
      : params;
  return {
    locale,
    t: (key, params) => interpolate(messages[key] ?? en[key] ?? key, formatParams(params)),
    tk: (key, params) => interpolate((messages as Record<string, string>)[key] ?? key, formatParams(params)),
    number: (value, digits = 1) => numberFormat(digits).format(value),
    year: (value) => yearFormat.format(value),
    date: (value, options = { dateStyle: "medium" }) => new Intl.DateTimeFormat(tag, options).format(value),
    percent: (value, digits = 1) =>
      new Intl.NumberFormat(tag, { style: "percent", maximumFractionDigits: digits }).format(value / 100),
  };
}

export function messageKeys(locale: Locale): string[] {
  return Object.keys(catalogues[locale]).sort();
}
