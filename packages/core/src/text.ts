/**
 * Text hygiene for anything that ends up inside an e-CF.
 * Rules (tech.md): strip control characters, escape XML in the serializer (not here),
 * cap lengths to the XSD limits. Length is counted in code points, as libxml2 does.
 */

// C0/C1 controls, DEL, the non-characters U+FFFE/U+FFFF, and lone surrogates are not legal in XML 1.0.
const ILLEGAL = /[\u0000-\u001F\u007F-\u009F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Canonical text: NFC, illegal characters removed, whitespace runs collapsed to one space, trimmed. */
export function cleanText(input: string): string {
  return input
    .replace(ILLEGAL, " ")
    .normalize("NFC")
    .replace(/\s+/gu, " ")
    .trim();
}

export function codePointLength(s: string): number {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function escapeHtml(s: string): string {
  return escapeXml(s);
}
