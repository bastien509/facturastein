// Deterministic mock extractor (EXT-5): used by tests, the CLI and the web app when no AI key is set.
// It understands simple Dominican Spanish sale messages ("dos cajas de Presidente a 1200 y un saco de arroz
// a 1850.50 a Ferretería Juan, RNC 1-01-...") and returns the SAME strict draft JSON the AI must return, so
// everything after extraction is identical. It never guesses a price or a tax rate it does not know: it
// leaves the field out and the pipeline asks the owner (EXT-3).
import type { ExtractionDraft } from "./extraction";
import type { Payment, RateGroup } from "./invoice";

const NUMBER_WORDS: Record<string, string> = {
  un: "1", una: "1", uno: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8",
  nueve: "9", diez: "10", once: "11", doce: "12", quince: "15", veinte: "20", media: "0.5", medio: "0.5",
};

/** Small catalog of what a colmado sells and its usual ITBIS treatment. Unknown items get no rate (ask). */
const CATALOG: Array<{ re: RegExp; rate: RateGroup; kind?: "BIEN" | "SERVICIO" }> = [
  { re: /arroz|habichuela|huevo|leche|pan\b|platano|plátano|azucar|azúcar|sal\b|vegetal|fruta|pollo|carne|pescado/i, rate: "EXENTO" },
  { re: /presidente|cerveza|refresco|soda|ron\b|brugal|aceite|jabon|jabón|detergente|cigarr|galleta|cafe|café|salami|queso/i, rate: "ITBIS18" },
  { re: /recarga|minutos/i, rate: "ITBIS0", kind: "SERVICIO" },
  { re: /yogur|mantequilla/i, rate: "ITBIS16" },
];

const PAYMENT_WORDS: Array<[RegExp, Payment]> = [
  [/fiad|a cr[eé]dito|me debe|paga (el|la) (viernes|quincena|semana)/i, "CREDITO"],
  [/transferencia|transfiri/i, "TRANSFERENCIA"],
  [/tarjeta/i, "TARJETA"],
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
  const nameMatch = /\b(?:a|para)\s+((?:la |el )?(?:ferreter[ií]a|colmado|sal[oó]n|supermercado|doña|don|señora|señor|panader[ií]a|farmacia|restaurante|comercial)\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ]*(?:\s+[A-ZÁÉÍÓÚÑ][\wáéíóúñ]*)*)/i.exec(body);
  if (nameMatch) {
    buyerName = nameMatch[1]!.replace(/^(la|el) /i, "").replace(/^./, (c) => c.toUpperCase());
    body = body.replace(nameMatch[0], " ");
  }

  let payment: Payment | undefined;
  for (const [re, p] of PAYMENT_WORDS) if (re.test(body)) { payment = p; break; }
  const pricesIncludeItbis = /itbis incluido|con itbis|ya con el itbis/i.test(body) ? true : /m[aá]s itbis|sin itbis/i.test(body) ? false : undefined;

  // Items: split on " y " and commas; each piece "<qty> [cajas|sacos|libras|litros|fundas] de <name> [a|por] <price>".
  const cleaned = body.replace(/^(le |les )?vend[ií]\w*\s*/i, "").replace(/,?\s*(pag[oó]|en efectivo|por transferencia|con tarjeta|fiado|a cr[eé]dito|con itbis incluido|m[aá]s itbis)\b.*$/i, "");
  const pieces = cleaned.split(/\s*(?:,|\by\b)\s*/i).map((p) => p.trim()).filter(Boolean);
  const items: ExtractionDraft["items"] = [];
  for (const piece of pieces) {
    const m = /^(\S+)\s+(?:(caja|cajas|saco|sacos|libra|libras|litro|litros|funda|fundas|paquete|paquetes|botella|botellas|unidad|unidades)\s+(?:de\s+)?)?(.+?)(?:\s+(?:a|por|de)\s+(?:rd\$|\$)?\s*(\d+(?:\.\d{1,4})?)(?:\s*pesos)?(?:\s+cada\s+un[oa])?)?$/i.exec(piece);
    if (!m) continue;
    const q = qty(m[1]!);
    if (q === undefined) continue;
    const unit = m[2] ? `, ${m[2].toLowerCase().replace(/s$/, "")}` : "";
    const name = `${m[3]!.trim().replace(/^de\s+/i, "").replace(/^./, (c) => c.toUpperCase())}${unit}`.slice(0, 80);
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
