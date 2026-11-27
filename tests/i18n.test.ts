import { describe, expect, it } from "vitest";
import en from "../src/i18n/en.json";
import ar from "../src/i18n/ar.json";
import { createI18n, interpolate, isRtl, messageKeys } from "../src/i18n/index.ts";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("i18n catalogues", () => {
  it("have identical keys in English and Arabic", () => {
    expect(messageKeys("ar")).toEqual(messageKeys("en"));
  });

  it("have no empty strings", () => {
    for (const [key, value] of [...Object.entries(en), ...Object.entries(ar)]) {
      expect(value.trim(), key).not.toBe("");
    }
  });

  it("use the same placeholders in both languages", () => {
    const arMessages = ar as Record<string, string>;
    for (const [key, value] of Object.entries(en)) {
      expect(placeholders(arMessages[key] ?? ""), key).toEqual(placeholders(value));
    }
  });

  it("contain Arabic script in every Arabic string that is not a proper noun", () => {
    const arabic = /[؀-ۿ]/;
    const exempt = new Set(["lang.switch"]);
    for (const [key, value] of Object.entries(ar)) {
      if (!exempt.has(key)) expect(arabic.test(value), key).toBe(true);
    }
  });
});

describe("i18n runtime", () => {
  it("interpolates parameters and leaves unknown ones", () => {
    expect(interpolate("{a} and {b}", { a: 1 })).toBe("1 and {b}");
  });

  it("formats numbers per locale and keeps Gregorian years in Arabic", () => {
    const enI = createI18n("en");
    const arI = createI18n("ar");
    expect(enI.number(1234.56, 1)).toBe("1,234.6");
    expect(arI.number(1234.56, 1)).not.toBe("1,234.6");
    expect(enI.year(2025)).toBe("2025");
    expect(arI.year(2025)).toMatch(/^[٠-٩0-9]{4}$/);
    expect(arI.date(new Date(Date.UTC(2026, 5, 21)), { year: "numeric", timeZone: "UTC" })).toMatch(/[٢2][٠0][٢2][٦6]/);
  });

  it("marks Arabic as right-to-left", () => {
    expect(isRtl("ar")).toBe(true);
    expect(isRtl("en")).toBe(false);
  });

  it("falls back to the key for unknown dynamic keys", () => {
    expect(createI18n("en").tk("no.such.key")).toBe("no.such.key");
  });
});
