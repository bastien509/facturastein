/**
 * RNC (9 digits, mod 11) and cédula (11 digits, Luhn) validators. docs/research.md section 5.
 * Exported as `@facturastein/core/ids` so the MCP server can use it without the rest of the engine.
 */

export type IdKind = "rnc" | "cedula" | "invalid";

export interface IdCheck {
  kind: IdKind;
  normalized: string;
  checkDigitValid: boolean;
  reason?: string;
}

const RNC_WEIGHTS = [7, 9, 8, 6, 5, 4, 3, 2] as const;

/** Strip hyphens, spaces and dots. Does not validate. */
export function normalizeId(input: string): string {
  return input.replace(/[\s.\-]/g, "");
}

/** Check digit for the first 8 digits of an RNC. */
export function rncCheckDigit(first8: string): number {
  if (!/^[0-9]{8}$/.test(first8)) throw new RangeError("rncCheckDigit needs 8 digits");
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(first8[i]) * RNC_WEIGHTS[i]!;
  const r = sum % 11;
  return ((10 - r) % 9 + 9) % 9 + 1; // (10 - r) mod 9 + 1, safe for r = 10
}

/** Check digit for the first 10 digits of a cédula (Luhn, weights 1,2,1,2...). */
export function cedulaCheckDigit(first10: string): number {
  if (!/^[0-9]{10}$/.test(first10)) throw new RangeError("cedulaCheckDigit needs 10 digits");
  let total = 0;
  for (let i = 0; i < 10; i++) {
    let p = Number(first10[i]) * (i % 2 === 0 ? 1 : 2);
    if (p > 9) p -= 9;
    total += p;
  }
  return (10 - (total % 10)) % 10;
}

export function isValidRnc(id: string): boolean {
  return /^[0-9]{9}$/.test(id) && rncCheckDigit(id.slice(0, 8)) === Number(id[8]);
}

export function isValidCedula(id: string): boolean {
  return /^[0-9]{11}$/.test(id) && cedulaCheckDigit(id.slice(0, 10)) === Number(id[10]);
}

export function checkId(input: string): IdCheck {
  const normalized = normalizeId(input);
  if (!/^[0-9]+$/.test(normalized)) {
    return { kind: "invalid", normalized, checkDigitValid: false, reason: "Solo debe tener números, guiones o espacios." };
  }
  if (normalized.length === 9) {
    const ok = isValidRnc(normalized);
    return ok
      ? { kind: "rnc", normalized, checkDigitValid: true }
      : { kind: "rnc", normalized, checkDigitValid: false, reason: "El dígito verificador del RNC no coincide." };
  }
  if (normalized.length === 11) {
    const ok = isValidCedula(normalized);
    return ok
      ? { kind: "cedula", normalized, checkDigitValid: true }
      : { kind: "cedula", normalized, checkDigitValid: false, reason: "El dígito verificador de la cédula no coincide." };
  }
  return { kind: "invalid", normalized, checkDigitValid: false, reason: "Un RNC tiene 9 dígitos y una cédula 11." };
}

/** 101123456 -> "1-01-12345-6"; 00112345678 -> "001-1234567-8". Other input is returned unchanged. */
export function formatId(input: string): string {
  const n = normalizeId(input);
  if (/^[0-9]{9}$/.test(n)) return `${n[0]}-${n.slice(1, 3)}-${n.slice(3, 8)}-${n[8]}`;
  if (/^[0-9]{11}$/.test(n)) return `${n.slice(0, 3)}-${n.slice(3, 10)}-${n[10]}`;
  return input;
}

/** Builds a valid RNC from 8 digits. Used by fixtures and generators. */
export function makeRnc(first8: string): string {
  return first8 + String(rncCheckDigit(first8));
}

/** Builds a valid cédula from 10 digits. Used by fixtures and generators. */
export function makeCedula(first10: string): string {
  return first10 + String(cedulaCheckDigit(first10));
}
