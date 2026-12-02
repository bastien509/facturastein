import { INDICADOR_FACTURACION, RATE_GROUPS, RATE_PERCENT, type Invoice, type RateGroup } from "./invoice";
import { lineAmountCents, percentOf, removeItbis } from "./money";

export interface LineAmount {
  numeroLinea: number;
  /** MontoItem in cents: round(quantity x unitPrice). */
  amountCents: bigint;
  rate: RateGroup;
}

export interface GroupTotals {
  rate: RateGroup;
  lineCount: number;
  /** Sum of MontoItem for the group, as written on the lines. */
  sumLinesCents: bigint;
  /** MontoGravadoIn (taxed groups) or MontoExento (EXENTO). */
  baseCents: bigint;
  /** TotalITBISn. Zero for ITBIS0 and EXENTO. */
  itbisCents: bigint;
}

export interface Totals {
  lines: LineAmount[];
  groups: Record<RateGroup, GroupTotals>;
  /** MontoGravadoTotal: sum of the taxed bases (18%, 16%, 0%). */
  montoGravadoTotal: bigint;
  montoExento: bigint;
  totalItbis: bigint;
  /** MontoTotal = MontoGravadoTotal + MontoExento + TotalITBIS. */
  montoTotal: bigint;
  /**
   * Only meaningful when prices include ITBIS: sum of line amounts minus MontoTotal.
   * DGII's formula divides each group by (1 + rate) and multiplies back, so this can be a few cents.
   */
  inclusiveDriftCents: bigint;
}

/**
 * The only place where invoice totals are computed (Contador recomputes with its own copy in Step 3).
 * Formulas: docs/research.md 2.5, rounding: 2.6.
 */
export function computeTotals(inv: Pick<Invoice, "lines" | "pricesIncludeItbis">): Totals {
  const lines: LineAmount[] = inv.lines.map((l, i) => ({
    numeroLinea: i + 1,
    amountCents: lineAmountCents(l.quantity, l.unitPrice),
    rate: l.rate,
  }));

  const groups = {} as Record<RateGroup, GroupTotals>;
  for (const rate of RATE_GROUPS) {
    const inGroup = lines.filter((l) => l.rate === rate);
    const sum = inGroup.reduce((a, l) => a + l.amountCents, 0n);
    const pct = RATE_PERCENT[rate];
    const taxed = rate !== "EXENTO";
    const base = taxed && pct > 0 && inv.pricesIncludeItbis ? removeItbis(sum, pct) : sum;
    const itbis = taxed && pct > 0 ? percentOf(base, pct) : 0n;
    groups[rate] = { rate, lineCount: inGroup.length, sumLinesCents: sum, baseCents: base, itbisCents: itbis };
  }

  const montoGravadoTotal = groups.ITBIS18.baseCents + groups.ITBIS16.baseCents + groups.ITBIS0.baseCents;
  const montoExento = groups.EXENTO.baseCents;
  const totalItbis = groups.ITBIS18.itbisCents + groups.ITBIS16.itbisCents;
  const montoTotal = montoGravadoTotal + montoExento + totalItbis;
  const sumAll = lines.reduce((a, l) => a + l.amountCents, 0n);

  return {
    lines,
    groups,
    montoGravadoTotal,
    montoExento,
    totalItbis,
    montoTotal,
    inclusiveDriftCents: inv.pricesIncludeItbis ? sumAll - montoTotal : 0n,
  };
}

export { INDICADOR_FACTURACION };
