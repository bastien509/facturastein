import { checkId, isValidRnc } from "./ids";
import type { DocType, Invoice } from "./invoice";
import { MAX_CENTS } from "./money";
import { computeTotals } from "./totals";

export interface RuleIssue {
  code: string;
  message: string; // Spanish, shown to the shop owner
}

/** Consumer invoices at or above this total need a buyer ID (research.md 2.4, Informe Técnico footnote 42). */
export const CONSUMER_ID_THRESHOLD_CENTS = 25_000_000n;

/** 31 when the buyer has a valid 9-digit RNC, otherwise 32 (ENG-2). */
export function chooseDocType(buyer: Invoice["buyer"]): DocType {
  return buyer?.rnc !== undefined && isValidRnc(buyer.rnc) ? 31 : 32;
}

/**
 * Business rules that the schema cannot express. Returns every problem, never throws.
 * An invoice that returns issues must not be built or signed.
 */
export function invoiceIssues(inv: Invoice): RuleIssue[] {
  const issues: RuleIssue[] = [];
  const add = (code: string, message: string) => issues.push({ code, message });

  if (!checkId(inv.issuer.rnc).checkDigitValid) {
    add("EMISOR_RNC_INVALIDO", "El RNC del negocio no es válido.");
  }

  if (inv.docType === 31) {
    if (inv.buyer?.rnc === undefined) add("COMPRADOR_RNC_REQUERIDO", "Para un crédito fiscal (tipo 31) hace falta el RNC del cliente.");
    if (inv.buyer?.razonSocial === undefined) add("COMPRADOR_NOMBRE_REQUERIDO", "Para un crédito fiscal (tipo 31) hace falta el nombre del cliente.");
  }
  if (inv.buyer?.rnc !== undefined) {
    const c = checkId(inv.buyer.rnc);
    if (!c.checkDigitValid) add("COMPRADOR_ID_INVALIDO", `El RNC o cédula del cliente no es válido. ${c.reason ?? ""}`.trim());
  }

  if (inv.payment === "CREDITO" && inv.dueDate === undefined) add("FECHA_LIMITE_REQUERIDA", "Una venta a crédito necesita fecha límite de pago.");
  if (inv.payment !== "CREDITO" && inv.dueDate !== undefined) add("FECHA_LIMITE_NO_APLICA", "La fecha límite de pago solo aplica a ventas a crédito.");
  if (inv.dueDate !== undefined && inv.dueDate < inv.issueDate) add("FECHA_LIMITE_ANTERIOR", "La fecha límite de pago no puede ser anterior a la fecha de la factura.");

  const totals = computeTotals(inv);
  if (totals.montoTotal > MAX_CENTS) {
    add("MONTO_EXCEDE_XSD", "El total es más grande de lo que permite el formato de la DGII (16 dígitos).");
  }
  for (const l of totals.lines) {
    if (l.amountCents > MAX_CENTS) add("LINEA_EXCEDE_XSD", "El monto de una línea es más grande de lo que permite el formato de la DGII.");
  }
  if (totals.montoTotal === 0n) add("TOTAL_CERO", "El total de la factura es cero.");

  if (inv.docType === 32 && totals.montoTotal >= CONSUMER_ID_THRESHOLD_CENTS) {
    const c = inv.buyer?.rnc !== undefined ? checkId(inv.buyer.rnc) : undefined;
    if (!c || !c.checkDigitValid) add("CONSUMO_MAYOR_REQUIERE_ID", "Una factura de consumo de RD$250,000 o más necesita el RNC o la cédula del cliente.");
  }
  return issues;
}
