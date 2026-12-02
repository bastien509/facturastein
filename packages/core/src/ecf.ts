import { XMLParser } from "fast-xml-parser";
import { dgiiToIso, formatDgiiDateTime, isoToDgii, parseDgiiDateTime } from "./dates";
import { EngineError } from "./errors";
import {
  INDICADOR_FACTURACION,
  RATE_PERCENT,
  parseInvoice,
  type DocType,
  type Invoice,
  type Payment,
  type RateGroup,
} from "./invoice";
import { formatCents } from "./money";
import { escapeXml } from "./text";
import { computeTotals } from "./totals";

/** Visible test marker, also written into InformacionAdicionalEmisor (product.md honesty rule). */
export const TEST_MARKER = "PRUEBA - NO ENVIADO A DGII";

export interface EcfMeta {
  /** 13 characters: "E" + type + 10 digits. TEST sequence, never a DGII-authorized one. */
  encf: string;
  /** ISO date. Required for type 31, must be absent for type 32 (research.md 2.4). */
  fechaVencimientoSecuencia?: string;
  /** Instant of signing; goes inside the signed content as FechaHoraFirma. */
  signedAt: Date;
}

export function testEncf(docType: DocType, sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 9_999_999_999) throw new RangeError("sequence out of range");
  return `E${docType}${String(sequence).padStart(10, "0")}`;
}

export function metaIssues(docType: DocType, meta: EcfMeta): string[] {
  const out: string[] = [];
  if (!new RegExp(`^E${docType}[0-9]{10}$`).test(meta.encf)) out.push(`El e-NCF debe ser E${docType} seguido de 10 dígitos.`);
  if (docType === 31 && meta.fechaVencimientoSecuencia === undefined) out.push("El tipo 31 necesita la fecha de vencimiento de la secuencia.");
  if (docType === 32 && meta.fechaVencimientoSecuencia !== undefined) out.push("El tipo 32 no lleva fecha de vencimiento de la secuencia.");
  if (Number.isNaN(meta.signedAt.getTime())) out.push("La fecha de firma no es válida.");
  return out;
}

// ---------------------------------------------------------------------------
// Tree + serializer. Own tiny builder: element order is explicit, every text value is escaped.
// ---------------------------------------------------------------------------

export interface XNode {
  name: string;
  text?: string;
  children?: XNode[];
}

const leaf = (name: string, text: string): XNode => ({ name, text });
const group = (name: string, children: XNode[]): XNode => ({ name, children });

export function serializeNode(n: XNode): string {
  if (n.children !== undefined) {
    return n.children.length === 0 ? `<${n.name}/>` : `<${n.name}>${n.children.map(serializeNode).join("")}</${n.name}>`;
  }
  return `<${n.name}>${escapeXml(n.text ?? "")}</${n.name}>`;
}

export const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';

const TIPO_PAGO: Record<Payment, string> = { EFECTIVO: "1", TRANSFERENCIA: "1", TARJETA: "1", CREDITO: "2" };
const FORMA_PAGO: Record<Payment, string> = { EFECTIVO: "1", TRANSFERENCIA: "2", TARJETA: "3", CREDITO: "4" };
const FORMA_PAGO_INV: Record<string, Payment> = { "1": "EFECTIVO", "2": "TRANSFERENCIA", "3": "TARJETA", "4": "CREDITO" };
const RATE_BY_INDICADOR = Object.fromEntries(
  (Object.keys(INDICADOR_FACTURACION) as RateGroup[]).map((r) => [String(INDICADOR_FACTURACION[r]), r]),
) as Record<string, RateGroup>;

/** Builds the <ECF> tree in the exact element order of the official XSD (e-CF 31 / e-CF 32 v1.0). */
export function buildEcfTree(inv: Invoice, meta: EcfMeta): XNode {
  const t = computeTotals(inv);

  const idDoc: XNode[] = [leaf("TipoeCF", String(inv.docType)), leaf("eNCF", meta.encf)];
  if (inv.docType === 31) idDoc.push(leaf("FechaVencimientoSecuencia", isoToDgii(meta.fechaVencimientoSecuencia!)));
  if (inv.pricesIncludeItbis) idDoc.push(leaf("IndicadorMontoGravado", "1"));
  idDoc.push(leaf("TipoIngresos", "01"), leaf("TipoPago", TIPO_PAGO[inv.payment]));
  if (inv.dueDate !== undefined) idDoc.push(leaf("FechaLimitePago", isoToDgii(inv.dueDate)));
  idDoc.push(
    group("TablaFormasPago", [
      group("FormaDePago", [leaf("FormaPago", FORMA_PAGO[inv.payment]), leaf("MontoPago", formatCents(t.montoTotal))]),
    ]),
  );

  const emisor: XNode[] = [
    leaf("RNCEmisor", inv.issuer.rnc),
    leaf("RazonSocialEmisor", inv.issuer.razonSocial),
    leaf("DireccionEmisor", inv.issuer.direccion),
    leaf("InformacionAdicionalEmisor", TEST_MARKER),
    leaf("FechaEmision", isoToDgii(inv.issueDate)),
  ];

  const comprador: XNode[] = [];
  if (inv.buyer?.rnc !== undefined) comprador.push(leaf("RNCComprador", inv.buyer.rnc));
  if (inv.buyer?.razonSocial !== undefined) comprador.push(leaf("RazonSocialComprador", inv.buyer.razonSocial));

  const g = t.groups;
  const totales: XNode[] = [];
  const anyTaxed = g.ITBIS18.lineCount + g.ITBIS16.lineCount + g.ITBIS0.lineCount > 0;
  if (anyTaxed) totales.push(leaf("MontoGravadoTotal", formatCents(t.montoGravadoTotal)));
  if (g.ITBIS18.lineCount > 0) totales.push(leaf("MontoGravadoI1", formatCents(g.ITBIS18.baseCents)));
  if (g.ITBIS16.lineCount > 0) totales.push(leaf("MontoGravadoI2", formatCents(g.ITBIS16.baseCents)));
  if (g.ITBIS0.lineCount > 0) totales.push(leaf("MontoGravadoI3", formatCents(g.ITBIS0.baseCents)));
  if (g.EXENTO.lineCount > 0) totales.push(leaf("MontoExento", formatCents(g.EXENTO.baseCents)));
  if (g.ITBIS18.lineCount > 0) totales.push(leaf("ITBIS1", String(RATE_PERCENT.ITBIS18)));
  if (g.ITBIS16.lineCount > 0) totales.push(leaf("ITBIS2", String(RATE_PERCENT.ITBIS16)));
  if (g.ITBIS0.lineCount > 0) totales.push(leaf("ITBIS3", String(RATE_PERCENT.ITBIS0)));
  if (anyTaxed) totales.push(leaf("TotalITBIS", formatCents(t.totalItbis)));
  if (g.ITBIS18.lineCount > 0) totales.push(leaf("TotalITBIS1", formatCents(g.ITBIS18.itbisCents)));
  if (g.ITBIS16.lineCount > 0) totales.push(leaf("TotalITBIS2", formatCents(g.ITBIS16.itbisCents)));
  if (g.ITBIS0.lineCount > 0) totales.push(leaf("TotalITBIS3", formatCents(g.ITBIS0.itbisCents)));
  totales.push(leaf("MontoTotal", formatCents(t.montoTotal)));

  const items = inv.lines.map((l, i) =>
    group("Item", [
      leaf("NumeroLinea", String(i + 1)),
      leaf("IndicadorFacturacion", String(INDICADOR_FACTURACION[l.rate])),
      leaf("NombreItem", l.name),
      leaf("IndicadorBienoServicio", l.kind === "BIEN" ? "1" : "2"),
      leaf("CantidadItem", l.quantity),
      leaf("PrecioUnitarioItem", l.unitPrice),
      leaf("MontoItem", formatCents(t.lines[i]!.amountCents)),
    ]),
  );

  return group("ECF", [
    group("Encabezado", [
      leaf("Version", "1.0"),
      group("IdDoc", idDoc),
      group("Emisor", emisor),
      group("Comprador", comprador),
      group("Totales", totales),
    ]),
    group("DetallesItems", items),
    leaf("FechaHoraFirma", formatDgiiDateTime(meta.signedAt)),
  ]);
}

/** Unsigned XML (no signature slot yet). The XSD requires the signature, so validate after signing. */
export function buildEcfXml(inv: Invoice, meta: EcfMeta): string {
  const issues = metaIssues(inv.docType, meta);
  if (issues.length > 0) throw new EngineError("META_INVALIDA", issues.join(" "), issues);
  return XML_DECLARATION + serializeNode(buildEcfTree(inv, meta));
}

// ---------------------------------------------------------------------------
// Parser (inverse of the builder, used by the round-trip property and by the Auditor)
// ---------------------------------------------------------------------------

export interface ParsedEcf {
  invoice: Invoice;
  meta: EcfMeta;
  hasSignature: boolean;
}

type Json = Record<string, any>;

// Value conversion is OFF on purpose: every value stays the exact string written in the XML
// ("1850.50" must not become 1850.5, RNC "000000002" must not become 2). Pinned by test/regressions.test.ts.
const parser = new XMLParser({
  ignoreAttributes: false,
  ignoreDeclaration: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true,
  isArray: (_name, jpath) => jpath === "ECF.DetallesItems.Item" || jpath === "ECF.Encabezado.IdDoc.TablaFormasPago.FormaDePago",
});

const str = (v: unknown): string | undefined => (v === undefined || v === null ? undefined : String(v));

export function parseEcf(xml: string): ParsedEcf {
  let doc: Json;
  try {
    doc = parser.parse(xml) as Json;
  } catch (e) {
    throw new EngineError("XML_ILEGIBLE", "El XML no se puede leer.", String(e));
  }
  const ecf = doc.ECF as Json | undefined;
  if (!ecf || typeof ecf !== "object") throw new EngineError("XML_SIN_ECF", "El XML no tiene el elemento ECF.");
  const enc = ecf.Encabezado as Json;
  const idDoc = enc?.IdDoc as Json;
  const emisor = enc?.Emisor as Json;
  const comp = (typeof enc?.Comprador === "object" && enc.Comprador !== null ? enc.Comprador : {}) as Json;
  if (!idDoc || !emisor) throw new EngineError("XML_INCOMPLETO", "Faltan secciones del e-CF.");

  const docType = Number(idDoc.TipoeCF) as DocType;
  const forma = (idDoc.TablaFormasPago?.FormaDePago?.[0] ?? {}) as Json;
  const raw = {
    docType,
    issueDate: dgiiToIso(String(emisor.FechaEmision)),
    issuer: { rnc: emisor.RNCEmisor, razonSocial: emisor.RazonSocialEmisor, direccion: emisor.DireccionEmisor },
    buyer: { rnc: str(comp.RNCComprador), razonSocial: str(comp.RazonSocialComprador) },
    payment: FORMA_PAGO_INV[String(forma.FormaPago)],
    dueDate: idDoc.FechaLimitePago === undefined ? undefined : dgiiToIso(String(idDoc.FechaLimitePago)),
    pricesIncludeItbis: str(idDoc.IndicadorMontoGravado) === "1",
    lines: ((ecf.DetallesItems?.Item ?? []) as Json[]).map((it) => ({
      name: it.NombreItem,
      quantity: it.CantidadItem,
      unitPrice: it.PrecioUnitarioItem,
      rate: RATE_BY_INDICADOR[String(it.IndicadorFacturacion)],
      kind: String(it.IndicadorBienoServicio) === "2" ? "SERVICIO" : "BIEN",
    })),
    currency: "DOP",
  };
  // Drop undefined-valued keys so the strict schema sees exactly what the XML had.
  const pruned = JSON.parse(JSON.stringify(raw)) as unknown;
  const r = parseInvoice(pruned);
  if (!r.ok) throw new EngineError("XML_FACTURA_INVALIDA", "El XML no contiene una factura válida.", r.issues);

  const meta: EcfMeta = {
    encf: String(idDoc.eNCF),
    signedAt: parseDgiiDateTime(String(ecf.FechaHoraFirma)),
    ...(idDoc.FechaVencimientoSecuencia !== undefined ? { fechaVencimientoSecuencia: dgiiToIso(String(idDoc.FechaVencimientoSecuencia)) } : {}),
  };
  return { invoice: r.value, meta, hasSignature: ecf.Signature !== undefined };
}
