// RNC registry: loads DGII's public RNC file (or the synthetic fixture) into memory.
// Format facts are in docs/research.md section 4 (pipe-delimited, no header, latin-1, CRLF, 22 records
// broken by an embedded line break). Privacy rule (R 4): cédulas (11 digits) belong to natural persons,
// so we keep only that they exist, never their names.
import { readFileSync } from "node:fs";
import { checkId, normalizeId, type IdKind } from "@facturastein/core";

export interface RncRecord {
  id: string;
  razonSocial: string;
  nombreComercial?: string;
  actividad?: string;
  estado?: string;
  regimen?: string;
}

export interface RncLookup {
  found: boolean;
  id: string;
  kind: IdKind;
  checkDigitValid: boolean;
  /** Only for 9-digit RNCs (legal entities and businesses). Never for cédulas. */
  razonSocial?: string;
  nombreComercial?: string;
  estado?: string;
  regimen?: string;
  actividad?: string;
  /** Honest note, e.g. "in the registry although the check digit fails". */
  note?: string;
  source: string;
}

export interface RegistryStats {
  physicalLines: number;
  records: number;
  rncRecords: number;
  cedulas: number;
  joinedBrokenRecords: number;
  skippedMalformed: number;
  loadMs: number;
}

const FIELDS = 11; // 10 pipes per record

export class RncRegistry {
  private readonly byRnc = new Map<string, RncRecord>();
  private readonly cedulas = new Set<string>();
  readonly stats: RegistryStats;

  private constructor(
    readonly source: string,
    text: string,
  ) {
    const t0 = performance.now();
    const lines = text.split(/\r?\n/);
    let pending = "";
    let pendingLines = 0;
    let joined = 0;
    let skipped = 0;
    let records = 0;
    for (const line of lines) {
      const candidate = pending === "" ? line : `${pending} ${line}`;
      const pipes = candidate.split("|").length - 1;
      if (pipes < FIELDS - 1 && candidate.trim() !== "") {
        // A text field contained a line break: keep joining physical lines until the record is complete.
        pending = candidate;
        pendingLines++;
        continue;
      }
      if (pendingLines > 0) joined++; // this record spanned more than one physical line
      pending = "";
      pendingLines = 0;
      if (candidate.trim() === "") continue;
      const f = candidate.split("|").map((s) => s.trim());
      const id = f[0] ?? "";
      if (!/^\d{9}$|^\d{11}$/.test(id)) {
        skipped++;
        continue;
      }
      records++;
      if (id.length === 11) {
        this.cedulas.add(id);
        continue;
      }
      const opt = (s: string | undefined) => (s !== undefined && s !== "" ? s : undefined);
      this.byRnc.set(id, {
        id,
        razonSocial: f[1] ?? "",
        nombreComercial: opt(f[2]),
        actividad: opt(f[3]),
        estado: opt(f[9]),
        regimen: opt(f[10]),
      });
    }
    this.stats = {
      physicalLines: lines.length,
      records,
      rncRecords: this.byRnc.size,
      cedulas: this.cedulas.size,
      joinedBrokenRecords: joined,
      skippedMalformed: skipped,
      loadMs: Math.round(performance.now() - t0),
    };
  }

  /** Loads a DGII-format file. The real file is latin-1; the fixture is plain ASCII/latin-1 too. */
  static fromFile(path: string, source: string): RncRegistry {
    return new RncRegistry(source, readFileSync(path).toString("latin1"));
  }

  static fromText(text: string, source: string): RncRegistry {
    return new RncRegistry(source, text);
  }

  lookup(input: string): RncLookup {
    const check = checkId(input);
    const id = normalizeId(input);
    const base = { id: check.normalized || id, kind: check.kind, checkDigitValid: check.checkDigitValid, source: this.source };
    if (id.length === 11) {
      const found = this.cedulas.has(id);
      return { ...base, found, note: "Cédula de persona física: por privacidad no se muestra el nombre." };
    }
    const rec = this.byRnc.get(id);
    if (rec === undefined) return { ...base, found: false };
    const note = check.checkDigitValid ? undefined : "Está en el registro de la DGII aunque el dígito verificador no cuadra.";
    const { id: _ignored, ...fields } = rec;
    return { ...base, found: true, ...fields, ...(note !== undefined ? { note } : {}) };
  }

  /** Legal entities only (9-digit RNCs), accent-insensitive, query of 3+ characters, at most 10 results. */
  searchByName(query: string, limit = 10): Array<Pick<RncRecord, "id" | "razonSocial" | "estado">> {
    const q = fold(query);
    if (q.length < 3) return [];
    const out: Array<Pick<RncRecord, "id" | "razonSocial" | "estado">> = [];
    for (const r of this.byRnc.values()) {
      if (fold(r.razonSocial).includes(q) || (r.nombreComercial !== undefined && fold(r.nombreComercial).includes(q))) {
        out.push({ id: r.id, razonSocial: r.razonSocial, estado: r.estado });
        if (out.length >= Math.min(Math.max(limit, 1), 10)) break;
      }
    }
    return out;
  }
}

function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
}
