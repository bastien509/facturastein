import { z } from "zod";
import { isDecimalString } from "./money";
import { cleanText, codePointLength } from "./text";
import { normalizeId } from "./ids";

export type RateGroup = "ITBIS18" | "ITBIS16" | "ITBIS0" | "EXENTO";
export const RATE_GROUPS = ["ITBIS18", "ITBIS16", "ITBIS0", "EXENTO"] as const;
export const RATE_PERCENT: Record<RateGroup, number> = { ITBIS18: 18, ITBIS16: 16, ITBIS0: 0, EXENTO: 0 };
/** IndicadorFacturacion codes, Formato PDF p.37 (docs/research.md 2.3). */
export const INDICADOR_FACTURACION: Record<RateGroup, 1 | 2 | 3 | 4> = { ITBIS18: 1, ITBIS16: 2, ITBIS0: 3, EXENTO: 4 };

export const PAYMENTS = ["EFECTIVO", "TRANSFERENCIA", "TARJETA", "CREDITO"] as const;
export type Payment = (typeof PAYMENTS)[number];

export type DocType = 31 | 32;

/** Text limits from the XSD (AlfNum types). */
export const LIMITS = {
  razonSocial: 150,
  direccion: 100,
  itemName: 80,
  maxLines: 1000,
  maxIntegerDigits: 16,
} as const;

function textField(max: number, label: string) {
  return z
    .string()
    .transform(cleanText)
    .refine((s) => s.length > 0, { message: `${label} no puede estar vacío` })
    .refine((s) => codePointLength(s) <= max, { message: `${label} no puede pasar de ${max} caracteres` });
}

/**
 * Decimal strings are validated but kept EXACTLY as given ("1850.50" stays "1850.50").
 * BUG B (Step 2): an earlier version canonicalized them ("1850.50" -> "1850.5"), so the XML no longer
 * matched the invoice the caller passed in. parse(serialize(x)) must be exact, so no rewriting here.
 */
function decimalField(maxDecimals: number, label: string, opts: { positive: boolean }) {
  return z
    .string()
    .refine((s) => isDecimalString(s, maxDecimals), { message: `${label} no es un número válido (máximo ${maxDecimals} decimales)` })
    .refine((s) => s.split(".")[0]!.length <= LIMITS.maxIntegerDigits, { message: `${label} es demasiado grande` })
    .refine((s) => !opts.positive || /[1-9]/.test(s), { message: `${label} debe ser mayor que cero` });
}

export function isRealIsoDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1900 || y > 2099) return false; // XSD FechaValidationType: (19|20)xx
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

const isoDate = z.string().refine(isRealIsoDate, { message: "La fecha debe ser real y tener el formato AAAA-MM-DD" });

const idField = z
  .string()
  .transform(normalizeId)
  .refine((s) => /^[0-9]{9}$|^[0-9]{11}$/.test(s), { message: "El RNC tiene 9 dígitos y la cédula 11" });

export const LineSchema = z.strictObject({
  name: textField(LIMITS.itemName, "El nombre del artículo"),
  quantity: decimalField(2, "La cantidad", { positive: true }),
  /** Unit price in pesos, up to 4 decimals (XSD PrecioUnitarioItem). */
  unitPrice: decimalField(4, "El precio unitario", { positive: false }),
  rate: z.enum(RATE_GROUPS),
  kind: z.enum(["BIEN", "SERVICIO"]),
});

const IssuerSchema = z.strictObject({
  rnc: idField,
  razonSocial: textField(LIMITS.razonSocial, "El nombre del negocio"),
  direccion: textField(LIMITS.direccion, "La dirección"),
});

const BuyerSchema = z
  .strictObject({
    rnc: idField.optional(),
    razonSocial: textField(LIMITS.razonSocial, "El nombre del cliente").optional(),
  })
  .transform((b) => (b.rnc === undefined && b.razonSocial === undefined ? undefined : b));

export const InvoiceSchema = z.strictObject({
  docType: z.union([z.literal(31), z.literal(32)]),
  /** ISO date YYYY-MM-DD inside the engine; dd-MM-yyyy at the XML boundary. */
  issueDate: isoDate,
  issuer: IssuerSchema,
  buyer: BuyerSchema.optional(),
  payment: z.enum(PAYMENTS),
  /** Required (ISO date) when payment is CREDITO, forbidden otherwise (TipoPago 2, FechaLimitePago). */
  dueDate: isoDate.optional(),
  pricesIncludeItbis: z.boolean(),
  lines: z.array(LineSchema).min(1, "La factura necesita al menos un artículo").max(LIMITS.maxLines),
  currency: z.literal("DOP"),
});

export type Line = z.output<typeof LineSchema>;
export type Invoice = z.output<typeof InvoiceSchema>;
export type Issuer = Invoice["issuer"];
export type Buyer = NonNullable<Invoice["buyer"]>;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; issues: string[] };

/** Canonicalizes (trims, normalizes decimals and IDs) or reports every problem in Spanish. */
export function parseInvoice(raw: unknown): ParseResult<Invoice> {
  const r = InvoiceSchema.safeParse(raw);
  if (r.success) {
    // zod drops `buyer: undefined`; keep the object free of undefined-valued keys.
    return { ok: true, value: r.data };
  }
  return { ok: false, issues: r.error.issues.map((i) => `${i.path.join(".") || "(factura)"}: ${i.message}`) };
}
