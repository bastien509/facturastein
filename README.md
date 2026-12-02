# Facturastein

**A WhatsApp-style sale message goes in. A signed Dominican e-invoice (e-CF) and a thermal receipt come out.**

**Live demo, no login:** https://facturastein.com · Kiroween 2026 · Category: **Frankenstein** · Built with **Kiro**

> **Honesty statement.** Every document Facturastein makes is a **TEST** document, signed with a **test certificate**. Nothing is sent to the DGII (the Dominican tax authority). The documents are not approved by the DGII and have no tax validity. Every screen and every receipt says `PRUEBA - NO ENVIADO A DGII`.

![Facturastein: a sale message on the left, the crew review, and the signed receipt on the right](docs/img/desktop-issued.png)

## The problem

Dominican Law 32-23 makes every business issue electronic invoices (e-CF). The deadline for small and micro businesses was **15 November 2026**. A *colmado* (corner shop) like Doña Carmen's in Santiago runs on WhatsApp, a notebook and a cheap thermal printer, not on accounting software.

Facturastein lets her send the sale the way she already talks:

> *"Le vendí dos cajas de Presidente a 1200 y un saco de arroz a 1850.50 a Ferretería Juan, RNC 9-99-00002-2, pagó en efectivo"*

A few seconds later she has an e-CF in the DGII's own XML format, signed with XMLDSig, validated against the DGII's official XSD, checked by a crew of auditors, and a receipt with a QR code ready for an 80 mm or 58 mm printer.

## Try it in one minute

1. Open https://facturastein.com (English by default; **ES** switches to Spanish).
2. Click **Sale to a hardware store (tax-credit invoice)**. Watch the assembly line light up stage by stage.
3. Press **Tamper one byte**. The receipt cracks red: the signature no longer matches, and the Contador catches the changed total on its own.
4. Type your own sale, in English or Spanish, e.g. *"a guy bought 6 cold Presidentes, 150 each, paid with card"*.
5. Click **A price is missing**: it asks for the price instead of inventing one.

| Tamper one byte | It asks instead of guessing | Phone, in Spanish |
|---|---|---|
| ![The receipt cracks red after one byte of the signed XML changes](docs/img/tamper.png) | ![The bot asks for a missing price](docs/img/asks.png) | ![The receipt on a phone, Spanish UI](docs/img/phone-es-receipt.png) |

## How it works

The AI does one small job: it reads the message into a strict JSON draft. **It never does tax math.** Everything after that is deterministic code, and two separate implementations of the math check each other.

```mermaid
flowchart LR
  A["Sale message<br/>(text or voice note)"] --> B["Extractor<br/>Claude, structured output<br/>(or offline mock)"]
  B -->|"strict JSON draft"| C{"Missing price, rate,<br/>payment or valid RNC?"}
  C -->|"yes"| Q["Ask the owner<br/>(never guess)"]
  C -->|"no"| D["Engine<br/>integer cents, ITBIS per rate group"]
  D --> E["e-CF XML<br/>types 31 / 32"]
  E --> F["XMLDSig RSA-SHA256<br/>TEST certificate"]
  F --> G["Contador<br/>independent recount"]
  F --> H["Auditor DGII<br/>signature + official XSD<br/>+ RNC registry"]
  G --> I{"Any block?"}
  H --> I
  I -->|"yes"| X["No receipt,<br/>explain why"]
  I -->|"no"| J["Escritor<br/>reply in Spanish + English"]
  J --> K["Receipt: HTML, ESC/POS bytes,<br/>QR + security code"]
```

![The six-stage assembly line](docs/img/pipeline.png)

### The stitched parts (why it is a Frankenstein)

| Part | What it is | Where |
|---|---|---|
| Voice and language | Claude (`claude-opus-5-5`, structured outputs) reads the message; Whisper transcribes voice notes when a key is set | `packages/ai` |
| A government XML standard | DGII e-CF types 31 and 32, built against the **official XSDs** (one of them has a defect we work around at load time) | `packages/core/src/ecf.ts`, `data/dgii/xsd` |
| Cryptography | W3C XMLDSig, RSA-SHA256, enveloped signature in DGII's exact slot, with certificate binding on verify | `packages/core/src/sign.ts` |
| A raw public dataset | The DGII's taxpayer registry: 799,857 records, latin-1, pipe-delimited, some records broken across 3 lines | `packages/mcp-rnc` (an MCP server) |
| 1990s printer bytes | ESC/POS for thermal printers (code page 858), plus browser print at 58/80 mm and WebSerial | `packages/core/src/ticket.ts` |
| A web UI | React chat, live pipeline strip, IndexedDB ledger, English and Spanish | `apps/web` |

![The browser ledger: count, subtotal, ITBIS and totals by invoice type](docs/img/dashboard.png)

## Measured results

All numbers come from this repo's own runs on 2026-12-01.

| What | Result |
|---|---|
| Automated tests | **140 passing**: core 97, RNC MCP server 11, AI adapters 4, web API 28 (15 added by Kiro's security pass on 2 Dec) |
| Property-based tests (fast-check) | 7 properties, e.g. **1,000 random invoices signed and verified**, every generated e-CF passes the official XSD, the Contador's recount equals the engine **to the cent** |
| Tamper detection | Exhaustive sweep: **every byte** of a signed type 31 and type 32 document, bit-flipped, must fail verification |
| Accessibility (axe-core 4.14) | **0 violations** on 4 screens (desktop EN empty, issued, tampered; phone ES issued): `node scripts/a11y.mjs` |
| Real Claude on the live site | 1.4 to 4.8 s per sale; same totals as hand math on every test sale |
| DGII registry load | 799,857 records in **1.6 to 2.0 s**, +194 MB heap |
| RNC check digit | mod 11 lets **3.2%** of single-digit typos through (52,133 of 1,620,000); the cédula's Luhn digit catches all of them. That is why the Auditor also looks the RNC up in the registry. |
| Dependencies | `npm audit`: 0 vulnerabilities |
| Page weight | 244 KB JS (77 KB gzip), 11 KB CSS |

### Bugs the tests caught (each one is now a regression test)

- **A damaged certificate still verified.** The byte-flip property flipped one bit inside `<X509Certificate>` and the signature still checked out, because DGII's structure does not sign `KeyInfo`. Fix: the verifier binds the certificate (canonical DER, self-signature, TEST subject, optional pin).
- **A broken closing tag still verified.** `</Signature>` became `=/Signature>` (one bit) and `xml-crypto` still said "valid". Fix: strict well-formedness, the exact DGII signature structure, then the XSD, before anything is called valid. The save hook caught this one.
- **`1850.50` came back as `1850.5`.** Our own schema canonicalized decimals. Fix: decimals are kept exactly as given.
- **At night the invoice date was a day ahead**, because the code used UTC. Fix: a Dominican-calendar date (UTC-4, no DST).

## Run it yourself

Requires Node 20+.

```bash
npm ci
npm test                 # all workspaces, full property runs
npm run check            # honesty check: .kiro committed, no DGII-approval claims, no secrets
npm run web:build        # builds apps/web/dist
npm run web:start        # http://127.0.0.1:4091 (offline mock extractor unless ANTHROPIC_API_KEY is set)
```

On Windows, npm sometimes drops native optional packages after an install ([npm/cli#4828](https://github.com/npm/cli/issues/4828)). If Vite says "Cannot find native binding", run `npm install --no-save @rolldown/binding-win32-x64-msvc lightningcss-win32-x64-msvc`.

Command line and MCP:

```bash
npm run cli -- from-text "Le vendí dos cajas de Presidente a 1200 a Ferretería Juan, RNC 9-99-00002-2, en efectivo" --out out
npm run cli -- verify out/<e-NCF>.xml          # exit 0 valid, 1 not
npm run cli -- crew-review out/<e-NCF>.xml     # Contador + Auditor DGII, exit 1 on a block
npm run cli -- print out/<e-NCF>.bin --dry-run # ESC/POS bytes as hex
npm run cli -- rnc 9-99-00002-2                # registry lookup
npm run mcp              # the RNC MCP server over stdio (synthetic fixture unless data/rnc/ was fetched)
```

Optional server environment: `ANTHROPIC_API_KEY` (Claude extractor), `ANTHROPIC_WORKSPACE_ID` (needed for user-scoped Console keys), `OPENAI_API_KEY` (voice notes), `RNC_SOURCE=dgii` (the real registry, after `node scripts/fetch-rnc.mjs`). Deploy notes: [deploy/README.md](deploy/README.md).

## Repository layout

```
packages/core      engine: invoice schema, totals, e-CF XML, signing, verify, XSD, ticket, crew, pipeline
packages/ai        Claude extractor + Whisper transcriber (server-side keys only)
packages/mcp-rnc   MCP server over DGII's public RNC registry (validate_id, rnc_lookup, search_by_name)
packages/cli       facturastein CLI (from-text, verify, print, rnc, crew-review)
apps/web           Hono API + React page (facturastein.com)
.kiro/             steering, spec, hooks, MCP settings, six custom agents
crew/              how the crew roles map to Kiro agents and Kiro Crew
docs/              research, Kiro journal, KIRO.md, Devpost text, demo script
scripts/           honesty check, RNC fetch, accessibility check, screenshots
```

## Built with Kiro

The project started from Kiro steering and a Kiro spec (68 EARS requirements, 49 tasks). Agent hooks run the tests on every save, and one of them caught a real signature bug. There is an MCP server and six custom agents. On 2 Dec, Kiro followed our security-reviewer agent, found 13 issues, fixed the serious ones with regression tests and proved the tests fail on the old code (recorded on video). What worked, what did not, and what was done outside Kiro is in **[docs/KIRO.md](docs/KIRO.md)**, backed by the day-by-day **[Kiro journal](docs/kiro-journal.md)**.

## Security and privacy

- AI keys live only in the server environment; the page never sees them (checked in the built bundle).
- One API call runs the whole pipeline, so the browser cannot skip the crew.
- Per-IP rate limit, 4,000-character text cap, 1 MB audio cap, strict CSP, HSTS, `X-Frame-Options: DENY`.
- The server stores no invoices. They live in the visitor's browser (IndexedDB) and export as CSV, with spreadsheet formulas neutralized.
- Demos use a **synthetic** registry slice (999xxxxx IDs). Cédula owners' names are never returned.
- The model's output is untrusted: it must pass a strict schema, and prompt-injection text in a message is treated as data (tested).

## Limits and next steps

- **Not a certified product.** A real launch needs a DGII-accepted certificate per shop, DGII certification of the software, and sending to the DGII's reception service. None of that is here.
- **Documented assumption:** the 6-character security code is the first 6 characters of the `SignatureValue`. DGII's documents say "the first six digits of the hash of the SignatureValue" without naming the hash. The DGII has not confirmed our reading.
- Next: WhatsApp Business API intake, per-shop certificates, RFCE summaries for consumer invoices under RD$250,000, and a pilot with a real colmado and printer in Santiago.

## License

MIT, see [LICENSE](LICENSE). Business model: a monthly plan per shop, sold by Petiht.
