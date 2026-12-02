# FACTURASTEIN: tasks

Dates are for planning. Today is Tue 1 Dec 2026; submission deadline Fri 4 Dec 2026, 2:00 pm PT (target: submitted Thu 3 Dec evening). Each step ends with `npm install && npm test` passing (from Step 2 on) and a journal entry. `[ ]` = open. Requirement IDs in brackets.

## Step 1: research, steering, spec (approved 1 Dec 2026)

- [x] T1.1 Download the official XSDs (31, 32, RFCE) into `data/dgii/xsd/` with URLs, dates, SHA-256. Found the e-CF 31 defect and the signature slot.
- [x] T1.2 Extract format, ITBIS, rounding, XMLDSig, security code and QR rules from the DGII PDFs into `docs/research.md`.
- [x] T1.3 Ley 32-23 dates for small and micro taxpayers (Avisos 14-25, 06-26) plus later news. Law text unreadable (scanned).
- [x] T1.4 Download and profile the RNC dataset; document check-digit algorithms and test them on the data; script plan; `data/rnc/` ignored.
- [x] T1.5 Kiro capabilities on this machine (Crew 0.13.1, no CLI, no powers installed, agent JSON format).
- [x] T1.6 Steering (`product.md`, `tech.md`, `structure.md`), spec (`requirements.md`, `design.md`, this file), `LICENSE`, `.gitignore`, `README.md` stub, first journal entry.
- [x] T1.7 User approval of Step 1 (RNC invariant amendment accepted, LICENSE holder Petiht, story corrected, security-code assumption flagged, `docs/kiro-questions.md` added).

## Step 2: core engine + property tests + hooks (Wed 2 Dec, morning to afternoon)

Exit: `npm test` passes; `npx facturastein-core demo` (a script) prints a signed XML and a ticket for the canned example.

- [x] T2.1 Monorepo scaffold: root `package.json` (workspaces), `tsconfig.base.json`, Vitest, ESLint/Prettier minimal, `packages/core` skeleton. Commit. [structure]
- [x] T2.2 Money and rounding module (integer math, round half up at third decimal), with example tests from R 2.6 (750.5212, 750.5276). [ENG-3]
- [x] T2.3 ID validators (`ids`): RNC mod 11, cédula Luhn, normalizer. Tests: dataset samples (synthetic), exhaustive characterization of single-digit changes; property 4 with the amended RNC statement. [ENG-14]
- [x] T2.4 XSD loader and validator (`xmllint-wasm`), normalization of the e-CF 31 name defect, test that the original file still has the defect. Measure startup time. [ENG-8]
- [x] T2.5 Invoice model (zod), totals engine, XML builder for 31 and 32 in XSD order, parser. Properties 1, 2 (unsigned+placeholder first, then signed), 5. [ENG-1..7, ENG-15]
- [x] T2.6 Test certificate script `scripts/gen-test-cert.mjs` (`npm run cert:test`) and signer/verifier (`xml-crypto`, `isEmptyUri`). Property 3 including the single-byte mutation sweep. [ENG-9, ENG-10, ENG-16]
- [x] T2.7 Security code, QR URL builders (3 variants), golden tests against the DGII examples' shape. [ENG-11]
- [x] T2.8 Ticket layout, text renderer, ESC/POS encoder (58 and 80 mm, CP858, QR, cut), golden byte tests. [ENG-12, ENG-13]
- [x] T2.9 Deterministic Spanish number/RNC normalization helpers and the mock extractor (three canned messages). Extraction schema and property 6 with a fake model returning hostile outputs. [EXT-1, EXT-2, EXT-4, EXT-5]
- [~] T2.10 (a) core tests + xsd check hooks made with createHook and OBSERVED FIRING (logs/hooks.log); (b) read-only XSD warning and (c) "aprobado" block hook still open, Kiro only (createHook). **Hooks with `createHook`**: (a) on save of `packages/core/**/*.ts` run the core tests; (b) on save of `data/dgii/xsd/**` warn "official XSDs are read-only"; (c) pre-tool or prompt hook that blocks writing the strings "aprobado por la DGII". Record in the journal whether each actually fired, with the real output, or "not observed". [HCK-9, HCK-10]
- [x] T2.11 Honesty/compliance test script: `.kiro` not in any ignore rule, forbidden claims grep, no Haiti string, no secrets. [HCK-2, HCK-9, HCK-11]
- [x] T2.12 Journal entry for Step 2. Commit.

## Step 3: RNC MCP server + Kiro Crew agents + CLI (Wed 2 Dec evening to Thu 3 Dec morning)

Exit: Kiro calls the MCP server for real; the CLI runs end to end offline; crew agents exist and one real run is documented.

- [x] T3.1 `scripts/fetch-rnc.mjs` per the plan in `docs/research.md` section 4, plus `scripts/fetch-dgii-docs.mjs`. [MCP-6]
- [x] T3.2 Dataset loader (latin-1, broken-record join), synthetic fixture `data/fixtures/rnc-sample.txt`, measure load time and memory with the real file (journal). [MCP-6, MCP-7, MCP-9]
- [x] T3.3 MCP server: `validate_id`, `rnc_lookup`, then `search_by_name` (cut if late). Tests with the SDK in-memory transport. [MCP-1..5]
- [~] T3.4 (registered in .kiro/settings/mcp.json and tested over stdio with a real MCP client; the call FROM KIRO is still to do, Kiro only) Register in `.kiro/settings/mcp.json`; **call the tools from Kiro** (a real `rnc_lookup` on a synthetic RNC and on a real-format invalid one); paste the actual result in the journal. [MCP-8]
- [x] T3.5 Crew roles as code: Contador and Auditor modules, Extractor and Escritor adapters, crew report type. [CRW-1, CRW-2, CRW-5, CRW-6]
- [~] T3.6 (six agent JSONs in .kiro/agents + crew/README.md; IDE load check and the kirocrew spawn run are Kiro only) Custom agents in `.kiro/agents/*.json` (four roles) and `crew/README.md`. **Verify** whether the IDE lists/loads them; create Crew bots with `kirocrew agent create`; run one `kirocrew spawn run --agent ...` on a sample; journal the true outcome. [CRW-3, CRW-4]
- [ ] T3.7 Powers check: look in the IDE Powers panel for testing/MCP/docs powers; install what exists or author a small local power (`POWER.md`, `mcp.json`, `steering/`); journal. [R8]
- [ ] T3.8 Kiro CLI: re-check whether it can be installed; if yes use it once for a crew-review run; otherwise record "not installed". [R9]
- [x] T3.9 CLI: `from-text`, `verify`, `print --dry-run`, `rnc`, `crew-review`. [CLI-1..6]
- [~] T3.10 (dgii-reviewer and security-reviewer agents defined; running them with kirocrew is Kiro only) **Real kirocrew bots for development work** (in addition to the app roles): create at least a *DGII-compliance reviewer* and a *security reviewer* with `kirocrew agent create` + `.kiro/agents` templates, run them on this repo with `kirocrew spawn run`, and journal exactly what they found (and what failed). Fix or log each finding.
- [x] T3.11 Journal entry for Step 3. Commit.

## Step 4: web app (Thu 3 Dec, daytime)

Exit: public URL with no login; canned demo works offline; real AI works when the key is set.

- [~] T4.1 Scaffold `apps/web` (Vite + React + TS), Hono API, Dockerfile, pick host, first deploy of an empty page the same day (de-risk hosting early). [WEB-11]
- [x] T4.2 `/api/extract` (provider adapter + mock), `/api/build` (core), `/api/transcribe` (provider adapter + mock), rate limit, size caps, server-only key. [EXT-5, WEB-11, WEB-12]
- [x] T4.3 Chat UI: text input, voice recording, editable transcript, loading and error states in Spanish. [WEB-1..3]
- [x] T4.4 Reply bubble: Escritor message, crew review chips, ticket preview, QR, security code in words, honesty banner. [WEB-4, WEB-8]
- [x] T4.5 Actions: print (58/80 mm CSS), download XML, download ESC/POS, verify signature, "Alterar un byte" demo, WebSerial print where available. [WEB-5, WEB-6]
- [x] T4.6 Dashboard with IndexedDB and CSV export. [WEB-7]
- [~] T4.7 Lab theme, spooky-with-purpose elements (verified-signature glow, tamper crack, stitch dividers), reduced motion, contrast script. [WEB-10]
- [ ] T4.8 Deploy, test from a clean browser profile and a phone. [HCK-3]
- [ ] T4.9 Stretch: RFCE XML for type 32 under RD$250,000.
- [x] T4.10 Journal entry for Step 4. Commit.

## Step 5: security/accessibility pass, docs, video, GitHub (Thu 3 Dec night to Fri 4 Dec before noon PT)

Exit: submitted on Devpost before the deadline.

- [ ] T5.1 Accessibility pass: axe on main screens, keyboard-only walkthrough, screen reader smoke test of the ticket and chat; fix findings. [WEB-9]
- [ ] T5.2 Security pass: secret scan over history, `npm audit`, prompt-injection samples, header/CORS review, rate limit test, verify AI key never reaches the client bundle. [tech.md]
- [ ] T5.3 README (English): what, honesty statement, quick start, architecture, test commands, screenshots with synthetic data only.
- [ ] T5.4 `docs/KIRO.md`: answer every question in the official rules (rules text needed from the user), with links to real specs, steering, hooks, MCP calls, Crew run, agents, powers, CLI status. [HCK-5]
- [ ] T5.5 `docs/DEVPOST.md`: inspiration, what it does, how we built it, challenges (the XSD defect, the signature slot, the RNC single-digit finding), what we learned, what is next; names the stitched parts. [HCK-8]
- [ ] T5.6 `docs/demo-script.md` and the video, under 3:00, uploaded public. [HCK-4]
- [ ] T5.7 GitHub: create public repo, push, confirm MIT detected in About, `.kiro` visible on GitHub, `.gitignore` clean. [HCK-1, HCK-2]
- [ ] T5.8 Final honesty and journal review ("not observed" where true). [HCK-9, HCK-10]
- [ ] T5.9 Devpost submission, category Frankenstein, repo URL, live URL, video URL. [HCK-7]

## Cut list (in order, if time runs out)

1. RFCE generation (T4.9)
2. `search_by_name` (T3.3)
3. WebSerial/WebUSB printing (keep download and browser print)
4. Local power authoring (T3.7), report "not available" truthfully
5. LLM polish in Escritor (keep templates)
6. Real transcription provider (keep text input and mock)

Never cut: property tests 1-6, signing and XSD validation, honesty banner, MCP call from Kiro, journal, public repo with MIT and `.kiro`, no-login URL, video.
