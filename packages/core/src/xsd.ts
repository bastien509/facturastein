import { validateXML } from "xmllint-wasm";
import type { DocType } from "./invoice";

/**
 * Load-time fix for the official e-CF 31 schema (docs/research.md 2.2, data/dgii/xsd/SOURCES.md):
 * line 476 declares name=" IndicadorServicioTodoIncluidoType" with a leading space, which libxml2 rejects.
 * We trim whitespace inside name="..." attributes. The stored file is never edited.
 */
export function normalizeXsd(xsdText: string): string {
  return xsdText.replace(/^\uFEFF/, "").replace(/\bname="\s*([^"]*?)\s*"/g, 'name="$1"');
}

export interface XsdSchemas {
  31: string;
  32: string;
}

export interface XsdResult {
  valid: boolean;
  errors: string[];
}

/**
 * Validates signed e-CF documents against the official schema for their type.
 * Pass several documents of the same type to validate them in one libxml2 run (much faster).
 * IMPORTANT: validate the SIGNED document. The schema requires one extra element after FechaHoraFirma.
 */
export async function validateEcfBatch(docs: string[], docType: DocType, schemas: XsdSchemas): Promise<XsdResult[]> {
  if (docs.length === 0) return [];
  const res = await validateXML({
    xml: docs.map((contents, i) => ({ fileName: `doc${i}.xml`, contents })),
    schema: [{ fileName: "ecf.xsd", contents: normalizeXsd(schemas[docType]) }],
  });
  const byDoc: XsdResult[] = docs.map(() => ({ valid: true, errors: [] }));
  for (const e of res.errors) {
    const m = e.loc ? /^doc(\d+)\.xml$/.exec(e.loc.fileName) : null;
    if (m) {
      const r = byDoc[Number(m[1])]!;
      r.valid = false;
      r.errors.push(e.message);
    } else {
      // A schema-level failure (not tied to one document) invalidates everything.
      for (const r of byDoc) {
        r.valid = false;
        r.errors.push(e.rawMessage || e.message);
      }
    }
  }
  if (!res.valid && byDoc.every((r) => r.valid)) {
    for (const r of byDoc) {
      r.valid = false;
      r.errors.push(res.rawOutput.trim() || "xmllint reported the batch as invalid");
    }
  }
  return byDoc;
}

export async function validateEcf(xml: string, docType: DocType, schemas: XsdSchemas): Promise<XsdResult> {
  return (await validateEcfBatch([xml], docType, schemas))[0]!;
}
