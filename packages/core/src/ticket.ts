import qrcode from "qrcode-generator";
import { formatDgiiDateTime, isoToDgii } from "./dates";
import { formatId } from "./ids";
import type { DocType, Invoice, Payment } from "./invoice";
import { formatCentsDisplay, formatPriceDisplay } from "./money";
import { escapeHtml } from "./text";
import { computeTotals, type Totals } from "./totals";
import { TEST_MARKER, type EcfMeta } from "./ecf";

// ---------------------------------------------------------------------------
// One layout, three renderers: plain text (preview), HTML (web), ESC/POS bytes (printer).
// ---------------------------------------------------------------------------

export type Row =
  | { t: "text"; text: string; align?: "left" | "center" | "right"; bold?: boolean; big?: boolean }
  | { t: "kv"; k: string; v: string; bold?: boolean }
  | { t: "rule"; ch?: "-" | "=" }
  | { t: "qr"; data: string }
  | { t: "feed"; n: number };

export const DOC_TITLE: Record<DocType, string> = {
  31: "FACTURA DE CRÉDITO FISCAL ELECTRÓNICA",
  32: "FACTURA DE CONSUMO ELECTRÓNICA",
};
const PAYMENT_ES: Record<Payment, string> = { EFECTIVO: "Efectivo", TRANSFERENCIA: "Transferencia", TARJETA: "Tarjeta", CREDITO: "Crédito" };

export interface TicketInput {
  invoice: Invoice;
  meta: EcfMeta;
  securityCode: string;
  qrUrl: string;
  totals?: Totals;
}

const money = (c: bigint) => formatCentsDisplay(c);

export function buildTicketRows(i: TicketInput): Row[] {
  const { invoice: inv, meta } = i;
  const t = i.totals ?? computeTotals(inv);
  const rows: Row[] = [];
  rows.push({ t: "text", text: inv.issuer.razonSocial, align: "center", bold: true });
  rows.push({ t: "text", text: `RNC ${formatId(inv.issuer.rnc)}`, align: "center" });
  rows.push({ t: "text", text: inv.issuer.direccion, align: "center" });
  rows.push({ t: "rule", ch: "=" });
  rows.push({ t: "text", text: "*** PRUEBA ***", align: "center", bold: true, big: true });
  rows.push({ t: "text", text: TEST_MARKER, align: "center", bold: true });
  rows.push({ t: "rule", ch: "=" });
  rows.push({ t: "text", text: DOC_TITLE[inv.docType], align: "center", bold: true });
  rows.push({ t: "kv", k: "e-NCF", v: meta.encf });
  if (meta.fechaVencimientoSecuencia) rows.push({ t: "kv", k: "Vence secuencia", v: isoToDgii(meta.fechaVencimientoSecuencia) });
  rows.push({ t: "kv", k: "Fecha", v: isoToDgii(inv.issueDate) });
  if (inv.buyer?.razonSocial) rows.push({ t: "text", text: `Cliente: ${inv.buyer.razonSocial}` });
  if (inv.buyer?.rnc) rows.push({ t: "text", text: `RNC/Cédula: ${formatId(inv.buyer.rnc)}` });
  rows.push({ t: "rule" });
  inv.lines.forEach((l, idx) => {
    rows.push({ t: "text", text: l.name, bold: true });
    rows.push({ t: "kv", k: `  ${l.quantity} x ${formatPriceDisplay(l.unitPrice)}`, v: money(t.lines[idx]!.amountCents) });
  });
  rows.push({ t: "rule" });
  const g = t.groups;
  if (g.ITBIS18.lineCount) rows.push({ t: "kv", k: "Gravado 18%", v: money(g.ITBIS18.baseCents) });
  if (g.ITBIS16.lineCount) rows.push({ t: "kv", k: "Gravado 16%", v: money(g.ITBIS16.baseCents) });
  if (g.ITBIS0.lineCount) rows.push({ t: "kv", k: "Gravado 0%", v: money(g.ITBIS0.baseCents) });
  if (g.EXENTO.lineCount) rows.push({ t: "kv", k: "Exento", v: money(g.EXENTO.baseCents) });
  if (g.ITBIS18.lineCount) rows.push({ t: "kv", k: "ITBIS 18%", v: money(g.ITBIS18.itbisCents) });
  if (g.ITBIS16.lineCount) rows.push({ t: "kv", k: "ITBIS 16%", v: money(g.ITBIS16.itbisCents) });
  rows.push({ t: "kv", k: "TOTAL RD$", v: money(t.montoTotal), bold: true });
  rows.push({ t: "kv", k: "Pago", v: PAYMENT_ES[inv.payment] });
  if (inv.dueDate) rows.push({ t: "kv", k: "Pagar antes de", v: isoToDgii(inv.dueDate) });
  rows.push({ t: "rule" });
  rows.push({ t: "qr", data: i.qrUrl });
  rows.push({ t: "text", text: "Código de seguridad", align: "center" });
  rows.push({ t: "text", text: i.securityCode, align: "center", bold: true, big: true });
  rows.push({ t: "text", text: `Firmado: ${formatDgiiDateTime(meta.signedAt)}`, align: "center" });
  rows.push({ t: "rule" });
  rows.push({ t: "text", text: "Firma con certificado de prueba.", align: "center" });
  rows.push({ t: "text", text: "Sin validez ante la DGII.", align: "center" });
  rows.push({ t: "feed", n: 3 });
  return rows;
}

// ---------------------------------------------------------------------------
// Wrapping (code points, not UTF-16 units)
// ---------------------------------------------------------------------------

export function wrap(text: string, cols: number): string[] {
  const out: string[] = [];
  let line = "";
  const push = () => {
    out.push(line);
    line = "";
  };
  for (const word of text.split(" ")) {
    let w = word;
    while ([...w].length > cols) {
      if (line) push();
      const cps = [...w];
      out.push(cps.slice(0, cols).join(""));
      w = cps.slice(cols).join("");
    }
    const lineLen = [...line].length;
    if (line === "") line = w;
    else if (lineLen + 1 + [...w].length <= cols) line += ` ${w}`;
    else {
      push();
      line = w;
    }
  }
  if (line !== "" || out.length === 0) push();
  return out;
}

function kvLines(k: string, v: string, cols: number): string[] {
  const kl = [...k].length;
  const vl = [...v].length;
  if (kl + 1 + vl <= cols) return [k + " ".repeat(cols - kl - vl) + v];
  return [...wrap(k, cols), " ".repeat(Math.max(0, cols - vl)) + v];
}

function align(line: string, cols: number, a: "left" | "center" | "right"): string {
  const len = [...line].length;
  if (a === "left" || len >= cols) return line;
  const pad = a === "center" ? Math.floor((cols - len) / 2) : cols - len;
  return " ".repeat(pad) + line;
}

/** Plain-text preview. QR rows print as "[QR]" plus the URL, wrapped. */
export function renderTicketText(rows: Row[], cols = 32): string {
  const out: string[] = [];
  for (const r of rows) {
    switch (r.t) {
      case "text":
        for (const l of wrap(r.text, cols)) out.push(align(l, cols, r.align ?? "left"));
        break;
      case "kv":
        out.push(...kvLines(r.k, r.v, cols));
        break;
      case "rule":
        out.push((r.ch ?? "-").repeat(cols));
        break;
      case "qr":
        out.push(align("[ CÓDIGO QR ]", cols, "center"));
        out.push(...wrap(r.data, cols));
        break;
      case "feed":
        for (let i = 0; i < r.n; i++) out.push("");
        break;
    }
  }
  return out.join("\n");
}

export function qrSvg(data: string, cellSize = 3): string {
  const qr = qrcode(0, "M");
  qr.addData(data, "Byte");
  qr.make();
  return qr.createSvgTag({ cellSize, margin: 2, scalable: true });
}

/** HTML preview: monospace text plus an inline SVG QR with a text alternative. Everything is escaped. */
export function renderTicketHtml(rows: Row[], cols = 32): string {
  const parts: string[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (buf.length) parts.push(`<pre class="ticket-text" lang="es-DO">${escapeHtml(buf.join("\n"))}</pre>`);
    buf = [];
  };
  for (const r of rows) {
    if (r.t === "qr") {
      flush();
      parts.push(
        `<figure class="ticket-qr"><div role="img" aria-label="Código QR de consulta del comprobante (prueba, no enviado a la DGII)">${qrSvg(r.data)}</div></figure>`,
      );
    } else {
      buf.push(renderTicketText([r], cols));
    }
  }
  flush();
  return `<div class="ticket" data-cols="${cols}">${parts.join("")}</div>`;
}

// ---------------------------------------------------------------------------
// ESC/POS
// Command bytes follow the Epson ESC/POS reference (ESC @, ESC t, ESC a, ESC E, GS !, GS ( k, GS V).
// NOT VERIFIED on a physical printer in this step: golden tests pin the bytes, a real print is a Step 4/5 check.
// ---------------------------------------------------------------------------

/** CP858 (code page 19 on Epson-compatible printers) bytes for the characters Spanish needs. */
const CP858: Record<string, number> = {
  "Ç": 0x80, "ü": 0x81, "é": 0x82, "â": 0x83, "ä": 0x84, "à": 0x85, "å": 0x86, "ç": 0x87, "ê": 0x88, "ë": 0x89,
  "è": 0x8a, "ï": 0x8b, "î": 0x8c, "ì": 0x8d, "Ä": 0x8e, "Å": 0x8f, "É": 0x90, "ô": 0x93, "ö": 0x94, "ò": 0x95,
  "û": 0x96, "ù": 0x97, "Ö": 0x99, "Ü": 0x9a, "£": 0x9c, "á": 0xa0, "í": 0xa1, "ó": 0xa2, "ú": 0xa3, "ñ": 0xa4,
  "Ñ": 0xa5, "ª": 0xa6, "º": 0xa7, "¿": 0xa8, "®": 0xa9, "¬": 0xaa, "½": 0xab, "¼": 0xac, "¡": 0xad, "«": 0xae,
  "»": 0xaf, "Á": 0xb5, "Â": 0xb6, "À": 0xb7, "©": 0xb8, "¢": 0xbd, "¥": 0xbe, "Ã": 0xc7, "ã": 0xc6, "Ê": 0xd2,
  "Ë": 0xd3, "È": 0xd4, "€": 0xd5, "Í": 0xd6, "Î": 0xd7, "Ï": 0xd8, "Ó": 0xe0, "ß": 0xe1, "Ô": 0xe2, "Ò": 0xe3,
  "Õ": 0xe5, "õ": 0xe4, "Ú": 0xe9, "Û": 0xea, "Ù": 0xeb, "ý": 0xec, "Ý": 0xed, "°": 0xf8, "±": 0xf1,
};

export function encodeCp858(s: string): number[] {
  const out: number[] = [];
  for (const ch of s.normalize("NFC")) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x20 && cp < 0x7f) out.push(cp);
    else if (CP858[ch] !== undefined) out.push(CP858[ch]!);
    else out.push(0x3f); // "?"
  }
  return out;
}

export interface EscPosOptions {
  /** 58 mm paper: 32 columns, 80 mm: 48 columns. */
  paper?: 58 | 80;
  /** Printer-native QR module size (dots). */
  qrModuleSize?: number;
}

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

export function renderEscPos(rows: Row[], opts: EscPosOptions = {}): Uint8Array {
  const paper = opts.paper ?? 58;
  const cols = paper === 58 ? 32 : 48;
  const out: number[] = [];
  const bytes = (...b: number[]) => out.push(...b);
  const text = (s: string) => out.push(...encodeCp858(s));
  const setAlign = (a: "left" | "center" | "right") => bytes(ESC, 0x61, a === "left" ? 0 : a === "center" ? 1 : 2);

  bytes(ESC, 0x40); // ESC @ initialize
  bytes(ESC, 0x74, 19); // ESC t 19: code page CP858
  for (const r of rows) {
    switch (r.t) {
      case "text": {
        const big = r.big === true;
        const lineCols = big ? Math.floor(cols / 2) : cols;
        setAlign(r.align ?? "left");
        bytes(ESC, 0x45, r.bold ? 1 : 0);
        bytes(GS, 0x21, big ? 0x11 : 0x00);
        for (const l of wrap(r.text, lineCols)) {
          text(l);
          bytes(LF);
        }
        bytes(GS, 0x21, 0x00, ESC, 0x45, 0x00);
        setAlign("left");
        break;
      }
      case "kv": {
        bytes(ESC, 0x45, r.bold ? 1 : 0);
        for (const l of kvLines(r.k, r.v, cols)) {
          text(l);
          bytes(LF);
        }
        bytes(ESC, 0x45, 0x00);
        break;
      }
      case "rule":
        text((r.ch ?? "-").repeat(cols));
        bytes(LF);
        break;
      case "qr": {
        const data = encodeCp858(r.data); // URL is ASCII
        const size = opts.qrModuleSize ?? (paper === 58 ? 4 : 6);
        setAlign("center");
        bytes(GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00); // model 2
        bytes(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, size); // module size
        bytes(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31); // error correction M (49)
        const len = data.length + 3;
        bytes(GS, 0x28, 0x6b, len & 0xff, (len >> 8) & 0xff, 0x31, 0x50, 0x30, ...data); // store data
        bytes(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30); // print
        bytes(LF);
        setAlign("left");
        break;
      }
      case "feed":
        bytes(ESC, 0x64, Math.min(r.n, 255)); // ESC d n
        break;
    }
  }
  bytes(GS, 0x56, 0x42, 0x03); // GS V 66 3: feed and partial cut
  return Uint8Array.from(out);
}

export function toHex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(" ");
}
