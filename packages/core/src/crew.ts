// Crew roles as code (design.md section 6, CRW-1..6). Contador and Auditor are deterministic; only the
// Extractor (AI, injected from outside core) and an optional Escritor polish may use a model. No role here
// does I/O: the RNC lookup is passed in, so core stays pure.
import { TEST_MARKER } from "./ecf";
import { checkId } from "./ids";
import { RATE_PERCENT, type Invoice, type RateGroup } from "./invoice";
import { formatCentsDisplay } from "./money";
import { verifyEcf, type VerifyOptions } from "./sign";

export type CrewRole = "Extractor" | "Contador" | "Auditor DGII" | "Escritor";
export type CrewStatus = "ok" | "warn" | "block";
export interface CrewFinding {
  code: string;
  /** Spanish, shown to the shop owner. */
  messageEs: string;
  /** English, for the web demo's default language (judges). Falls back to messageEs when absent. */
  messageEn?: string;
}
/** CRW-6: the structured report shown as the "crew review" panel. */
export interface CrewReport {
  role: CrewRole;
  status: CrewStatus;
  findings: CrewFinding[];
}

export const crewOk = (role: CrewRole, ...findings: CrewFinding[]): CrewReport => ({ role, status: "ok", findings });
const worst = (fs: Array<{ s: CrewStatus }>): CrewStatus => (fs.some((f) => f.s === "block") ? "block" : fs.some((f) => f.s === "warn") ? "warn" : "ok");

// ---------------------------------------------------------------------------
// Contador: recomputes every amount with ITS OWN integer arithmetic (not totals.ts) and compares it with the
// numbers actually written in the signed XML. One cent of difference blocks (CRW-5).

/** "1,850.5" style is never accepted here: decimal strings only. Returns value x 10^scale. */
function toScaled(s: string, scale: number): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s.trim());
  if (!m) throw new RangeError(`no es un número decimal: ${s}`);
  const frac = (m[2] ?? "").padEnd(scale, "0");
  if (frac.length > scale && /[1-9]/.test(frac.slice(scale))) throw new RangeError(`más de ${scale} decimales: ${s}`);
  return BigInt(m[1]! + frac.slice(0, scale));
}
const roundDiv = (n: bigint, d: bigint) => (n * 2n + d) / (2n * d); // half up, n >= 0

interface Recount {
  lines: bigint[];
  base: Record<RateGroup, bigint>;
  itbis: Record<RateGroup, bigint>;
  totalItbis: bigint;
  total: bigint;
}

function recount(inv: Pick<Invoice, "lines" | "pricesIncludeItbis">): Recount {
  // cents = qty(x100) * price(x10000) / 10^4, half up
  const lines = inv.lines.map((l) => roundDiv(toScaled(l.quantity, 2) * toScaled(l.unitPrice, 4), 10_000n));
  const base = { ITBIS18: 0n, ITBIS16: 0n, ITBIS0: 0n, EXENTO: 0n } as Record<RateGroup, bigint>;
  const itbis = { ...base };
  const sums = { ...base };
  inv.lines.forEach((l, i) => (sums[l.rate] += lines[i]!));
  for (const rate of Object.keys(sums) as RateGroup[]) {
    const pct = BigInt(RATE_PERCENT[rate]);
    base[rate] = rate !== "EXENTO" && pct > 0n && inv.pricesIncludeItbis ? roundDiv(sums[rate] * 100n, 100n + pct) : sums[rate];
    itbis[rate] = rate !== "EXENTO" && pct > 0n ? roundDiv(base[rate] * pct, 100n) : 0n;
  }
  const totalItbis = itbis.ITBIS18 + itbis.ITBIS16;
  const total = base.ITBIS18 + base.ITBIS16 + base.ITBIS0 + base.EXENTO + totalItbis;
  return { lines, base, itbis, totalItbis, total };
}

/** Value of <Tag>…</Tag> inside <Totales> (or the whole document for MontoItem), in cents. */
function xmlCents(xml: string, tag: string): bigint | undefined {
  const totales = /<Totales>([\s\S]*?)<\/Totales>/.exec(xml)?.[1] ?? "";
  const m = new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(totales);
  return m ? toScaled(m[1]!, 2) : undefined;
}

export function contador(invoice: Invoice, signedXml: string): CrewReport {
  const r = recount(invoice);
  const out: Array<CrewFinding & { s: CrewStatus }> = [];
  const compare = (what: { es: string; en: string }, expected: bigint, written: bigint | undefined) => {
    if (written === undefined) out.push({ s: "block", code: "CONTADOR_FALTA", messageEs: `En el XML falta ${what.es}.`, messageEn: `The XML is missing ${what.en}.` });
    else if (written !== expected) {
      const diff = written > expected ? written - expected : expected - written;
      out.push({
        s: "block",
        code: "CONTADOR_DIFERENCIA",
        messageEs: `${what.es}: el XML dice RD$${formatCentsDisplay(written)}, mi cuenta da RD$${formatCentsDisplay(expected)} (diferencia ${diff} ${diff === 1n ? "centavo" : "centavos"}).`,
        messageEn: `${what.en}: the XML says RD$${formatCentsDisplay(written)}, my recount gives RD$${formatCentsDisplay(expected)} (off by ${diff} ${diff === 1n ? "cent" : "cents"}).`,
      });
    }
  };
  const items = [...signedXml.matchAll(/<MontoItem>([^<]*)<\/MontoItem>/g)].map((m) => toScaled(m[1]!, 2));
  if (items.length !== r.lines.length) out.push({ s: "block", code: "CONTADOR_LINEAS", messageEs: `El XML tiene ${items.length} líneas y la venta tiene ${r.lines.length}.`, messageEn: `The XML has ${items.length} lines but the sale has ${r.lines.length}.` });
  r.lines.forEach((c, i) => compare({ es: `la línea ${i + 1}`, en: `line ${i + 1}` }, c, items[i]));
  compare({ es: "el total", en: "the total" }, r.total, xmlCents(signedXml, "MontoTotal"));
  if (r.totalItbis > 0n || invoice.lines.some((l) => l.rate !== "EXENTO")) compare({ es: "el ITBIS total", en: "the total ITBIS (VAT)" }, r.totalItbis, xmlCents(signedXml, "TotalITBIS"));
  if (invoice.lines.some((l) => l.rate === "EXENTO")) compare({ es: "el monto exento", en: "the exempt amount" }, r.base.EXENTO, xmlCents(signedXml, "MontoExento"));
  if (out.length === 0) out.push({ s: "ok", code: "CONTADOR_CUADRA", messageEs: `Las cuentas cuadran al centavo: total RD$${formatCentsDisplay(r.total)}, ITBIS RD$${formatCentsDisplay(r.totalItbis)}.`, messageEn: `My independent recount matches to the cent: total RD$${formatCentsDisplay(r.total)}, ITBIS RD$${formatCentsDisplay(r.totalItbis)}.` });
  return { role: "Contador", status: worst(out), findings: out.map(({ s: _s, ...f }) => f) };
}

// ---------------------------------------------------------------------------
// Auditor DGII: full verification (well-formed + signature structure + certificate + RSA + official XSD),
// type rules, the visible test marker, and the buyer RNC against the registry (injected lookup).

export interface RncLookupResult {
  found: boolean;
  checkDigitValid: boolean;
  razonSocial?: string;
  estado?: string;
}
export type RncLookupFn = (id: string) => RncLookupResult | Promise<RncLookupResult>;

export async function auditor(invoice: Invoice, signedXml: string, opts: VerifyOptions & { lookupRnc?: RncLookupFn }): Promise<CrewReport> {
  const out: Array<CrewFinding & { s: CrewStatus }> = [];
  const v = await verifyEcf(signedXml, opts);
  if (v.status === "valid") out.push({ s: "ok", code: "AUDITOR_FIRMA_XSD", messageEs: "Firma válida y XML conforme al esquema oficial de la DGII.", messageEn: "Signature valid and the XML passes DGII's official schema (XSD)." });
  else out.push({ s: "block", code: "AUDITOR_FIRMA_INVALIDA", messageEs: `La verificación falló (${v.status}). No se entrega ticket.`, messageEn: `Verification failed (${v.status}). No receipt is issued.` });

  if (!signedXml.includes(TEST_MARKER)) out.push({ s: "block", code: "AUDITOR_SIN_MARCA_PRUEBA", messageEs: "Falta la marca de prueba: este documento no puede parecer real.", messageEn: "The TEST marker is missing: this document must never look real." });
  if (invoice.docType === 31 && invoice.buyer?.rnc === undefined) out.push({ s: "block", code: "AUDITOR_31_SIN_RNC", messageEs: "Una factura de crédito fiscal (31) necesita el RNC del cliente.", messageEn: "A tax-credit invoice (type 31) needs the buyer's RNC (tax ID)." });
  if (invoice.docType === 32 && /<FechaVencimientoSecuencia>/.test(signedXml)) out.push({ s: "block", code: "AUDITOR_32_FECHA", messageEs: "Una factura de consumo (32) no lleva fecha de vencimiento de secuencia.", messageEn: "A consumer invoice (type 32) must not carry a sequence expiry date." });

  const buyerId = invoice.buyer?.rnc;
  if (buyerId !== undefined) {
    const c = checkId(buyerId);
    if (!c.checkDigitValid) out.push({ s: "block", code: "AUDITOR_RNC_INVALIDO", messageEs: `El RNC o cédula del cliente (${buyerId}) no pasa el dígito verificador.`, messageEn: `The buyer's tax ID (${buyerId}) fails its check digit.` });
    else if (opts.lookupRnc) {
      const r = await opts.lookupRnc(buyerId);
      if (!r.found) out.push({ s: "warn", code: "AUDITOR_RNC_NO_ENCONTRADO", messageEs: `El ${c.kind === "cedula" ? "número de cédula" : "RNC"} ${buyerId} no aparece en el registro público de la DGII. Confírmalo con el cliente.`, messageEn: `${c.kind === "cedula" ? "ID number" : "RNC"} ${buyerId} is not in DGII's public registry. Confirm it with the buyer.` });
      else if (r.estado !== undefined && r.estado !== "ACTIVO") out.push({ s: "warn", code: "AUDITOR_RNC_NO_ACTIVO", messageEs: `El RNC ${buyerId} aparece como ${r.estado} en el registro de la DGII.`, messageEn: `RNC ${buyerId} is listed as ${r.estado} in DGII's registry.` });
      else
        out.push({
          s: "ok",
          code: "AUDITOR_RNC_OK",
          messageEs: r.razonSocial !== undefined ? `RNC ${buyerId}: ${r.razonSocial}, ${r.estado ?? "registrado"}.` : `${c.kind === "cedula" ? "Cédula" : "RNC"} ${buyerId} registrado.`,
          messageEn: r.razonSocial !== undefined ? `RNC ${buyerId} found in the registry: ${r.razonSocial}, ${r.estado ?? "registered"}.` : `${c.kind === "cedula" ? "ID number" : "RNC"} ${buyerId} is registered.`,
        });
    }
  }
  return { role: "Auditor DGII", status: worst(out), findings: out.map(({ s: _s, ...f }) => f) };
}

// ---------------------------------------------------------------------------
// Escritor: short WhatsApp-style reply in Spanish (max 400 chars). Templates only; it never says "aprobado"
// and always says it is a test document (product.md honesty rule).

export const ESCRITOR_MAX = 400;
const FORBIDDEN = /aprobad|validad[oa] por la dgii|enviad[oa] a la dgii/i;

export function escritorIssued(p: { ownerName?: string; docType: 31 | 32; encf: string; totalCents: bigint; buyerName?: string; securityCode: string }): string {
  const tipo = p.docType === 31 ? "factura de crédito fiscal" : "factura de consumo";
  const para = p.buyerName ? ` para ${p.buyerName}` : "";
  const text = `Listo${p.ownerName ? `, ${p.ownerName}` : ""} ✅ Tu ${tipo}${para} por RD$${formatCentsDisplay(p.totalCents)} quedó firmada (${p.encf}, código ${p.securityCode}). Es de PRUEBA: no se envió a la DGII. Ya puedes imprimir el ticket.`;
  return guard(text);
}

export function escritorQuestions(questions: string[]): string {
  const list = questions.slice(0, 3).map((q) => `• ${q}`).join("\n");
  return guard(`Me falta un detalle para hacer la factura:\n${list}`);
}

export function escritorBlocked(findings: CrewFinding[]): string {
  const first = findings[0]?.messageEs ?? "Algo no cuadró.";
  return guard(`No la firmé todavía ⚠️ ${first} Revísalo y me lo vuelves a mandar.`);
}

// English twins of the three replies, for the web demo's default language. Same honesty rules.
const FORBIDDEN_EN = /approved|accepted by (the )?dgii|sent to (the )?dgii/i;

export function escritorIssuedEn(p: { ownerName?: string; docType: 31 | 32; encf: string; totalCents: bigint; buyerName?: string; securityCode: string }): string {
  const kind = p.docType === 31 ? "tax-credit invoice" : "consumer invoice";
  const forWho = p.buyerName ? ` for ${p.buyerName}` : "";
  return guardEn(`Done${p.ownerName ? `, ${p.ownerName}` : ""} ✅ Your ${kind}${forWho} for RD$${formatCentsDisplay(p.totalCents)} is signed (${p.encf}, code ${p.securityCode}). It is a TEST document: nothing was sent to DGII. You can print the receipt now.`);
}

export function escritorQuestionsEn(questions: string[]): string {
  return guardEn(`I need one more detail to make the invoice:\n${questions.slice(0, 3).map((q) => `• ${q}`).join("\n")}`);
}

export function escritorBlockedEn(findings: CrewFinding[]): string {
  const first = findings[0]?.messageEn ?? findings[0]?.messageEs ?? "Something did not add up.";
  return guardEn(`I did not sign it yet ⚠️ ${first} Check it and send it again.`);
}

function guardEn(text: string): string {
  if (FORBIDDEN_EN.test(text.replace(/nothing was sent to DGII/gi, ""))) throw new Error(`Escritor: forbidden text: ${text}`);
  return text.length <= ESCRITOR_MAX ? text : `${text.slice(0, ESCRITOR_MAX - 1)}…`;
}

function guard(text: string): string {
  if (FORBIDDEN.test(text.replace(/no se envió a la DGII/gi, ""))) throw new Error(`Escritor: texto prohibido: ${text}`);
  return text.length <= ESCRITOR_MAX ? text : `${text.slice(0, ESCRITOR_MAX - 1)}…`;
}
