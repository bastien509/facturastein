// WEB-7: the session's invoices live in this browser only (IndexedDB). The server stores nothing.
// Amounts are integer cents kept as strings and summed with BigInt: no floating point anywhere.
import type { IssuedInvoice } from "./api";

export interface LedgerRow {
  encf: string;
  docType: 31 | 32;
  issueDate: string;
  buyer: string;
  totalCents: string;
  itbisCents: string;
  itbis18Cents: string;
  itbis16Cents: string;
  exentoCents: string;
  gravadoCents: string;
  savedAt: number;
}

const DB = "facturastein";
const STORE = "invoices";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "encf" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const r = run(db.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export const toRow = (i: IssuedInvoice): LedgerRow => ({
  encf: i.encf,
  docType: i.docType,
  issueDate: i.issueDate,
  buyer: i.buyerName ?? "Consumidor final",
  totalCents: i.totals.totalCents,
  itbisCents: i.totals.itbisCents,
  itbis18Cents: i.totals.itbis18Cents,
  itbis16Cents: i.totals.itbis16Cents,
  exentoCents: i.totals.exentoCents,
  gravadoCents: i.totals.gravadoCents,
  savedAt: Date.now(),
});

export const ledger = {
  async all(): Promise<LedgerRow[]> {
    try {
      return (await tx<LedgerRow[]>("readonly", (s) => s.getAll())).sort((a, b) => a.savedAt - b.savedAt);
    } catch {
      return []; // private mode or blocked storage: the dashboard just starts empty
    }
  },
  async add(row: LedgerRow) {
    try {
      await tx("readwrite", (s) => s.put(row));
    } catch {
      /* not fatal: the invoice was still issued and can be downloaded */
    }
  },
  async clear() {
    try {
      await tx("readwrite", (s) => s.clear());
    } catch {
      /* ignore */
    }
  },
};

export function summarize(rows: LedgerRow[]) {
  const sum = (k: keyof LedgerRow, f: (r: LedgerRow) => boolean = () => true) =>
    rows.filter(f).reduce((a, r) => a + BigInt(r[k] as string), 0n);
  return {
    count: rows.length,
    count31: rows.filter((r) => r.docType === 31).length,
    count32: rows.filter((r) => r.docType === 32).length,
    subtotal: sum("gravadoCents") + sum("exentoCents"),
    itbis18: sum("itbis18Cents"),
    itbis16: sum("itbis16Cents"),
    itbis: sum("itbisCents"),
    total: sum("totalCents"),
    total31: sum("totalCents", (r) => r.docType === 31),
    total32: sum("totalCents", (r) => r.docType === 32),
  };
}

/** RD$1,234.56 from integer cents (BigInt, no floats). */
export function money(cents: bigint): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}RD$${whole}.${(abs % 100n).toString().padStart(2, "0")}`;
}

const csvCell = (v: string) => (/[",\n]/.test(v) || /^[=+\-@]/.test(v) ? `"${v.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : v);
const dec = (c: string) => money(BigInt(c)).replace("RD$", "").replace(/,/g, "");

const CSV_HEAD = {
  es: ["e-NCF", "Tipo", "Fecha", "Comprador", "Subtotal", "ITBIS 18%", "ITBIS 16%", "ITBIS total", "Total", "Estado"],
  en: ["e-NCF", "Type", "Date", "Buyer", "Subtotal", "ITBIS 18%", "ITBIS 16%", "ITBIS total", "Total", "Status"],
};

export function toCsv(rows: LedgerRow[], lang: "es" | "en" = "es"): string {
  const head = CSV_HEAD[lang];
  const body = rows.map((r) =>
    [r.encf, String(r.docType), r.issueDate, r.buyer, dec((BigInt(r.gravadoCents) + BigInt(r.exentoCents)).toString()), dec(r.itbis18Cents), dec(r.itbis16Cents), dec(r.itbisCents), dec(r.totalCents), lang === "en" ? "TEST - NOT SENT TO DGII" : "PRUEBA - NO ENVIADO A DGII"]
      .map(csvCell)
      .join(","),
  );
  return [head.join(","), ...body].join("\r\n") + "\r\n";
}
