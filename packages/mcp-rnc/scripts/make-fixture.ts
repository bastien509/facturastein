// Writes data/fixtures/rnc-sample.txt: a SYNTHETIC registry in DGII's exact format (pipe, no header, latin-1,
// CRLF, 11 fields, one record broken by a line break, one bad check digit). No real taxpayer appears here.
// The 999xxxxx prefix keeps the IDs out of the real RNC ranges used by DGII. Run: npx tsx packages/mcp-rnc/scripts/make-fixture.ts
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { makeCedula, makeRnc } from "@facturastein/core";

const row = (id: string, razon: string, comercial: string, actividad: string, inicio: string, estado: string, regimen: string) =>
  [id, razon, comercial, actividad, " ", " ", " ", " ", inicio, estado, regimen].join("|");

const rows = [
  row(makeRnc("99900001"), "COLMADO DOÑA CARMEN SRL", "COLMADO DOÑA CARMEN", "VENTA AL POR MENOR EN COLMADOS", "12/03/2009", "ACTIVO", "NORMAL"),
  row(makeRnc("99900002"), "FERRETERIA JUAN SRL", "FERRETERIA JUAN", "VENTA DE ARTICULOS DE FERRETER", "05/08/2015", "ACTIVO", "NORMAL"),
  row(makeRnc("99900003"), "SALON BELLEZA LA ROSA EIRL", "", "SALONES DE BELLEZA", "21/01/2019", "ACTIVO", "RST"),
  row(makeRnc("99900004"), "DISTRIBUIDORA EL CIBAO SAS", "DISTRIBUIDORA CIBAO", "VENTA AL POR MAYOR DE ALIMENTO", "30/06/2011", "SUSPENDIDO", "NORMAL"),
  row(makeRnc("99900005"), "PANADERIA SANTIAGO SRL", "PAN SANTIAGO", "ELABORACION DE PRODUCTOS DE PA", "", "CESE TEMPORAL", "NORMAL"),
  // Business name with an embedded line break (DGII has 22 such records): the loader must join the two lines.
  [makeRnc("99900006"), "COMERCIAL LOS", "REYES SRL|COMERCIAL REYES|COMERCIO AL POR MENOR| | | | |02/02/2020|ACTIVO|NORMAL"].join("|").replace("LOS|", "LOS\r\n"),
  // In the registry although the check digit fails (DGII has a few legacy IDs like this).
  row(`99900007${(Number(makeRnc("99900007").slice(-1)) + 1) % 10}`, "SERVICIOS ANTIGUOS SRL", "", "OTRAS ACTIVIDADES DE SERVICIOS", "01/01/1999", "ACTIVO", "NORMAL"),
  // A cédula (natural person): the server must never return this name.
  row(makeCedula("9990000003"), "PERSONA FICTICIA DE PRUEBA", "", "SERVICIOS PROFESIONALES", "10/10/2010", "ACTIVO", "NORMAL"),
];
const out = resolve(import.meta.dirname, "../../../data/fixtures/rnc-sample.txt");
writeFileSync(out, Buffer.from(rows.join("\r\n") + "\r\n", "latin1"));
console.log(`wrote ${out}`);
