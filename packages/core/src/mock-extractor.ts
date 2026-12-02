// Deterministic mock extractor (EXT-5): used by tests, the CLI and the web app when no AI key is set.
// It understands simple Dominican Spanish (and plain English, for the judges' demo) sale messages ("dos cajas de Presidente a 1200 y un saco de arroz
// a 1850.50 a Ferretería Juan, RNC 1-01-...") and returns the SAME strict draft JSON the AI must return, so
// everything after extraction is identical. It never guesses a price or a tax rate it does not know: it
// leaves the field out and the pipeline asks the owner (EXT-3).
import type { ExtractionDraft } from "./extraction";
import type { Payment, RateGroup } from "./invoice";

const NUMBER_WORDS: Record<string, string> = {
  un: "1", una: "1", uno: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8",
  nueve: "9", diez: "10", once: "11", doce: "12", quince: "15", veinte: "20", media: "0.5", medio: "0.5",
  // English (web demo default language). "a"/"an" only count as a quantity at the start of an item.
  a: "1", an: "1", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  ten: "10", eleven: "11", twelve: "12", fifteen: "15", twenty: "20", half: "0.5",
};

/** English unit words -> the Spanish label printed on the (Spanish, legal) ticket. */
const UNIT_ES: Record<string, string> = {
  case: "caja", bag: "saco", sack: "saco", pound: "libra", lb: "libra", liter: "litro", litre: "litro", pack: "paquete",
  packet: "paquete", bottle: "botella", unit: "unidad", loaf: "funda", bundle: "paquete",
};

/** Small catalog of what a colmado sells and its usual ITBIS treatment. Unknown items get no rate (ask). */
const CATALOG: Array<{ re: RegExp; rate: RateGroup; kind?: "BIEN" | "SERVICIO" }> = [
  { re: /recarga|minutos|top-?up|airtime|phone credit/i, rate: "ITBIS0", kind: "SERVICIO" },
  { re: /yogur|mantequilla|butter/i, rate: "ITBIS16" },
  { re: /arroz|habichuela|huevo|leche|pan\b|platano|plátano|azucar|azúcar|sal\b|vegetal|fruta|pollo|carne|pescado|\brice\b|\bbeans?\b|\beggs?\b|\bmilk\b|\bbread\b|plantains?|\bsugar\b|\bsalt\b|vegetables?|\bfruits?\b|chicken|\bmeat\b|\bfish\b/i, rate: "EXENTO" },
  { re: /presidente|cerveza|refresco|soda|ron\b|brugal|aceite|jabon|jabón|detergente|cigarr|galleta|cafe|café|salami|queso|\bbeers?\b|\brum\b|\boil\b|\bsoap\b|cookies|crackers|coffee|cheese/i, rate: "ITBIS18" },
];

const PAYMENT_WORDS: Array<[RegExp, Payment]> = [
  [/fiad|a cr[eé]dito|me debe|paga (el|la) (viernes|quincena|semana)|on credit|owes me|on account/i, "CREDITO"],
  [/transferencia|transfiri|transfer/i, "TRANSFERENCIA"],
  [/tarjeta|\bcard\b/i, "TARJETA"],
  [/efectivo|cash|en mano/i, "EFECTIVO"],
];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function qty(word: string): string | undefined {
  const w = fold(word);
  if (/^\d+(\.\d{1,2})?$/.test(w)) return w;
  return NUMBER_WORDS[w];
}

export function mockExtract(message: string): ExtractionDraft | { error: string } {
  const text = message.replace(/\s+/g, " ").trim();
  if (text === "") return { error: "mensaje vacío" };

  // Buyer ID: 9 or 11 digits, dashes allowed ("1-01-12345-6", "001-1234567-8").
  const idMatch = /\b(?:rnc|c[eé]dula)?\s*[:#]?\s*(\d[\d-]{7,14}\d)\b/i.exec(text);
  const buyerRnc = idMatch && /^\d{9}$|^\d{11}$/.test(idMatch[1]!.replace(/-/g, "")) ? idMatch[1] : undefined;
  let body = buyerRnc ? text.replace(idMatch![0], " ") : text;

  // Buyer name: "a Ferretería Juan," / "para Doña Rosa" after the items, before a comma or the ID.
  let buyerName: string | undefined;
  const nameMatch = /\b(?:a|para|to|for)\s+((?:la |el |the )?(?:ferreter[ií]a|colmado|sal[oó]n|supermercado|doña|don|señora|señor|panader[ií]a|farmacia|restaurante|comercial|mr\.?|mrs\.?|ms\.?|miss)\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ]*(?:\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ]*)*)/i.exec(body);
  if (nameMatch) {
    buyerName = nameMatch[1]!.replace(/^(la|el|the) /i, "").replace(/^./, (c) => c.toUpperCase());
    body = body.replace(nameMatch[0], " ");
  }

  let payment: Payment | undefined;
  for (const [re, p] of PAYMENT_WORDS) if (re.test(body)) { payment = p; break; }
  const pricesIncludeItbis = /itbis incluido|con itbis|ya con el itbis|(itbis|vat|tax) included|including (itbis|vat|tax)/i.test(body)
    ? true
    : /m[aá]s itbis|sin itbis|plus (itbis|vat|tax)|before (itbis|vat|tax)/i.test(body)
      ? false
      : undefined;

  // Items: split on " y " and commas; each piece "<qty> [cajas|sacos|libras|litros|fundas] de <name> [a|por] <price>".
  const cleaned = body
    .replace(/^(le |les )?vend[ií]\w*\s*/i, "")
    .replace(/^(i |we )?(just )?sold\s*/i, "")
    .replace(/,?\s*(pag[oó]|en efectivo|por transferencia|con tarjeta|fiado|a cr[eé]dito|con itbis incluido|m[aá]s itbis|paid|in cash|cash|by transfer|by card|on credit|(itbis|vat|tax) included|plus (itbis|vat|tax))\b.*$/i, "");
  const pieces = cleaned.split(/\s*(?:,|\by\b|\band\b)\s*/i).map((p) => p.trim()).filter(Boolean);
  const items: ExtractionDraft["items"] = [];
  for (const piece of pieces) {
    const m = /^(\S+)\s+(?:(caja|cajas|saco|sacos|libra|libras|litro|litros|funda|fundas|paquete|paquetes|botella|botellas|unidad|unidades|cases?|bags?|sacks?|pounds?|lbs?|liters?|litres?|packs?|packets?|bottles?|units?|loaf|loaves|bundles?)\s+(?:(?:de|of)\s+)?)?(.+?)(?:\s+(?:a|por|de|at|for)\s+(?:rd\$|\$)?\s*(\d+(?:\.\d{1,4})?)(?:\s*pesos)?(?:\s+(?:cada\s+un[oa]|each))?)?$/i.exec(piece);
    if (!m) continue;
    const q = qty(m[1]!);
    if (q === undefined) continue;
    const rawUnit = m[2]?.toLowerCase().replace(/loaves/, "loaf").replace(/s$/, "");
    const unit = rawUnit ? `, ${UNIT_ES[rawUnit] ?? rawUnit}` : "";
    const name = `${m[3]!.trim().replace(/^(de|of)\s+/i, "").replace(/^./, (c) => c.toUpperCase())}${unit}`.slice(0, 80);
    const cat = CATALOG.find((c) => c.re.test(name));
    items.push({
      name,
      quantity: q,
      ...(m[4] !== undefined ? { unitPrice: m[4] } : {}),
      ...(cat ? { rate: cat.rate, kind: cat.kind ?? "BIEN" } : {}),
    });
  }
  if (items.length === 0) return { error: "no encontré artículos con cantidad" };

  return {
    ...(buyerName !== undefined ? { buyerName } : {}),
    ...(buyerRnc !== undefined ? { buyerRnc } : {}),
    items,
    ...(payment !== undefined ? { payment } : {}),
    ...(pricesIncludeItbis !== undefined ? { pricesIncludeItbis } : {}),
  };
}
