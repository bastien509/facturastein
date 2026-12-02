import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  SYNTHETIC_BUYER_RNC,
  SYNTHETIC_CEDULA,
  SYNTHETIC_ISSUER_RNC,
  checkId,
  cedulaCheckDigit,
  formatId,
  isValidCedula,
  isValidRnc,
  makeCedula,
  makeRnc,
  normalizeId,
  rncCheckDigit,
} from "../src";
import { cedulaArb, rncArb, runs } from "./helpers";

const RNC_W = [7, 9, 8, 6, 5, 4, 3, 2];

/** Independent reference: the remainder r of the weighted sum, and the two-to-one digit mapping. */
const remainder = (first8: string) => RNC_W.reduce((a, w, i) => a + w * Number(first8[i]), 0) % 11;
const dvOf = (r: number) => ({ 0: 2, 1: 1 } as Record<number, number>)[r] ?? 11 - r; // DGII: r=0 -> 2, r=1 -> 1, else 11 - r

describe("RNC and cédula validators (synthetic IDs only)", () => {
  it("known valid and invalid examples", () => {
    expect(isValidRnc(SYNTHETIC_ISSUER_RNC)).toBe(true);
    expect(isValidRnc(SYNTHETIC_BUYER_RNC)).toBe(true);
    expect(isValidCedula(SYNTHETIC_CEDULA)).toBe(true);
    expect(SYNTHETIC_ISSUER_RNC).toBe("999000012");
    expect(isValidRnc("999000013")).toBe(false);
    expect(isValidRnc("99900001")).toBe(false); // 8 digits
    expect(isValidRnc("99900001a")).toBe(false);
    expect(isValidCedula("99900000031")).toBe(false);
  });

  it("normalizes and formats", () => {
    expect(normalizeId("9-99-00001-2")).toBe("999000012");
    expect(normalizeId(" 999 000012 ")).toBe("999000012");
    expect(formatId("999000012")).toBe("9-99-00001-2");
    expect(formatId(SYNTHETIC_CEDULA)).toBe(`${SYNTHETIC_CEDULA.slice(0, 3)}-${SYNTHETIC_CEDULA.slice(3, 10)}-${SYNTHETIC_CEDULA[10]}`);
    expect(formatId("12345")).toBe("12345");
  });

  it("checkId classifies and explains", () => {
    expect(checkId("9-99-00001-2")).toMatchObject({ kind: "rnc", checkDigitValid: true, normalized: "999000012" });
    expect(checkId("999000013")).toMatchObject({ kind: "rnc", checkDigitValid: false });
    expect(checkId(SYNTHETIC_CEDULA)).toMatchObject({ kind: "cedula", checkDigitValid: true });
    expect(checkId("123")).toMatchObject({ kind: "invalid", checkDigitValid: false });
    expect(checkId("abc")).toMatchObject({ kind: "invalid" });
  });

  it("property: every generated RNC and cédula is accepted", () => {
    fc.assert(fc.property(rncArb, (id) => isValidRnc(id) && checkId(id).kind === "rnc"), { numRuns: runs(2000) });
    fc.assert(fc.property(cedulaArb, (id) => isValidCedula(id) && checkId(id).kind === "cedula"), { numRuns: runs(2000) });
  });

  it("property: cédula (Luhn) rejects EVERY single-digit change", () => {
    fc.assert(
      fc.property(cedulaArb, (id) => {
        for (let i = 0; i < 11; i++) {
          for (let d = 0; d <= 9; d++) {
            if (String(d) === id[i]) continue;
            const changed = id.slice(0, i) + d + id.slice(i + 1);
            if (isValidCedula(changed)) return false;
          }
        }
        return true;
      }),
      { numRuns: runs(1000) },
    );
  });

  it("property: RNC rejects every change of the check digit", () => {
    fc.assert(
      fc.property(rncArb, (id) => {
        for (let d = 0; d <= 9; d++) {
          if (String(d) === id[8]) continue;
          if (isValidRnc(id.slice(0, 8) + d)) return false;
        }
        return true;
      }),
      { numRuns: runs(1000) },
    );
  });

  it("property (amended invariant): a single-digit change in positions 1-8 is rejected IFF the check digit changes", () => {
    fc.assert(
      fc.property(rncArb, (id) => {
        const first8 = id.slice(0, 8);
        const r = remainder(first8);
        for (let i = 0; i < 8; i++) {
          for (let d = 0; d <= 9; d++) {
            if (String(d) === id[i]) continue;
            const changed = id.slice(0, i) + d + id.slice(i + 1);
            // Algebra, not a call to the validator: r' = r + w_i * (d - old) mod 11
            const r2 = (((r + RNC_W[i]! * (d - Number(id[i]))) % 11) + 11) % 11;
            const shouldAccept = dvOf(r2) === Number(id[8]);
            if (isValidRnc(changed) !== shouldAccept) return false;
          }
        }
        return true;
      }),
      { numRuns: runs(1000) },
    );
  });

  it("documents WHY: the RNC check digit map is not one-to-one (r=0 and r=9, r=1 and r=10 collide)", () => {
    const digits = Array.from({ length: 11 }, (_, r) => dvOf(r));
    expect(digits).toEqual([2, 1, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    // our implementation agrees with the table for every remainder
    for (let r = 0; r <= 10; r++) {
      // find 8 digits with remainder r by brute force over the last digit's contribution
      let found: string | undefined;
      for (let n = 0; n < 5000 && found === undefined; n++) {
        const s = String(n).padStart(8, "0");
        if (remainder(s) === r) found = s;
      }
      expect(found).toBeDefined();
      expect(rncCheckDigit(found!)).toBe(dvOf(r));
    }
  });

  it("measured: some single-digit RNC changes in positions 1-8 stay valid (this is why we say 'detects most typing errors')", () => {
    let slipped = 0;
    let total = 0;
    for (let n = 0; n < 300; n++) {
      const id = makeRnc(String(n * 337_123 + 10_000_001).padStart(8, "0").slice(0, 8));
      for (let i = 0; i < 8; i++) {
        for (let d = 0; d <= 9; d++) {
          if (String(d) === id[i]) continue;
          total++;
          if (isValidRnc(id.slice(0, i) + d + id.slice(i + 1))) slipped++;
        }
      }
    }
    expect(slipped).toBeGreaterThan(0);
    expect(slipped / total).toBeLessThan(0.06);
  });

  it("builders agree with validators", () => {
    expect(isValidRnc(makeRnc("12345678"))).toBe(true);
    expect(isValidCedula(makeCedula("1234567890"))).toBe(true);
    expect(cedulaCheckDigit("1234567890")).toBeGreaterThanOrEqual(0);
  });
});
