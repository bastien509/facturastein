import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  canonicalDecimal,
  divRoundHalfUp,
  formatCents,
  formatCentsDisplay,
  formatPriceDisplay,
  isDecimalString,
  lineAmountCents,
  percentOf,
  removeItbis,
  scaleDecimal,
} from "../src";
import { runs } from "./helpers";

describe("money: rounding (DGII Informe Técnico section 13, half up on the third decimal)", () => {
  it("matches the two examples in the DGII document", () => {
    expect(formatCents(lineAmountCents("1", "750.5212"))).toBe("750.52");
    expect(formatCents(lineAmountCents("1", "750.5276"))).toBe("750.53");
  });

  it("rounds exact halves up", () => {
    expect(lineAmountCents("1", "0.005")).toBe(1n); // 0.5 cent -> 1 cent
    expect(lineAmountCents("1", "0.0049")).toBe(0n);
    expect(percentOf(25n, 18)).toBe(5n); // 4.5 -> 5
    expect(percentOf(11n, 18)).toBe(2n); // 1.98 -> 2
    expect(divRoundHalfUp(5n, 10n)).toBe(1n);
    expect(divRoundHalfUp(4n, 10n)).toBe(0n);
  });

  it("has no floating-point drift where 0.1 + 0.2 would", () => {
    expect(lineAmountCents("3", "0.1")).toBe(30n);
    expect(formatCents(lineAmountCents("0.1", "0.2"))).toBe("0.02");
    expect(lineAmountCents("1.15", "1.15")).toBe(132n); // 1.3225 -> 1.32, JS float: 1.3224999...
    expect(lineAmountCents("1.15", "1.1500")).toBe(132n);
    expect(lineAmountCents("19.99", "3")).toBe(5997n);
  });

  it("removes ITBIS from an inclusive amount", () => {
    expect(removeItbis(47200n, 18)).toBe(40000n);
    expect(removeItbis(10000n, 16)).toBe(8621n); // 86.2069 -> 86.21
  });

  it("formats amounts", () => {
    expect(formatCents(5n)).toBe("0.05");
    expect(formatCents(0n)).toBe("0.00");
    expect(formatCents(123456789n)).toBe("1234567.89");
    expect(formatCentsDisplay(123456789n)).toBe("1,234,567.89");
    expect(formatPriceDisplay("1200")).toBe("1,200.00");
    expect(formatPriceDisplay("0.1234")).toBe("0.1234");
    expect(() => formatCents(-1n)).toThrow();
  });

  it("parses only plain decimals", () => {
    for (const bad of ["", "-1", "1e3", "1,5", ".5", "5.", "01", "NaN", " 1", "1.234"]) {
      expect(isDecimalString(bad, 2)).toBe(false);
    }
    expect(scaleDecimal("12.5", 2)).toBe(1250n);
    expect(canonicalDecimal("12.500")).toBe("12.5");
    expect(canonicalDecimal("12.000")).toBe("12");
    expect(() => scaleDecimal("1.234", 2)).toThrow();
  });

  it("property: the line amount equals the exact rational value rounded half up", () => {
    const dec = (intMax: number, dp: number) =>
      fc.tuple(fc.integer({ min: 0, max: intMax }), fc.integer({ min: 0, max: 10 ** dp - 1 })).map(([i, f]) => `${i}.${String(f).padStart(dp, "0")}`);
    fc.assert(
      fc.property(dec(100000, 2), dec(10_000_000, 4), (q, p) => {
        const qs = BigInt(q.replace(".", ""));
        const ps = BigInt(p.replace(".", ""));
        const millionths = qs * ps; // exact, in 1e-6 pesos
        const expected = (millionths + 5000n) / 10000n; // a second, separate way to write half-up
        expect(lineAmountCents(q, p)).toBe(expected);
      }),
      { numRuns: runs(2000) },
    );
  });
});
