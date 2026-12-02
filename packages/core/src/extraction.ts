import { z } from "zod";
import { checkId } from "./ids";
import { chooseDocType, invoiceIssues } from "./rules";
import { PAYMENTS, RATE_GROUPS, isRealIsoDate, parseInvoice, type Invoice, type Issuer, type Payment, type RateGroup } from "./invoice";
import { isDecimalString } from "./money";

/**
 * Extraction contract (EXT-1, EXT-2): the strict JSON the AI extractor must return.
 * Anything that does not match is REJECTED with a reason and a question. It is never repaired or guessed.
 * Numbers are strings so that no float ever touches a tax document.
 */
const decimal = (maxDecimals: number) => z.string().max(24).refine((s) => isDecimalString(s, maxDecimals), { message: `número decimal con máximo ${maxDecimals} decimales, como texto` });

export const ExtractionItemSchema = z.strictObject({
  name: z.string().min(1).max(200),
  quantity: decimal(2).refine((s) => /[1-9]/.test(s), { message: "la cantidad debe ser mayor que cero" }),
  unitPrice: decimal(4).optional(),
  rate: z.enum(RATE_GROUPS).optional(),
  kind: z.enum(["BIEN", "SERVICIO"]).optional(),
});

export const ExtractionDraftSchema = z.strictObject({
  buyerName: z.string().min(1).max(200).optional(),
  buyerRnc: z.string().min(1).max(30).optional(),
  items: z.array(ExtractionItemSchema).min(1).max(50),
  payment: z.enum(PAYMENTS).optional(),
  dueDate: z.string().refine(isRealIsoDate, { message: "fecha AAAA-MM-DD real" }).optional(),
  pricesIncludeItbis: z.boolean().optional(),
  notes: z.string().max(300).optional(),
});

export type ExtractionDraft = z.output<typeof ExtractionDraftSchema>;

export const MAX_EXTRACTION_INPUT_CHARS = 20_000;

export type ExtractionResult =
  | { ok: true; draft: ExtractionDraft }
  | { ok: false; reasons: string[]; questionEs: string; questionEn: string };

/** Accepts the model output as an object or as a JSON string. Never throws. */
export function parseExtraction(raw: unknown): ExtractionResult {
  let value: unknown = raw;
  if (typeof raw === "string") {
    if (raw.length > MAX_EXTRACTION_INPUT_CHARS) return reject(["La respuesta del modelo es demasiado larga."]);
    try {
      value = JSON.parse(raw);
    } catch {
      return reject(["La respuesta del modelo no es JSON."]);
    }
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return reject(["La respuesta del modelo no es un objeto."]);
  const r = ExtractionDraftSchema.safeParse(value);
  if (!r.success) return reject(r.error.issues.map((i) => `${i.path.join(".") || "(raíz)"}: ${i.message}`));
  return { ok: true, draft: r.data };
}

function reject(reasons: string[]): ExtractionResult {
  return {
    ok: false,
    reasons,
    questionEs: "No pude entender bien la venta. ¿Me la repites con los artículos, cantidades y precios?",
    questionEn: "I could not understand the sale. Can you send it again with the items, quantities and prices?",
  };
}

// ---------------------------------------------------------------------------

export interface ShopSettings {
  issuer: Issuer;
  /** ISO date of the sale (passed in; the engine never reads the clock). */
  issueDate: string;
  /** Only the shop owner's own settings may fill gaps (EXT-3). */
  defaultRate?: RateGroup;
  defaultPricesIncludeItbis?: boolean;
  defaultPayment?: Payment;
}

export interface MissingField {
  field: string;
  /** Short Spanish question for the owner. */
  questionEs: string;
  /** English twin for the web demo (falls back to questionEs). */
  questionEn?: string;
}

export type DraftConversion = { ok: true; invoice: Invoice } | { ok: false; missing: MissingField[] };

/**
 * Turns a schema-valid draft into an invoice, or lists exactly what is missing.
 * A partial invoice is never returned.
 */
export function draftToInvoice(draft: ExtractionDraft, settings: ShopSettings): DraftConversion {
  const missing: MissingField[] = [];
  const ask = (field: string, questionEs: string, questionEn?: string) => missing.push({ field, questionEs, questionEn });

  const lines = draft.items.map((it, i) => {
    if (it.unitPrice === undefined) ask(`items.${i}.unitPrice`, `¿A cómo vendiste ${it.name}?`, `What price did you sell "${it.name}" at?`);
    const rate = it.rate ?? settings.defaultRate;
    if (rate === undefined) ask(`items.${i}.rate`, `¿${it.name} lleva ITBIS (18%, 16%) o es exento?`, `Does "${it.name}" carry ITBIS (18%, 16%) or is it exempt?`);
    return { name: it.name, quantity: it.quantity, unitPrice: it.unitPrice, rate, kind: it.kind ?? "BIEN" };
  });

  const taxedAny = lines.some((l) => l.rate !== "EXENTO");
  const includes = draft.pricesIncludeItbis ?? settings.defaultPricesIncludeItbis ?? (taxedAny ? undefined : false);
  if (includes === undefined) ask("pricesIncludeItbis", "¿Los precios que me diste ya incluyen el ITBIS?", "Do the prices you gave already include ITBIS (VAT)?");

  const payment = draft.payment ?? settings.defaultPayment;
  if (payment === undefined) ask("payment", "¿Cómo pagó: efectivo, transferencia, tarjeta o a crédito?", "How did they pay: cash, transfer, card or on credit?");
  if (payment === "CREDITO" && draft.dueDate === undefined) ask("dueDate", "¿Hasta qué fecha tiene para pagar?", "By what date do they have to pay?");

  let buyerRnc: string | undefined;
  if (draft.buyerRnc !== undefined) {
    const c = checkId(draft.buyerRnc);
    if (!c.checkDigitValid) ask("buyerRnc", `El RNC o cédula del cliente no es válido (${draft.buyerRnc}). ¿Me lo repites?`, `The buyer's tax ID is not valid (${draft.buyerRnc}). Can you send it again?`);
    else buyerRnc = c.normalized;
  }
  if (missing.length > 0) return { ok: false, missing };

  const buyer = buyerRnc !== undefined || draft.buyerName !== undefined ? { rnc: buyerRnc, razonSocial: draft.buyerName } : undefined;
  const raw = JSON.parse(
    JSON.stringify({
      docType: chooseDocType(buyerRnc !== undefined ? { rnc: buyerRnc } : undefined),
      issueDate: settings.issueDate,
      issuer: settings.issuer,
      buyer,
      payment,
      dueDate: payment === "CREDITO" ? draft.dueDate : undefined,
      pricesIncludeItbis: includes,
      lines,
      currency: "DOP",
    }),
  ) as unknown;
  const parsed = parseInvoice(raw);
  if (!parsed.ok) return { ok: false, missing: parsed.issues.map((m) => ({ field: "invoice", questionEs: m })) };
  const rule = invoiceIssues(parsed.value);
  if (rule.length > 0) return { ok: false, missing: rule.map((r) => ({ field: r.code, questionEs: r.message })) };
  return { ok: true, invoice: parsed.value };
}
