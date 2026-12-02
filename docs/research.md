# FACTURASTEIN research notes (Step 1)

All research was done on **2026-12-01** (machine clock, UTC) for the Kiroween 2026 hackathon (category Frankenstein).
Every claim below names its source. Where I could not read or verify something, it says **NOT VERIFIED**.

Conventions:

- "PDF p.N" is the physical page of the downloaded PDF file (what a PDF viewer shows). Printed footers differ by a small offset in some documents (Formato: printed = physical - 1; Informe Técnico: printed = physical - 4; Firmado: printed = physical - 1).
- Quotes are short and translated or paraphrased from Spanish.
- No real taxpayer names or IDs from the RNC dataset appear in this repo.

---

## 1. Downloaded sources

Base page (documentation index, fetched 2026-12-01):
https://dgii.gov.do/cicloContribuyente/facturacion/comprobantesFiscalesElectronicosE-CF/Paginas/documentacionSobreE-CF.aspx

All files live under
`https://dgii.gov.do/cicloContribuyente/facturacion/comprobantesFiscalesElectronicosE-CF/Documentacin%20sobre%20eCF/` (note the real folder name has no "o": `Documentacin`).

| File | Folder on DGII site | DGII "Modificado" | Downloaded | Stored at |
|---|---|---|---|---|
| e-CF 31 v.1.0.xsd | Documentación Técnica (XSD) | 16/10/2025 | 2026-12-01 | `data/dgii/xsd/` (committed) |
| e-CF 32 v.1.0.xsd | Documentación Técnica (XSD) | 16/10/2025 | 2026-12-01 | `data/dgii/xsd/` (committed) |
| RFCE 32 v.1.0.xsd | Documentación Técnica (XSD) | 20/06/2023 | 2026-12-01 | `data/dgii/xsd/` (committed) |
| Formato Comprobante Fiscal Electrónico (e-CF) V1.0.pdf (87 pp., "Versión 1.0 \| Octubre 2025") | Formatos XML | 30/10/2025 | 2026-12-01 | `data/dgii/pdf/` (ignored) |
| Formato Resumen Factura Consumo Electrónica v1.0.pdf | Formatos XML | 19/08/2020 | 2026-12-01 | `data/dgii/pdf/` (ignored) |
| Firmado de e-CF.pdf | Instructivos sobre Facturación Electrónica | 22/11/2023 | 2026-12-01 | `data/dgii/pdf/` (ignored) |
| Descripcion Tecnica Servicios DGII.pdf | Informe y Descripción Técnica | 29/05/2026 | 2026-12-01 | `data/dgii/pdf/` (ignored) |
| Informe Técnico e-CF v1.0.pdf | Informe y Descripción Técnica | 16/10/2026 | 2026-12-01 | `data/dgii/pdf/` (ignored) |
| Representación Impresa (Modelos ilustrativos).pdf | Informe y Descripción Técnica | 22/04/2025 | 2026-12-01 | `data/dgii/pdf/` (ignored) |

Per-file URLs and SHA-256 hashes of the XSDs: `data/dgii/xsd/SOURCES.md`.
Text extraction was done with `pdftotext -layout` (poppler, present on this machine). Tables with merged cells extract imperfectly, so required-field lists below were derived from the XSD (`minOccurs`) and cross-checked against the PDF obligation codes.

Other sources used:

- Marco legal index (list of Avisos): https://dgii.gov.do/cicloContribuyente/facturacion/comprobantesFiscalesElectronicosE-CF/Paginas/marcoLegal.aspx
- Aviso 14-25: https://dgii.gov.do/publicacionesOficiales/avisosInformativos/Documents/2025/14-25.pdf
- Aviso 06-26: https://dgii.gov.do/publicacionesOficiales/avisosInformativos/Documents/2026/06-26.pdf
- Aviso 12-25 (large/medium taxpayers, for context): https://dgii.gov.do/publicacionesOficiales/avisosInformativos/Documents/2025/12-25.pdf
- Aviso 14-26 (large local/medium, exclusive e-CF): https://dgii.gov.do/publicacionesOficiales/avisosInformativos/Documents/2026/14-26.pdf (scanned image, **cannot read**)
- Ley 32-23: https://dgii.gov.do/legislacion/leyesTributarias/Documents/Otras%20Leyes%20de%20Inter%c3%a9s/32-23.pdf (scanned image, **cannot read**)
- Decreto 587-24: https://dgii.gov.do/legislacion/decretos/Documents/2024/Decreto587-24.pdf (scanned image, **cannot read**)

---

## 2. e-CF format, types 31 and 32

### 2.1 Document types

Formato PDF p.3: 31 = Factura de Crédito Fiscal Electrónica, 32 = Factura de Consumo Electrónica (others: 33, 34, 41, 43, 44, 45, 46, 47, out of scope).
Obligation codes (Formato PDF p.5): 0 = does not apply, 1 = mandatory, 2 = conditional, 3 = optional.

### 2.2 XSD findings that change the design (verified by running libxml2 through `xmllint-wasm` 5.3.0)

1. **No `targetNamespace`.** The root is `<ECF>` with no namespace (XSD line 2-3). Our XML must not declare a default namespace on `ECF`.
2. **The schema requires exactly one extra element after `FechaHoraFirma`.** XSD line 426-427: `FechaHoraFirma` (1..1) is followed by `<xs:any processContents="skip" minOccurs="1" maxOccurs="1"/>`. This slot is for `<Signature>`. An unsigned document fails validation (`Missing child element(s)`); a document with any signature element passes. **Consequence: XSD validation must run on the signed document** (or on an unsigned document with a placeholder, which is weaker).
3. **The e-CF 31 XSD does not compile in libxml2 as published.** Line 476 declares `name=" IndicadorServicioTodoIncluidoType"` (leading space); the reference on line 18 cannot resolve. .NET parsers tolerate it, libxml2 does not. The 32 and RFCE XSDs compile. Fix: trim whitespace inside `name="..."` at load time, never edit the stored file.
4. **`<ECF>` allows no attributes.** `xml-crypto` adds `Id="_0"` to the root by default and the XSD then fails (`attribute 'Id' is not allowed`). Use an empty-URI reference (`isEmptyUri: true`), which is also what DGII requires (`Reference URI=""`).
5. **Element order is enforced (`xs:sequence`).** The builder must emit elements in XSD order.
6. Dates: `dd-MM-yyyy` (pattern in `FechaValidationType`); `FechaHoraFirma`: `dd-MM-yyyy HH:mm:ss` (`DateTimeValidationType`). Money: up to 16 integer digits and 2 decimals, no thousands separator, dot decimal (`Decimal18D1or2...`, Formato PDF p.6). Unit price allows 4 decimals (`Decimal20D1or4`). `RNCValidationType` = 9 or 11 digits. `eNCF` = 13 alphanumeric characters. Phone pattern `\d{3}-\d{3}-\d{4}`.

Sources: `data/dgii/xsd/e-CF 31 v.1.0.xsd`, `e-CF 32 v.1.0.xsd`; run on 2026-12-01 (spike in a scratch folder, not kept in the repo; it will become a real test in Step 2).

### 2.3 Required fields, type 31 (Factura de Crédito Fiscal)

Derived from `minOccurs=1` in `e-CF 31 v.1.0.xsd` and matched with PDF code `1` (Formato PDF p.6-9, p.19-26, p.36-37).

| Section | Tag | Rule |
|---|---|---|
| Encabezado | `Version` | `1.0` |
| IdDoc | `TipoeCF` | `31` |
| IdDoc | `eNCF` | 13 chars, e.g. `E310000000001` (letter E + type + 10-digit sequence; example in Firmado PDF p.6 and DT p.40) |
| IdDoc | `FechaVencimientoSecuencia` | `dd-MM-yyyy`, mandatory for 31, not allowed for 32 |
| IdDoc | `TipoIngresos` | `01`..`06` (01 = operating income) |
| IdDoc | `TipoPago` | `1` contado, `2` crédito, `3` gratuito (gratuito is not valid for crédito fiscal, Formato PDF p.9) |
| Emisor | `RNCEmisor`, `RazonSocialEmisor`, `DireccionEmisor`, `FechaEmision` | all required |
| Comprador | `RNCComprador`, `RazonSocialComprador` | both required for 31 |
| Totales | `MontoTotal` | required. Taxed invoices also need `MontoGravadoTotal`, `MontoGravadoI1`, `ITBIS1`, `TotalITBIS`, `TotalITBIS1` (conditional, code 2) |
| DetallesItems/Item (1..1000) | `NumeroLinea`, `IndicadorFacturacion`, `NombreItem`, `IndicadorBienoServicio`, `CantidadItem`, `PrecioUnitarioItem`, `MontoItem` | all required per line |
| root | `FechaHoraFirma` | required |
| root | signature element | required by the `xs:any` slot (see 2.2) |

Optional but used by us: `FormaPago` table (`TablaFormasPago`, 1..7 entries; 1 efectivo, 2 cheque/transferencia/depósito, 3 tarjeta, 4 venta a crédito, 5 bonos, 6 permuta, 7 nota de crédito, 8 otras; Formato PDF p.9-10), `UnidadMedida`, `FechaLimitePago` (conditional on TipoPago = 2), `Emisor/NombreComercial`, `TablaTelefonoEmisor`.

`IndicadorFacturacion` (Formato PDF p.37): 0 no facturable, 1 ITBIS 18%, 2 ITBIS 16%, 3 ITBIS 0%, 4 exento. `IndicadorBienoServicio`: 1 bien, 2 servicio.

### 2.4 Required fields, type 32 (Factura de Consumo)

Differences from 31 (XSD diff of the two files, confirmed by PDF code `0` for `FechaVencimientoSecuencia`, Formato PDF p.7):

- `FechaVencimientoSecuencia` **does not exist** in the 32 schema. Emitting it fails validation.
- `Comprador` element is still required (1..1), but all its children are optional: `RNCComprador`, `IdentificadorExtranjero`, `RazonSocialComprador`. An empty `<Comprador/>` is valid. For a consumer invoice under RD$250,000 the buyer RNC is optional (Informe Técnico PDF p.33, footnote 42).
- No retention/perception totals (`TotalITBISRetenido`, `TotalISRRetencion`, `TotalITBISPercepcion`, `TotalISRPercepcion`) and no `Retencion` block in items. The 32 schema adds a `Mineria` item block (irrelevant for us).
- Everything else required is the same as in 2.3.

**Consumer invoices below RD$250,000 (important for colmados):** the e-CF is kept by the issuer and DGII receives only a *Resumen de Factura de Consumo Electrónica* (RFCE), via a separate service. Sources: Informe Técnico PDF p.9-10 and p.17-18 (section 9, "Factura de Consumo Electrónica menor a DOP$250 mil"); Descripción Técnica PDF p.15-19 (table of contents). Max lines: 10,000 for these invoices versus 1,000 for the rest (Informe Técnico PDF p.32). RFCE required fields (`RFCE 32 v.1.0.xsd`): `Version`, `IdDoc` (`TipoeCF`, `eNCF`, `TipoIngresos`, `TipoPago`), `Emisor` (`RNCEmisor`, `RazonSocialEmisor`, `FechaEmision`), `Comprador` (empty allowed), `Totales/MontoTotal`, `CodigoSeguridadeCF`. The RFCE has no `Signature` slot in its XSD, so the summary is not signed the same way; its security code is the first 6 characters of the full e-CF `SignatureValue` (see 2.8). We will generate the RFCE XML as a bonus artifact only if time allows (see tasks).

### 2.5 ITBIS rates

Formato PDF p.20-22 (rows 93-103) and p.37:

- Rate 1: 18% (`ITBIS1`, `MontoGravadoI1`, `TotalITBIS1`, `IndicadorFacturacion=1`)
- Rate 2: 16% (`ITBIS2`, ..., `IndicadorFacturacion=2`)
- Rate 3: 0% (`ITBIS3`, ..., `IndicadorFacturacion=3`)
- Exempt: `MontoExento`, `IndicadorFacturacion=4`
- Tag value for rate fields is an integer percentage (`<ITBIS1>18</ITBIS1>`, XSD `Integer2ValidationType`).

Formulas (Formato PDF p.20-26):

- `MontoGravadoI1` = sum of `MontoItem` of lines with indicator 1, minus global discounts plus global surcharges. If `IndicadorMontoGravado = 1` (line amounts include ITBIS), divide that sum by (1 + rate).
- `TotalITBIS1` = `MontoGravadoI1` x 18%. Same for rate 2 and 3.
- `TotalITBIS` = `TotalITBIS1` + `TotalITBIS2` + `TotalITBIS3`.
- `MontoTotal` = `MontoGravadoTotal` + `MontoExento` + `TotalITBIS` + additional taxes (we have none).
- `MontoGravadoTotal` = `MontoGravadoI1` + `MontoGravadoI2` + `MontoGravadoI3`.

The XSD has **no per-line ITBIS amount**; ITBIS is computed per rate group, not per line.

### 2.6 Rounding and tolerance

- Rounding (Informe Técnico PDF p.23, section 13 "Regla de Redondeo"): numeric fields allow at most 2 decimals. The third decimal rounds the second: below 5 keep, 5 or more increment. Examples in the document: 750.5212 -> 750.52, 750.5276 -> 750.53. This is **round half up on the third decimal**, applied to the value as written, so implementation must avoid binary floating point (use integer cents or a decimal type).
- Exceptions with more decimals (footnote 19): `PrecioUnitarioItem` (4 decimals), `TipoCambio` (4), `Subcantidad` (3).
- Tolerance (Informe Técnico PDF p.22, section 12 "Regla de tolerancia. Cuadratura"): DGII accepts +/- 1 unit (peso) per detail line between `price x quantity` and `MontoItem`, and a global tolerance on the total equal to the number of detail lines. Beyond that the e-CF is "Aceptado Condicional". Our engine targets **zero difference**, so the tolerance is not used; the property tests assert exact equality.
- Not found in the documents I read: whether `MontoItem` itself must be rounded before summing. Decision (to be covered by tests): `MontoItem = round2(CantidadItem x PrecioUnitarioItem)`; group sums use these rounded values.

### 2.7 XMLDSig requirements

Source: Firmado de e-CF.pdf (22/11/2023), PDF p.3-4 (description and sample structure), p.4-5 (C# method), p.6-9 (TypeScript with node-forge), p.15-17 (Java).

| Item | Required value | Where |
|---|---|---|
| Signature kind | enveloped; `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">` is appended as the **last child of `<ECF>`** | p.4, TS example `agregarEstructuraFirma` inserts before `</ECF>` (p.8) |
| Reference | `URI=""` (whole document), blank on purpose | p.3 |
| Transform | `http://www.w3.org/2000/09/xmldsig#enveloped-signature` | p.4, p.8 |
| Canonicalization | `http://www.w3.org/TR/2001/REC-xml-c14n-20010315` (Canonical XML 1.0, inclusive, without comments). The sample on p.4 has typos (`RECxml-c14n`); C#/Java/TS code on p.5-9 and p.15 use the correct URI | p.4-8, p.15 (`CanonicalizationMethod.INCLUSIVE`) |
| SignatureMethod | `http://www.w3.org/2001/04/xmldsig-more#rsa-sha256` (RSA + SHA-256). The sample on p.4 prints `xmldsigmore`, a typo | p.5-6, p.9, p.15 |
| DigestMethod | `http://www.w3.org/2001/04/xmlenc#sha256` | p.4-6, p.9 |
| KeyInfo | `<X509Data><X509Certificate>` with the base64 DER certificate (no PEM header lines) | p.4, p.8 |
| Mandatory | "mandatory to use SHA-256 for signature and digest" | p.3 |

Test certificate: DGII's own sample shows a certificate string starting with `DGIITEST...` (p.4), confirming that test certificates are normal for sample work. Real emission needs a certificate from an authority accepted by DGII; **NOT VERIFIED** which ones, and out of scope (honesty rule).

Spike result (2026-12-01, `xml-crypto` 6.4.0, `node-forge` 1.4.4, Node 22.13.1): generated a 2048-bit RSA self-signed test certificate, signed a minimal type 31 document with the parameters above, produced exactly the structure of the DGII sample (`Reference URI=""`, enveloped transform, c14n 1.0, `rsa-sha256`, `xmlenc#sha256`), validated against the e-CF 31 XSD (after the name fix) with `valid=true`, verified OK, and changing one text node (`Arroz` -> `Arrox`) made verification fail.

### 2.8 Security code (`código de seguridad`) and QR URL

Sources: Informe Técnico PDF p.11 (footnote 5), p.36-38 (section 18.2.3 "Datos adicionales para incluirse en la RI"); Descripción Técnica PDF p.40-43.

- **Código de seguridad** = "the first six (6) digits of the hash generated in the `SignatureValue` of the digital signature" (Informe Técnico p.37). It is printed in words under the QR. The documents do **not** define "hash" any further. **DOCUMENTED ASSUMPTION, not confirmed by DGII (NOT VERIFIED against a DGII-issued sample):** take the first 6 characters of the base64 text of `<SignatureValue>`. DGII's examples (`dcp79q`, `uabnyh`) are lowercase, so an additional lowercase conversion may be intended; keep this behind one function and a documented open question.
- **Signing date** printed as `dd-MM-yyyy HH:mm:ss` (Informe Técnico p.37).
- **QR version 8**, minimum 22 x 22 mm with 3 mm margin, lower-left of the printed document (Informe Técnico p.36-37; DT p.40, 42). A thermal ticket cannot meet the 2 cm / 22 mm placement rule for A4 documents exactly; we scale to the printer width and say so.
- **QR URL for e-CF (type 31, and type 32 at RD$250,000 or more)**, DT p.40-41, production host `https://ecf.dgii.gov.do/ecf/consultatimbre`, certification `.../certecf/...`, pre-certification `.../testecf/...`:
  `https://ecf.dgii.gov.do/testecf/consultatimbre?rncemisor=130000001&rnccomprador=130000002&encf=e310000000001&fechaemision=10-10-2020&montototal=02.11&fechafirma=10-10-2020%2009:00:00&codigoseguridad=dcp79q`
  Parameters: RncEmisor, RncComprador, ENCF, FechaEmision (dd-MM-yyyy), MontoTotal (`XXXX.XX`), FechaFirma (`dd-MM-yyyy HH:mm:ss`, space encoded as `%20`), CodigoSeguridad. The Informe Técnico (p.37) shows the same parameters in CamelCase and `ConsultaTimbre`; DGII documents both spellings. We follow DT (lowercase), as it is "the URL expected when reading the QR".
- **QR URL for type 32 below RD$250,000 (RFCE)**, DT p.42-43, host `https://fc.dgii.gov.do/{ecf|certecf|testecf}/consultatimbrefc`:
  `https://fc.dgii.gov.do/testecf/consultatimbrefc?rncemisor=131880738&encf=e320000000064&montototal=6225.09&codigoseguridad=uabnyh`
  Parameters: RNCEmisor, e-NCF, MontoTotal, CodigoSeguridad only.
- Honesty consequence: because we send nothing to DGII, scanning our QR returns "e-CF not found" on the DGII service. We use the `testecf` host and print a visible "PRUEBA / NO ENVIADO A DGII" line on every ticket.

### 2.9 Printed representation (RI) content

Informe Técnico p.34-38 and `Representación Impresa (Modelos ilustrativos).pdf` (models 2.2 and 2.3 show the consumer invoice below RD$250,000, including a continuous-paper (ticket) layout). The ticket must show, at minimum: issuer name and RNC, document type in words, e-NCF, issue date, buyer data when present, lines, ITBIS and total, QR, security code in words, signing date. Exact required print fields are marked `I` or `P` in column "I" of the Formato PDF (legend p.5). A field-by-field mapping is a Step 2 task.

---

## 3. Ley 32-23 mandatory dates for small and micro taxpayers

Primary sources I could read:

- **Aviso 14-25** (issued 3 June 2025), https://dgii.gov.do/publicacionesOficiales/avisosInformativos/Documents/2025/14-25.pdf: under the implementation calendar in numeral 3 of article 37 of Ley 32-23, "the last deadline for mandatory incorporation vence el **15 de mayo de 2026**", for taxpayers classified as **Micro, Pequeños, No Clasificados** and other state entities. After the deadline, taxpayers that have not completed the process incur the infractions in article 26 (numerals 1, 2, 8, 9, 10, 13, 14, 15, 16), with sanctions in articles 27, 28 and 29.
- **Aviso 06-26** (issued 6 May 2026), https://dgii.gov.do/publicacionesOficiales/avisosInformativos/Documents/2026/06-26.pdf: for Pequeños, Micros and No Clasificados whose limit is 15 May 2026, DGII grants an exceptional, generalized administrative extension of **six (6) months counted from that date**, automatic, no request needed. After it, non-implementers face the sanctions of article 27, for the infractions in article 26.
- **Derived date:** the Aviso does not print the end date. Six months from 15 May 2026 is **15 November 2026**. DGII itself uses that date: https://dgii.gov.do/noticias/Paginas/-100-mil-contribuyentes-ya-son-emisoreselectronicos.aspx (search snippet: "el próximo 15 de noviembre de 2026 vence la prórroga otorgada a los pequeños, micro y no clasificados").

What happened after 15 November 2026 (secondary sources, **not primary legal documents**; I did not find a new published Aviso number):

- 16 Nov 2026: DGII said it would not apply fines, penalties or blocking for now, while saying the law did not allow another general extension (art. 37 of Ley 32-23; art. 8 of Reglamento 587-24 says the extension is single and at most six months). Source: Diario Libre, https://diariolibre.com/economia/finanzas/2026/11/17/dgii-ampliara-plazo-para-facturacion-electronica/3723073 (fetched 2026-12-01).
- 17 Nov 2026: DGII announced it would extend the term for micro and small taxpayers "by instruction of the Executive branch" and publish the new date and criteria by 30 Nov. Same source.
- Late Nov 2026: DGII said that in the **first quarter of 2027** it will announce the new terms for colmados, small, micro and unclassified taxpayers, after consulting sectors; about 175,000 taxpayers were incorporated by 27 Nov; the free invoicer ("Facturador Gratuito") exists. Sources: https://teleradioamerica.com/2026/11/fijaran-nuevos-plazos-de-facturacion-electronica-en-2027/ and https://rccnoticias.com.do/dgii-anunciara-nuevos-plazos-de-facturacion-electronica-en-2-602224/ (fetched 2026-12-01).

**Summary for the product story:** statutory deadline 15 May 2026 (Aviso 14-25); extended to 15 Nov 2026 (Aviso 06-26); since 16 Nov 2026 DGII is not fining colmados and has promised new dates in Q1 2027. Docs and the demo must not claim a hard deadline that is "coming"; say that the extension ended on 15 Nov 2026 and DGII has announced a new calendar for Q1 2027 (**NOT VERIFIED in a primary DGII document**).

I could not read: the text of Ley 32-23 itself (scanned image PDF, no OCR available here), Decreto 587-24, and Aviso 14-26. Article numbers above come from the Avisos and the press, not from the law text.

---

## 4. Public RNC dataset

- URL: https://dgii.gov.do/app/WebApps/Consultas/RNC/DGII_RNC.zip
- Downloaded 2026-12-01 22:48 UTC. HTTP 200, `application/x-zip-compressed`, **23,044,973 bytes** (zip). SHA-256 `efc3d2cbd966caf1f8fd952c7fcd7968277bdd645c6c2e0be15315c9a4242fab`.
- Contents: one file, `TMP/DGII_RNC.TXT`, **91,723,836 bytes**, timestamp inside the zip 2026-11-21 02:00 (the data is about 10 days old).
- Format: delimited text, **pipe `|`**, **no header**, record terminator CRLF, **no BOM** (the first bytes are digits).
- Encoding: **not UTF-8** (invalid continuation byte at offset 69) and **not valid cp1252** (byte 0x90 is undefined there). It decodes cleanly as **ISO-8859-1 (latin-1)**. Treat it as latin-1.
- **Correction (2026-12-01, Step 3, measured by the loader):** 16 records are broken, not 22. Some span **three** physical lines (pipe counts 1+1+8), so the 43 short lines are 16 records. Total = 799,842 complete + 16 joined = 799,858 records (one is the 8-digit anomaly). The estimate below assumed two lines per broken record.
- Rows: **799,886 physical lines**. 799,842 lines have exactly 11 fields. 44 lines (22 records) are broken by an embedded line break inside a text field, so a parser must join physical lines until it has 10 pipes. Estimated records: 799,864.
- Columns (11, positions 0-10). Names are **inferred** from content because there is no header or documentation in the zip:

| # | Inferred name | Observed content |
|---|---|---|
| 0 | `rnc` | 9 digits (506,402 rows) or 11 digits (293,439 rows, these are cédulas of natural persons) plus 1 anomalous 8-digit value. Unique on every row. |
| 1 | `razon_social` | business or person name, up to 65 chars |
| 2 | `nombre_comercial` | empty in 350,087 rows, up to 60 chars |
| 3 | `actividad_economica` | 1,925 distinct values, truncated at 30 characters, empty in 24,119 rows |
| 4-7 | unused | always a single space |
| 8 | `fecha_inicio_operaciones` | `dd/mm/yyyy`, empty in 67,839 rows |
| 9 | `estado` | `ACTIVO` 386,718; `SUSPENDIDO` 325,447; `DADO DE BAJA` 74,989; `CESE TEMPORAL` 11,152; `ANULADO` 1,260; `RECHAZADO` 276 |
| 10 | `regimen_pagos` | `NORMAL` 763,532; `RST` 36,310 |

- **Privacy:** 293,439 rows are 11-digit cédulas with names of natural persons. The file is public, but it is personal data. Rules for this project: never commit it, never use it in demos, tests or screenshots (use a synthetic fixture with valid check digits), and make the MCP server omit natural-person names from `search_by_name`.
- `.gitignore` contains `data/rnc/`. The extracted file and the zip are on this machine only.

Script plan (implemented in Step 3, `scripts/fetch-rnc.mjs`, Node 20+, no dependencies besides `node:zlib`/a zip reader):

1. Download `DGII_RNC.zip` to `data/rnc/` with a `User-Agent` header; write to a `.part` file, then rename.
2. Print and store size and SHA-256 in `data/rnc/MANIFEST.json` (not committed).
3. Extract `TMP/DGII_RNC.TXT` to `data/rnc/DGII_RNC.txt`.
4. Build `data/rnc/index.json`-style compact index: decode latin-1, join broken records, keep `rnc`, `razon_social`, `estado`, `regimen_pagos`, `actividad_economica`.
5. Print row count, count of malformed lines, and check-digit pass rate as a self-test.
6. Idempotent: skip download if the SHA-256 in the manifest matches and `--force` is not given. Never run in CI; CI and demos use `data/fixtures/rnc-sample.txt` (synthetic).

---

## 5. Check-digit algorithms

### RNC (9 digits)

Source: python-stdnum, `stdnum/do/rnc.py` (LGPL-2.1+ code, used here only as a description of the algorithm, no code is copied): https://github.com/arthurdejong/python-stdnum/blob/master/stdnum/do/rnc.py ; docs: https://arthurdejong.org/python-stdnum/doc/1.20/stdnum.do.rnc.html

```
weights = [7, 9, 8, 6, 5, 4, 3, 2]          # applied to digits 1..8
r  = (sum(weights[i] * digit[i]) for i in 0..7) mod 11
dv = (10 - r) mod 9 + 1                      # equivalently: r=0 -> 2, r=1 -> 1, otherwise 11 - r
valid iff digit[9] == dv
```

### Cédula (11 digits)

Source: python-stdnum, `stdnum/do/cedula.py`, which validates with the Luhn algorithm: https://github.com/arthurdejong/python-stdnum/blob/master/stdnum/do/cedula.py

```
for i in 0..9: p = digit[i] * (1 if i is even else 2); if p > 9: p -= 9; total += p
valid iff (10 - total mod 10) mod 10 == digit[10]
```

### Empirical check against the DGII dataset (2026-12-01)

I implemented both algorithms in a throwaway script and ran them over the downloaded file:

- 9-digit RNC: **506,397 valid of 506,402** (99.999%). 5 invalid.
- 11-digit cédula: **293,405 valid of 293,439** (99.988%). 34 invalid.
- 1 row with an 8-digit identifier.

So both algorithms match the real data. The failures show that the registry contains a few legacy or erroneous IDs: `validate_id` must report "check digit invalid" and `rnc_lookup` must still be able to say "found in registry although the check digit fails" (an honest answer; do not hide it).

### Finding: the RNC check does NOT reject every single-digit change

The invariant "the validator rejects every single-digit change" is true for cédulas and **false for RNCs**. Tested on 2026-12-01 with random valid numbers:

- Cédula (Luhn): 0 of 1,980,000 single-digit substitutions stayed valid. Luhn catches every single-digit substitution by construction.
- RNC (mod 11): **52,133 of 1,620,000 (3.2%)** single-digit substitutions in positions 1-8 stayed valid. Changing the check digit (position 9) is always rejected.
- Cause: `dv = (10 - r) mod 9 + 1` maps the remainders r=0 and r=9 to the same digit (2), and r=1 and r=10 to the same digit (1). A change whose weighted delta moves r between those pairs is invisible.

Decision for Step 2: the property test states the true invariant. RNC: "a change of the check digit is always rejected; a change of digit i in positions 1-8 is rejected if and only if dv(r') differs from dv(r)". Cédula: "every single-digit change is rejected". User-facing text must say the validator "detects most typing errors", not "all". This amends the invariant in the brief; the user confirms at the approval gate.

---

## 6. Kiro capabilities on THIS machine (checked 2026-12-01)

| Question | Finding | How I checked |
|---|---|---|
| Kiro IDE version | **1.5.44** (commit `0f234d03...`, x64), `C:\Users\admin\AppData\Local\Programs\Kiro\bin\kiro` | `kiro --version` |
| Is **Kiro CLI** (`kiro-cli`) installed? | **No.** `kiro-cli` is not on PATH, and I found no `kiro-cli*` under `~/.local`, `AppData\Local`, or `C:\Program Files\KiroCrew`. The `kiro` command on PATH is the IDE launcher (`kiro --help` lists editor options and `--agents`, no chat subcommand). `~/.kiro/crew/.kiro_cli_setup_complete` exists and contains `complete`, but that is a Crew setup marker, not a CLI binary. | `which kiro-cli`, file search, `kiro --help` |
| **Kiro Crew** installed? | **Yes: kirocrew 0.13.1**, installed at `C:\Program Files\KiroCrew\` (desktop app `KiroCrew.exe` plus Python backend). The CLI wrapper is `C:\Program Files\KiroCrew\resources\backend-dist\kirocrew-backend\bin\kirocrew.cmd` (also `~/.kiro/crew/kirocrew-bin/kirocrew.cmd`). It is **not on PATH** in this shell and does not run through `cmd //c` quoting; it ran through PowerShell. | `powershell -Command "& '...\kirocrew.cmd' --version"` printed `kirocrew 0.13.1` |
| Crew state | `kirocrew agent list` shows two Crew agents (Bots): `default` (template `kirocrew`) and `mate` (template `mate`). `~/.kiro/crew/crew-teams/` is **empty**. Crew data home: `~/.kiro/crew` (config, memory db, `members/`, `skills/`, `apps/`). | `kirocrew agent list`; directory listing |
| How a "crew of agents" is defined | In this version a crew member ("Bot") is a **Crew agent** (name, workspace, memory store, model) that points to a **Kiro agent template** (`--kiro-agent`). Templates are JSON files in `~/.kiro/agents/` (13 shipped: `kirocrew`, `kirocrew-worker`, `kirocrew-conductor`, `kirocrew-research`, `kirocrew-team-lead`, `kirocrew-security-conductor`, ...). Commands (from `~/.kiro/crew/skills/kirocrew-commands/SKILL.md`): `kirocrew agent create --name NAME --kiro-agent TEMPLATE --workspace default`, `kirocrew agent update`, `kirocrew agent list`, `kirocrew spawn run [--async] [--agent TEMPLATE] [--crew NAME] [--model ID] "task"`, `kirocrew spawn list`, `kirocrew run TASK.md`, `kirocrew gateway` (dashboard + schedulers, default port 5476). A **team/conductor pattern** ships as templates (`kirocrew-conductor`, `kirocrew-team-lead`, `kirocrew-worker`) that dispatch sessions per work item. There is **no declarative "crew file" format** that I could find; a crew for this project = N agent templates + N Bots + a manifest/doc that says who does what. | `kirocrew --help`-style reads of SKILL.md, `spawn run --help`, `agent list` |
| Custom agent format this version loads | JSON, same shape as the shipped ones. Keys seen in `~/.kiro/agents/kirocrew-research.json`: `name`, `description`, `model`, `tools`, `allowedTools`, `resources` (e.g. `file://.kiro/steering/**/*.md`), `includeMcpJson`, `hooks`, `prompt`, `mcpServers`, `permissions`. The Kiro IDE extension (1.5.44) also reads **workspace agents from `.kiro/agents/`** (string in the bundle: "a workspace agent defined under .kiro/agents"), alongside `.kiro/steering`, `.kiro/skills`, `.kiro/specs`, `.kiro/hooks`, `.kiro/powers`, `.kiro/workflows` and `AGENTS.md`. **NOT OBSERVED:** that the IDE actually lists a JSON file I place in `.kiro/agents/`. That is verified in Step 3 and written to the journal. | `~/.kiro/agents/*.json`; grep of `extensions/kiro.kiro-agent/dist/extension.js` |
| **Powers** | The powers framework exists in this IDE build (code handles `POWER.md`, `mcp.json`, `steering/` per power; registry under `~/.kiro/powers/`). On this machine `~/.kiro/powers/` contains only an empty `registries/` folder: **no power is installed**, and the resource catalogue offered to me in this session lists no powers. I cannot browse the powers catalogue from a shell. Candidates to look for in the IDE's Powers panel (Step 2/3, **availability NOT VERIFIED**): a testing power (Vitest/Jest/fast-check), an MCP-builder power, a docs/Markdown power. If none exists, we author a small **local power** (`POWER.md` + `mcp.json` + `steering/`) for FACTURASTEIN itself (DGII e-CF rules + the RNC MCP server), which is also a legitimate "real use". | folder listing; grep of the extension bundle |
| Hooks | `.kiro/hooks` is supported by the IDE; I (the agent) have a `createHook` tool. Hooks are planned for Step 2. | tool list; bundle grep |
| MCP config locations | `~/.kiro/settings/mcp.json` does **not exist** (only `mcp.lock` and `permissions.yaml`); workspace `.kiro/settings/mcp.json` is the planned location. | directory listing |
| Spec session store | `~/.kiro/spec-sessions/` exists (Kiro specs are used on this machine). | directory listing |
| Sub-agents from this session | `invoke_sub_agent` can start `kirocrew-*` agents, `general-task-execution` and `semantic_reviewer`. Whether a workspace agent from `.kiro/agents/` becomes invocable: **NOT OBSERVED**. | tool description |

Side finding: `kirocrew` printed WARNING lines about a truncated tail in `~/.kiro/crew/security_events.jsonl` and an enum violation in its config. They did not stop the command. I did not touch those files.

---

## 7. Library spike (decision input for design.md)

All run on Node 22.13.1 / Windows, 2026-12-01, in a scratch folder outside the repo.

| Need | Package | Version | License | Result |
|---|---|---|---|---|
| XSD validation in pure JS/WASM (no Java, no native build) | `xmllint-wasm` | 5.3.0 | MIT | Validates the DGII XSDs after the name fix. Reports libxml2 messages. |
| XMLDSig sign/verify (enveloped, c14n 1.0, rsa-sha256) | `xml-crypto` | 6.4.0 | MIT | Produces the DGII structure; verify OK; tamper detected. Needs `isEmptyUri: true`. |
| Test certificate generation (X.509 self-signed, PKCS#12 optional) | `node-forge` | 1.4.4 | BSD-3-Clause OR GPL-2.0 (we use it under BSD-3-Clause) | 2048-bit key generated in about 70 ms; self-signed cert accepted by `xml-crypto`. DGII's own TypeScript sample uses `node-forge` too (Firmado PDF p.6). |
| Property-based testing | `fast-check` | 4.11.0 | MIT | Installs; used from Step 2. |
| MCP server SDK | `@modelcontextprotocol/sdk` | 1.32.2 | MIT | version read from the npm registry; not run yet. |

Environment quirk, for the journal: in this shell, an ES-module script that imports packages from `node_modules` and whose promise rejects can end with the message `stdout is not a tty` and no other output. CommonJS scripts with `fs.writeSync(2, ...)` logging worked. Root cause not investigated. Use CommonJS or file-redirected output when debugging, and keep this in mind for Step 2 tooling (vitest runs separately and is not expected to be affected).

---

## 8. Open items (not verified, need a decision or a source)

1. **Hackathon rules page** (https://kiroween.devpost.com/rules) returned HTTP 403 to my fetcher. I could not read the "Kiro questions" that `docs/KIRO.md` must answer. Only secondary facts: submission period 30 Oct - 4 Dec 2026, new projects only, video under 3 minutes (https://kiroween.devpost.com/ search snippet; https://dev.to/brian_mk/decoding-kiroween-4nm for the 2025 edition). **The user should paste the rules text.**
2. Exact meaning of "hash" in the security code (2.8).
3. Whether DGII requires or tolerates the RFCE for our demo (we never send, so only the printed code matters).
4. Which certificate authorities DGII accepts (not needed for a test certificate).
5. Powers availability (6).
6. Ley 32-23 / Decreto 587-24 text (scanned).
7. Official `eNCF` structure beyond the 13-character pattern: the examples are `E` + two-digit type + ten digits.
