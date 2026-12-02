/**
 * Money and decimal helpers. No floating point anywhere (tech.md).
 *
 * Representation:
 *  - quantities: decimal string, at most 2 decimals  -> scaled by 100 as bigint
 *  - unit prices: decimal string, at most 4 decimals -> scaled by 10_000 as bigint
 *  - amounts: bigint cents
 *
 * Rounding (docs/research.md 2.6, DGII Informe Técnico section 13): half up on the third decimal.
 * It is applied in exactly three places, all in this file's callers' contract:
 *   1. MontoItem  = round(quantity x unitPrice)      -> cents
 *   2. taxable base when prices include ITBIS         -> cents
 *   3. TotalITBISn = round(base x rate)               -> cents
 */

const DECIMAL = /^(0|[1-9][0-9]*)(\.[0-9]+)?$/;

export function isDecimalString(s: string, maxDecimals: number): boolean {
  const m = DECIMAL.exec(s);
  if (!m) return false;
  const frac = m[2] ? m[2].length - 1 : 0;
  return frac <= maxDecimals;
}

/** "12.5" with scale 100 -> 1250n. Throws on anything that is not a plain non-negative decimal. */
export function scaleDecimal(s: string, decimals: number): bigint {
  const m = DECIMAL.exec(s);
  if (!m) throw new RangeError(`invalid decimal: ${JSON.stringify(s)}`);
  const frac = m[2] ? m[2].slice(1) : "";
  if (frac.length > decimals) throw new RangeError(`too many decimals: ${s}`);
  return BigInt(m[1]! + frac.padEnd(decimals, "0"));
}

/** Canonical decimal string: no leading zeros, no trailing zeros after the point, no trailing point. */
export function canonicalDecimal(s: string): string {
  const m = DECIMAL.exec(s);
  if (!m) throw new RangeError(`invalid decimal: ${JSON.stringify(s)}`);
  const frac = (m[2] ? m[2].slice(1) : "").replace(/0+$/, "");
  return frac ? `${m[1]}.${frac}` : m[1]!;
}

/** Round half up for non-negative n and positive d. */
export function divRoundHalfUp(n: bigint, d: bigint): bigint {
  if (n < 0n || d <= 0n) throw new RangeError("divRoundHalfUp expects n >= 0 and d > 0");
  return (2n * n + d) / (2n * d);
}

/** MontoItem in cents: quantity (x100) times unit price (x10_000) is in millionths of a peso. */
export function lineAmountCents(quantity: string, unitPrice: string): bigint {
  const q = scaleDecimal(quantity, 2);
  const p = scaleDecimal(unitPrice, 4);
  return divRoundHalfUp(q * p, 10_000n);
}

/** round(base x ratePercent / 100) in cents. */
export function percentOf(baseCents: bigint, ratePercent: number): bigint {
  return divRoundHalfUp(baseCents * BigInt(ratePercent), 100n);
}

/** Base of an ITBIS-inclusive amount: round(total / (1 + rate)). */
export function removeItbis(inclusiveCents: bigint, ratePercent: number): bigint {
  return divRoundHalfUp(inclusiveCents * 100n, 100n + BigInt(ratePercent));
}

/** 12345n -> "123.45". Always two decimals, no thousands separator (XSD money format). */
export function formatCents(c: bigint): string {
  if (c < 0n) throw new RangeError("negative amounts are not used in e-CF totals");
  const s = c.toString().padStart(3, "0");
  return `${s.slice(0, -2)}.${s.slice(-2)}`;
}

/** 123456n -> "1,234.56" for tickets. */
export function formatCentsDisplay(c: bigint): string {
  const [int, dec] = formatCents(c).split(".") as [string, string];
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${dec}`;
}

/** Largest amount the XSD allows: 16 integer digits and 2 decimals. */
export const MAX_CENTS = 10n ** 18n - 1n;

/** "1200" -> "1,200.00"; "0.1234" -> "0.1234". At least two decimals, no floating point. */
export function formatPriceDisplay(canonical: string): string {
  const [int = "0", frac = ""] = canonical.split(".");
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${frac.padEnd(2, "0")}`;
}
