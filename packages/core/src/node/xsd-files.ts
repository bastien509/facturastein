import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { XsdSchemas } from "../xsd";

/** Node-only helper: reads the official XSDs from data/dgii/xsd (the engine itself does no I/O). */
export function loadOfficialXsds(dir: string): XsdSchemas {
  return {
    31: readFileSync(resolve(dir, "e-CF 31 v.1.0.xsd"), "utf8"),
    32: readFileSync(resolve(dir, "e-CF 32 v.1.0.xsd"), "utf8"),
  };
}
