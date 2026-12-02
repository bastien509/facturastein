# FACTURASTEIN: design

Facts about DGII cite `docs/research.md` ("R x.y"). Requirement IDs refer to `requirements.md`.

## 1. Architecture and data flow

```
 voice note (webm/ogg)           typed message
        │                              │
        ▼                              │
 Transcriber (server adapter) ──► transcript (editable in UI)
                                       │
                                       ▼
                         Extractor  (LLM, JSON only)           [EXT-1..6]
                                       │ strict schema (zod) ── reject ► ask question
                                       ▼
                       Draft invoice  +  missing/ambiguous list ── ask owner
                                       │
              RNC MCP / core ids ◄─────┤  validate buyer RNC, fetch razón social
                                       ▼
        ┌──────────────── Crew review (structured JSON) ────────────────┐
        │ Contador: recompute math from lines, compare   (deterministic) │
        │ Auditor DGII: XSD, signature, RNC, banner      (deterministic) │
        └───────────────────────────────┬───────────────────────────────┘
                                        ▼
                      core engine (pure, no I/O)                [ENG-*]
       invoice model → totals → e-CF XML builder → sign (XMLDSig) → XSD validate
                                        ▼
        security code + QR URL → ticket layout → { ESC/POS bytes , text preview }
                                        ▼
                    Escritor (template, optional LLM polish) → WhatsApp-style reply
                                        ▼
            web UI: chat bubble + preview + downloads + dashboard (IndexedDB)
```

Order matters: the Auditor runs **after** signing because the XSD needs the signature slot (R 2.2). The pipeline therefore is: draft → Contador → engine build+sign → Auditor (XSD + verify + RNC) → ticket → reply. If the Auditor blocks, no ticket is returned.

Process layout:

- `packages/core`: pure functions. Inputs: invoice, clock value, certificate (PEM strings), config (test sequence, issuer). Outputs: XML string, validation report, ticket structure, ESC/POS bytes.
- `apps/web/api` (Hono on Node): `/api/transcribe`, `/api/extract`, `/api/build`. Holds the AI key. Calls core and RNC logic as libraries. Stateless; stores nothing.
- `apps/web` (SPA): chat, preview, dashboard; stores invoices in IndexedDB.
- `packages/mcp-rnc`: stdio MCP server wrapping the same lookup module the API uses.
- `packages/cli`: same libraries from the terminal.
- Kiro agents in `crew/` + `.kiro/agents/`: the four roles as development-time and demo-time agents (section 6).

## 2. Data model

Internal invoice (TypeScript, validated by zod; amounts in integer cents; quantities as decimal strings or scaled integers, 2 decimals max per XSD):

```ts
type RateGroup = "ITBIS18" | "ITBIS16" | "ITBIS0" | "EXENTO";     // IndicadorFacturacion 1,2,3,4
type DocType = 31 | 32;
interface Party { rnc?: string; razonSocial?: string; direccion?: string }
interface Line {
  name: string;               // <= 80 (NombreItem)
  quantity: string;           // "2", "1.5"; 2 decimals max
  unitPriceCents: number;     // XSD allows 4 decimals; we use integer "ten-thousandths" internally
  rate: RateGroup;
  kind: "BIEN" | "SERVICIO";  // IndicadorBienoServicio 1,2
  unit?: string;              // optional UnidadMedida code
}
interface Invoice {
  docType: DocType;
  issueDate: string;          // dd-MM-yyyy at the boundary, ISO inside
  issuer: Party & { razonSocial: string; direccion: string };
  buyer?: Party;              // required for 31, optional for 32
  payment: "EFECTIVO" | "TRANSFERENCIA" | "TARJETA" | "CREDITO" | "OTRO";
  pricesIncludeItbis: boolean;
  lines: Line[];              // 1..1000
  currency: "DOP";
}
```

Unit price precision: the XSD allows 4 decimals on `PrecioUnitarioItem`; amounts allow 2. Internally store the price as an integer in 1/10,000 pesos; `MontoItem = round_half_up_2(quantity x price)` computed in integers (BigInt if needed). Group sums use rounded `MontoItem` values (R 2.6; decision to confirm in tests).

Extraction draft (what the LLM may return; strict, `.strict()` zod object): `{ buyerName?, buyerRnc?, items: [{ name, quantity, unitPrice?, rateHint? }], payment?, pricesIncludeItbis?, notes? }`. Unknown prices stay absent and become questions.

Crew report: `{ role: "Extractor"|"Contador"|"AuditorDGII"|"Escritor", status: "ok"|"warn"|"block", findings: [{ code, message_es, detail? }] }`.

Ticket structure: array of typed rows (`text`, `kv`, `rule`, `qr`, `cut`) rendered twice: to plain text and to ESC/POS (one layout source, two renderers).

## 3. e-CF builder approach

- Build a JS object tree in **XSD order** (type 31 and 32 share one builder and differ in `IdDoc.FechaVencimientoSecuencia` and `Comprador`), then serialize it. **Changed in Step 2:** instead of `fast-xml-parser`'s XMLBuilder or `xmlbuilder2`, we use a 20-line serializer of our own (`XNode` tree, every text value escaped with one function). Reason: element order is the contract with the XSD, and a library that builds from plain objects makes order implicit (key order) and adds attribute/entity options we do not want. `fast-xml-parser` is still used, only for **parsing** (round-trip property and the Auditor). No string concatenation of user text.
- Guards before building: lengths (XSD `AlfNum` limits), allowed characters, `NumeroLinea` 1..N, money formatted as `^[0-9]{1,16}(\.[0-9]{1,2})?$` (no negative zero, no exponent), dates via a fixed-format function.
- Totals: `MontoGravadoI1/I2/I3` and `MontoGravadoTotal`, `ITBIS1/2/3` (integers 18, 16, 0), `TotalITBIS1/2/3`, `TotalITBIS`, `MontoExento`, `MontoTotal`. Emit only groups that have lines (conditional fields, R 2.5). For ITBIS 0% emit `MontoGravadoI3`, `ITBIS3=0`, `TotalITBIS3=0.00`.
- Payment: `TipoPago` 1 for cash/card/transfer, 2 for credit (plus `FechaLimitePago`), 3 never used. `TablaFormasPago` with one entry (code 1, 2, 3 or 4).
- `TipoIngresos` = `01`.
- `FechaHoraFirma` = signing time `dd-MM-yyyy HH:mm:ss` (inside the signed content).
- Test marker: `Emisor/InformacionAdicionalEmisor` = "PRUEBA - NO ENVIADO A DGII".
- Parser (`parseECF`) maps XML back to the model for the round-trip property (invariant 5).
- Type 32 below RD$250,000: build the full e-CF (that is what we sign and print). RFCE generation is a stretch task (T4.9), because the RFCE XSD has no signature slot and DGII's flow for it is separate.

## 4. Signing and validation library choice

| Option | Pros | Cons | Decision |
|---|---|---|---|
| `xml-crypto` 6.x (MIT) | Pure JS, supports enveloped transform, c14n 1.0, `rsa-sha256`, `isEmptyUri`; spike produced DGII's exact structure; verify and tamper test passed (R 7) | Needs care: root `Id` attribute, default algorithms differ | **Chosen** |
| `xmldsigjs` | WebCrypto based, also runs in browsers | Needs DOM polyfills (`xmldom`, `@peculiar/webcrypto`), more moving parts | Rejected |
| Port of DGII's own TypeScript sample (hand-made c14n with `node-forge`) | Same as DGII's sample | Hand-written canonicalization is the riskiest code in the project; sample's c14n ignores namespaces and comments, and the document itself is dated 2023 | Rejected, used only as a reference |
| Java/C# sample via subprocess | Matches DGII's samples | Needs JDK/.NET at runtime, cannot deploy to the judges' URL | Rejected |
| `libxmljs2` / `xml-c14n` native | Fast | Native build on Windows and in hosting, fragile | Rejected |

Certificate: `node-forge` generates a 2048-bit RSA self-signed X.509 (subject `FACTURASTEIN TEST - NOT FOR DGII`, SHA-256, 1 year). **Changed in Step 2:** `npm run cert:test` (`packages/core/scripts/make-test-cert.ts`) writes the PEMs to `.secrets/` (gitignored), as the user asked; `certs/` stays ignored too.

**Certificate binding (added in Step 2, found by the byte-flip property):** `KeyInfo` is outside the signed reference (enveloped signature over the document minus `Signature`), so a changed byte inside `<X509Certificate>` did not break `xml-crypto`'s check. `verifyEcf` now also requires the certificate to re-encode to the same bytes, to be self-signed with a valid signature, to carry TEST in its subject, and (optionally) to equal a pinned certificate. The web app and the Auditor pin the server's certificate. For the hosted demo, the server generates an ephemeral key pair at boot (never persisted, never logged), so no secret has to be deployed.

XSD validation: `xmllint-wasm` with the XSD text loaded from `data/dgii/xsd/`, with a one-line normalization of `name="  X"` to `name="X"` (R 2.2). Validation runs on the signed document. The XSD files are bundled for the server; WASM start cost is paid once at boot.

Verification (`verifyEcf`, async; `verifyEcfBatch` for many documents). A document is `valid` only if all of these pass, in this order:

1. **Strictly well-formed XML** (changed in Step 2, BUG A): only our XML declaration (`version="1.0" encoding="UTF-8"`) or none, because the declaration is outside canonical XML; then fast-xml-parser's `XMLValidator`; then xmldom with every warning as an error. A lenient parser had accepted `=/Signature>` (a broken closing tag that the signature does not cover).
2. Exact DGII structure: one `Signature`, last child of `ECF`, the DGII algorithms, `URI=""`, only the enveloped transform, canonical base64.
3. Certificate binding (above).
4. RSA check (`xml-crypto` `checkSignature`).
5. **The official XSD for the document's type** (libxml2, also a third well-formedness check). It runs last only because it is the slow stage; nothing is `valid` without it.

Certificate policy is a **test-mode setting** (`testMode`, default `true`): in test mode the certificate must be self-signed and carry TEST in its subject. With `testMode: false` those checks are skipped and the result says `certificateTrust: "chain-not-checked"`. A production verifier would validate the chain against the certificate authorities DGII accepts, plus validity dates and revocation; that is out of scope because we only sign with a generated test certificate. The tamper demo flips one byte of the text of an element and re-verifies.

Security code: **documented assumption, not confirmed by DGII**: first 6 characters of the base64 `SignatureValue` (R 2.8). QR payload per R 2.8.

## 5. MCP tools (`facturastein-rnc`)

Transport: stdio, `@modelcontextprotocol/sdk`. Registered in `.kiro/settings/mcp.json` as `facturastein-rnc` with `node packages/mcp-rnc/dist/server.js`. Auto-approve for the three read-only tools after review.

| Tool | Input | Output | Notes |
|---|---|---|---|
| `rnc_lookup` | `{ id: string }` | `{ found, id, kind, razonSocial?, nombreComercial?, estado?, regimen?, actividad?, checkDigitValid, source: "dgii-2026-11-21" or "fixture" }` | For cédulas: validity and `found` only, no name (privacy, R 4). Also reports "in registry but check digit fails". |
| `validate_id` | `{ id: string }` | `{ kind: "rnc"\|"cedula"\|"invalid", normalized, checkDigitValid, reason? }` | Pure, no dataset. Algorithm in R 5. |
| `search_by_name` | `{ query: string, limit?: number }` | up to 10 `{ id, razonSocial, estado }` | Legal entities only, query >= 3 chars, accent-insensitive. Optional; first to cut if time is short. |

Data loading: parse `data/rnc/DGII_RNC.txt` as latin-1, join broken records (fewer than 10 pipes: append the next physical line), build `Map<id, record>` for 9-digit IDs plus a `Set` of 11-digit IDs. Estimated memory is 150-250 MB for about 800k rows; measured in T3.2. If it exceeds 500 MB we move to a prebuilt compact index file.

## 6. Crew roles

Two layers, stated honestly:

1. **Runtime pipeline** (what the web app and CLI run on every invoice): code in `packages/core` and `apps/web/api`. Extractor and Escritor call a model; Contador and Auditor are deterministic.
2. **Kiro agents** (what we run in Kiro Crew and in the IDE): one agent JSON per role in `.kiro/agents/`, with prompts in `crew/`. They run the same CLI/MCP tools on sample messages: development-time review, regression runs, and the crew segment of the demo video. The web app does not shell out to Kiro Crew in production. If the video shows crew agents, it shows a real `kirocrew spawn run` session.

| Role | Task | Tools / inputs | Output | Model? |
|---|---|---|---|---|
| **Extractor** | Dominican Spanish text to draft JSON; list ambiguities | transcript, shop settings | schema-valid draft or rejection | LLM, JSON-only, no tools |
| **Contador** | Recompute lines, groups, ITBIS, total from the draft with integer math and DGII rounding; compare with engine output | draft, engine output | `ok` or `block` with the exact cent difference | No |
| **Auditor DGII** | XSD validity, signature verify, RNC check via MCP, honesty banner present, type rule (31 vs 32), no `FechaVencimientoSecuencia` on 32 | signed XML, MCP | findings; `block` on any failure | No |
| **Escritor** | Short warm reply in Spanish with total and what to do next; never says "aprobado" | final summary | text, max 400 chars, banner mention | Template first; LLM polish optional, validated against a deny-list |

Custom agent files (JSON, format observed in `~/.kiro/agents/`, R 6): `name`, `description`, `prompt`, `tools`, `allowedTools`, `mcpServers` (references `facturastein-rnc`), `includeMcpJson`, `resources` (`file://.kiro/steering/**/*.md`). Whether the IDE loads them from `.kiro/agents/` is verified in T3.6.

Crew run (planned, to be verified): `kirocrew agent create --name facturastein-auditor --kiro-agent facturastein-auditor`, then `kirocrew spawn run --agent facturastein-auditor "Audit data/fixtures/sample-signed.xml"`. `kirocrew` is not on PATH here; it runs from PowerShell with its full path (R 6).

## 7. Web app design notes

- Vite + React + TypeScript, Spanish strings in one `es.ts`, CSS variables for the lab theme (no purple; contrast checked with a script).
- Chat model: messages of type `voice`, `text`, `reply`. Reply bubble contains: Escritor text, crew review chips (Extractor, Contador, Auditor, Escritor, each ok/warn/block), ticket preview in monospace, buttons (Imprimir, XML, ESC/POS, Verificar, "Alterar un byte").
- Voice: `MediaRecorder` to `audio/webm`, upload to `/api/transcribe`; provider adapter (`openai` transcription, `mock`). Browser Web Speech API is **not** used by default because it sends audio to a third party without our server and works unevenly with `es-DO`; revisit if the transcription provider is unavailable.
- Print: CSS `@page` width 58/80 mm for browser print; WebSerial/WebUSB for ESC/POS bytes where supported (Chromium). Always show download of the `.bin`.
- Dashboard: IndexedDB list; totals per day and rate; CSV export.
- Hosting: one Node process serving the built SPA and `/api`, deployed as a container to a free tier (Render/Fly/Railway; choose in T4.1 by what deploys fastest). No database. Rate limit per IP, 4 KB text cap, 1 MB audio cap, 20 s timeout.

## 8. Decisions that differ from, or add to, the brief

1. RNC "rejects every single-digit change" is false for mod-11 (R 5). Test the exact characterization; claim "detects most typing errors".
2. XSD validation of the signed document, not the unsigned one (R 2.2).
3. Test marker inside the XML via `InformacionAdicionalEmisor`.
4. The e-CF XSD 31 needs a load-time name fix; originals stay untouched (R 2.2).
5. Crew roles split into deterministic and LLM roles; the LLM never does tax math.
6. No hard "deadline tomorrow" claim in the product: the legal date passed on 15 Nov 2026 and DGII promised new terms for Q1 2027 (R 3). The story "the night before the deadline" is the persona's own feeling and the hackathon's deadline, not a DGII date.

## 9. Risk table

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Hackathon deadline: 3 days left (today 1 Dec, due 4 Dec 14:00 PT) | High | High | Fixed step order; each step leaves the repo runnable; web deploy attempted by end of 2 Dec; cut list in tasks (search_by_name, RFCE, WebSerial, powers) |
| R2 | Security code definition differs from DGII's real rule | Medium | Medium | One function, labelled open question; never claim acceptance; test against any DGII sample found |
| R3 | A DGII rule I derived from the XSD or PDF is wrong (rounding of `MontoItem`, conditional fields) | Medium | Medium | Property tests plus golden files; the honesty rule limits the claim to "certification-ready" |
| R4 | `xmllint-wasm` start-up or size problem on the host | Low | Medium | Measured in T2.4; fallback: validate in the API only, ship precomputed result for canned demos |
| R5 | AI provider key/credits/latency fails during recording or judging | Medium | High | Mock extractor with the three canned messages and clear "offline demo" label; cached demo run |
| R6 | Voice transcription in `es-DO` mis-hears numbers | High | Medium | Editable transcript, "confirm items" step, Contador recomputation, never auto-print after a low-confidence parse |
| R7 | Kiro Crew / custom agent loading does not work as I read it | Medium | Medium | Verify in T3.6 early; record "not observed" if it fails; fall back to documenting the JSON agents and running them via `invoke_sub_agent` |
| R8 | Powers not available in this Kiro build | Medium | Low | Author a local power; if the format is not accepted, say so in KIRO.md |
| R9 | Kiro CLI not installed | Certain (observed) | Low | Use IDE + `kirocrew`; say "Kiro CLI: not installed" truthfully; try installing only if time allows |
| R10 | Privacy: RNC dataset has names of natural persons | Certain | High | Local-only, ignored, no persons in tool output, synthetic fixture in demos and CI |
| R11 | Overclaiming DGII compliance | Medium | High | Honesty rule in steering; grep test (HCK-9); banner on every artifact |
| R12 | Rules page unreadable (403), so KIRO.md questions unknown | Certain | Medium | Ask the user to paste the rules before Step 5 |
| R13 | Thermal printer not available for the video | Medium | Medium | Dry-run hex preview, ESC/POS emulator preview in UI, record the print on a real printer only if one exists |
| R14 | Windows shell quirks (observed: ESM scripts importing packages can print `stdout is not a tty` and exit 1) | Medium | Low | Prefer Vitest; CommonJS fallbacks; redirect output to files when debugging |
| R15 | Competition with DGII's free invoicer weakens the story | Medium | Low | Position as channel + printing + assistance; no claim of exclusivity |
| R16 | Secret leakage (AI key, private key) | Low | High | Scan script, ignored `certs/`, server-only env, ephemeral demo key |
