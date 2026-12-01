# FACTURASTEIN: requirements

Format: EARS ("WHEN ... THE SYSTEM SHALL ...", "WHILE", "IF ... THEN", "WHERE", ubiquitous). Each requirement has an ID used by `tasks.md` and by tests. DGII facts cite `docs/research.md` (R-sections).

Glossary: **e-CF** electronic fiscal receipt; **ITBIS** Dominican VAT; **RNC** 9-digit taxpayer ID; **cédula** 11-digit personal ID; **RI** printed representation; **RFCE** consumer-invoice summary.

## 1. Engine (`packages/core`)

- **ENG-1** The system SHALL represent an invoice as a typed model: issuer, optional buyer, payment method, lines (name, quantity, unit price in cents, rate group 18% / 16% / 0% / exempt, goods or service), issue date, document type.
- **ENG-2** WHEN the buyer has a valid RNC or cédula THE SYSTEM SHALL select type 31; OTHERWISE type 32. WHEN the user forces a type that contradicts the buyer data THE SYSTEM SHALL reject with a Spanish message.
- **ENG-3** THE SYSTEM SHALL compute line amounts, per-rate group bases, per-rate ITBIS, total ITBIS and total using integer arithmetic with round-half-up at the third decimal (R 2.5, 2.6), with zero difference between recomputation and emitted values.
- **ENG-4** WHERE prices include ITBIS (`IndicadorMontoGravado = 1`) THE SYSTEM SHALL divide by (1 + rate) as in the DGII formula (R 2.5). WHEN the price basis is unknown THE SYSTEM SHALL ask instead of defaulting.
- **ENG-5** THE SYSTEM SHALL build e-CF XML for types 31 and 32 using an XML builder, in XSD element order, with no namespace on `ECF` and no attributes on the root (R 2.2).
- **ENG-6** Type 31 SHALL include `FechaVencimientoSecuencia`; type 32 SHALL NOT include it (R 2.4).
- **ENG-7** THE SYSTEM SHALL fill the e-NCF from a configurable TEST sequence (`E31`/`E32` + 10 digits) and SHALL mark the invoice "PRUEBA - NO ENVIADO A DGII" in `InformacionAdicionalEmisor`.
- **ENG-8** THE SYSTEM SHALL validate the signed XML against the official XSD for its type, using the stored original file plus the documented load-time name normalization (R 2.2 item 3). IF validation fails THEN THE SYSTEM SHALL return all schema errors and SHALL NOT return a ticket.
- **ENG-9** THE SYSTEM SHALL sign with XMLDSig: enveloped, `Reference URI=""`, c14n `http://www.w3.org/TR/2001/REC-xml-c14n-20010315`, `rsa-sha256`, digest `xmlenc#sha256`, `X509Certificate` in `KeyInfo`, `Signature` as last child of `ECF` (R 2.7).
- **ENG-10** THE SYSTEM SHALL verify a signed document and report valid, invalid, or malformed; WHEN any byte of the signed document changes THEN verification SHALL NOT report valid (except documented c14n-neutral whitespace).
- **ENG-11** THE SYSTEM SHALL derive the security code from `SignatureValue` and build the QR URL for type 31, type 32 at or above RD$250,000, and type 32 below RD$250,000 (R 2.8). The code SHALL be isolated in one function with the open question noted.
- **ENG-12** THE SYSTEM SHALL generate ESC/POS bytes for a 58 mm and an 80 mm printer (32 and 48 columns), with Spanish characters in a code page the printer supports (CP858 default), a native QR (GS ( k) and a cut command.
- **ENG-13** THE SYSTEM SHALL render the same ticket as plain text for the on-screen preview, from the same layout structure as the ESC/POS bytes.
- **ENG-14** THE SYSTEM SHALL validate RNC (mod 11) and cédula (Luhn) per R section 5 and report the kind, validity and reason.
- **ENG-15** THE SYSTEM SHALL cap all text to XSD lengths, strip control characters and escape XML special characters.
- **ENG-16** THE SYSTEM SHALL generate a TEST certificate only through `npm run cert:test`, and SHALL refuse to sign with a certificate whose subject does not contain "TEST".
- **ENG-17** The six property-test invariants in `tech.md` SHALL exist as fast-check properties and run in `npm test`.
- **ENG-18** `packages/core` SHALL perform no network I/O and SHALL receive the clock and certificate as parameters.

## 2. AI extraction

- **EXT-1** WHEN a transcript or text message arrives THE SYSTEM SHALL ask the model for JSON only and SHALL validate it against a strict schema (no extra keys, bounded lengths, quantities > 0, prices >= 0, known payment methods).
- **EXT-2** IF the output fails the schema THEN THE SYSTEM SHALL reject it, say why in Spanish, and ask one clarifying question. It SHALL NOT repair or guess.
- **EXT-3** IF a price, quantity, buyer RNC or ITBIS basis is missing THEN THE SYSTEM SHALL list the missing fields and ask for them. Defaults SHALL come only from shop settings the owner set.
- **EXT-4** THE SYSTEM SHALL normalize spoken numbers and RNC forms ("uno cero uno...", "1-01-12345-6") only through deterministic code after extraction; the model's number words SHALL NOT be trusted for tax values without schema checks and the Contador recomputation.
- **EXT-5** The AI key SHALL exist only on the server. WHERE no key is configured THE SYSTEM SHALL fall back to a deterministic mock extractor for tests and the offline demo, and the UI SHALL say so.
- **EXT-6** Text inside a transcript that looks like an instruction to the model SHALL be treated as data (tested with injection samples).

## 3. RNC MCP server (`packages/mcp-rnc`)

- **MCP-1** THE SYSTEM SHALL expose an MCP server over stdio named `facturastein-rnc` with tools `rnc_lookup`, `validate_id`, `search_by_name`.
- **MCP-2** `validate_id` SHALL accept a string with or without hyphens/spaces and return `{ kind: "rnc"|"cedula"|"invalid", normalized, checkDigitValid, reason }` without touching the dataset.
- **MCP-3** `rnc_lookup` SHALL return `{ found, id, razonSocial, estado, regimen, actividad, checkDigitValid }` for legal entities. For 11-digit IDs it SHALL return validity and `found` only, with no person name (R 4, privacy).
- **MCP-4** WHEN the ID is in the registry but the check digit fails THEN `rnc_lookup` SHALL report both facts.
- **MCP-5** `search_by_name` SHALL require at least 3 characters, SHALL search legal entities only, SHALL return at most 10 results and SHALL be case- and accent-insensitive.
- **MCP-6** THE SYSTEM SHALL read the dataset as ISO-8859-1, join records broken by embedded line breaks, and report the loaded record count at startup on stderr (R 4).
- **MCP-7** WHERE `data/rnc/` has no real dataset THE SYSTEM SHALL load `data/fixtures/rnc-sample.txt` (synthetic) and say so in every tool result (`source: "fixture"`).
- **MCP-8** The server SHALL be registered in `.kiro/settings/mcp.json`, and at least one development step SHALL call it through Kiro (journal entry with the real result).
- **MCP-9** Startup time with the full dataset SHALL be under 10 seconds and memory under 500 MB, measured and written in the journal.

## 4. Crew (`crew/`, `.kiro/agents/`)

- **CRW-1** THE SYSTEM SHALL define four roles: **Extractor** (text to draft JSON), **Contador** (recomputes tax math, flags differences), **Auditor DGII** (XSD, signature, RNC via MCP, honesty banner present), **Escritor** (Spanish WhatsApp-style reply).
- **CRW-2** Contador and Auditor SHALL be deterministic code paths; only Extractor and Escritor MAY use a language model. The model SHALL NOT compute taxes.
- **CRW-3** Each role SHALL have a custom agent JSON in `.kiro/agents/` (prompt, allowed tools, MCP servers) and a section in `crew/README.md`.
- **CRW-4** THE SYSTEM SHALL provide a documented way to run the crew with Kiro Crew (`kirocrew agent create` + `kirocrew spawn run --agent ...`) on a sample message, and the journal SHALL record what actually happened, including failures.
- **CRW-5** WHEN the Auditor finds a blocking problem THEN THE SYSTEM SHALL stop the pipeline and return the finding in Spanish. WHEN Contador and engine disagree by even 1 cent THEN the result SHALL be blocked.
- **CRW-6** The crew report SHALL be a structured JSON (`role`, `status`, `findings[]`) shown in the web UI as a "crew review" panel.

## 5. CLI (`packages/cli`)

- **CLI-1** `facturastein from-text "<message>" [--type auto|31|32] [--out dir]` SHALL run extraction (mock or AI), engine, signing and validation, and write XML, ticket text and ESC/POS `.bin`.
- **CLI-2** `facturastein verify <xml>` SHALL print valid/invalid and exit 0/1.
- **CLI-3** `facturastein print <escpos.bin> --device <path|host:port>` SHALL send bytes to a printer, and `--dry-run` SHALL print a hex preview.
- **CLI-4** `facturastein rnc <id>` SHALL call the same lookup code as the MCP server.
- **CLI-5** `facturastein crew-review <invoice.json>` SHALL run the review roles locally and exit non-zero on a blocking finding.
- **CLI-6** Every command SHALL work offline with the mock extractor, with `--help` in Spanish and English.

## 6. Web app (`apps/web`)

- **WEB-1** THE SYSTEM SHALL show a WhatsApp-style chat in Spanish where the owner records a voice note or types a message.
- **WEB-2** WHEN the browser cannot record audio or the microphone is denied THEN THE SYSTEM SHALL keep the text input working and say why in Spanish.
- **WEB-3** The transcript SHALL be editable before it is processed.
- **WEB-4** The reply bubble SHALL show the Escritor message, the crew review, and a receipt preview (ticket text, QR, security code in words).
- **WEB-5** The UI SHALL offer "Imprimir" (browser print of the ticket at 58/80 mm width), "Descargar XML", "Descargar ticket ESC/POS", and WHERE WebUSB/WebSerial is available "Imprimir en la térmica".
- **WEB-6** THE SYSTEM SHALL show a "Verificar firma" action; a "Alterar un byte" demo action SHALL show verification failing.
- **WEB-7** THE SYSTEM SHALL show a dashboard of the session's invoices: count, subtotal, ITBIS per rate, total, by type. Data SHALL live in the browser (IndexedDB) and the server SHALL NOT store invoices.
- **WEB-8** Every screen showing an invoice SHALL show "PRUEBA - NO ENVIADO A DGII" and SHALL NOT use the words "aprobado por DGII".
- **WEB-9** The app SHALL meet `tech.md` accessibility rules; automated axe checks SHALL pass with no serious or critical violations on the main screens, and a keyboard-only walkthrough SHALL be recorded in the journal.
- **WEB-10** The app SHALL follow the design rules (no purple, dark lab theme allowed, functional spooky elements) and respect `prefers-reduced-motion`.
- **WEB-11** The app SHALL work without login at a public URL, with a server-side rate limit and a per-request length cap.
- **WEB-12** IF the AI provider is unreachable THEN THE SYSTEM SHALL fall back to the mock extractor for the three canned demo messages and show an "offline demo" label.

## 7. Hackathon compliance

- **HCK-1** The repo SHALL be public on GitHub with an MIT `LICENSE` that GitHub detects and shows in the About box (verified by looking at the repo page, recorded in the journal).
- **HCK-2** The `/.kiro` directory SHALL be committed and SHALL NOT appear in `.gitignore` (checked by a test script that fails on `.kiro` in any ignore rule).
- **HCK-3** A working URL with no login SHALL be live before submission and checked from a clean browser profile.
- **HCK-4** A demo video under 3 minutes (target 2:40) SHALL show the product working and SHALL be public on YouTube/Vimeo.
- **HCK-5** `docs/KIRO.md` SHALL answer every Kiro question in the official rules (list taken from the rules page; **the rules page returned HTTP 403 to my fetcher, so the user must paste the text before Step 5**). It SHALL cite real artifacts: specs, steering, hooks, MCP calls, Crew run, custom agents, powers, CLI.
- **HCK-6** The project SHALL be built within 30 Oct - 4 Dec 2026 and SHALL be new work. The first commit date SHALL be after 30 Oct 2026.
- **HCK-7** Submission SHALL be complete before **Friday 4 December 2026, 2:00 pm PT**; the plan targets submission by Thursday 3 December evening PT.
- **HCK-8** The category SHALL be Frankenstein and the Devpost text SHALL name the stitched parts.
- **HCK-9** The honesty rule in `product.md` SHALL hold in README, Devpost text, video and UI. A repository test greps docs and UI strings for forbidden claims ("aprobado por la DGII", "DGII approved", "certificado por la DGII").
- **HCK-10** `docs/kiro-journal.md` SHALL contain real entries only; "not observed" where applicable.
- **HCK-11** Nothing about Haiti SHALL appear anywhere.
