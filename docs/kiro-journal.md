# Kiro dev journal

Real entries only. If something did not happen, it says "not observed". Dates are the machine date (UTC).

## 2026-12-01: Step 1, research + steering + spec

**Kiro features actually used**

- **Kiro IDE agent session** (Kiro 1.5.44) with its shell, file, web fetch and web search tools: downloaded DGII XSDs and PDFs, the Avisos and the RNC dataset; ran `pdftotext`, Python and Node for analysis.
- **Steering**: wrote `.kiro/steering/product.md`, `tech.md`, `structure.md` with `inclusion: always`. Observed: right after each file was written, the session received the file's content again as an injected workspace rule ("Included Rules"). I take that as evidence the steering is loaded; I did not test it by changing behavior.
- **Specs**: wrote `requirements.md`, `design.md`, `tasks.md` by hand into `.kiro/specs/facturastein/`. I did **not** use the IDE's spec workflow UI, so no `.config.kiro` file exists. Not observed: the IDE recognizing this folder as a spec.
- **Kiro Crew (read-only inspection)**: ran `kirocrew --version` (0.13.1), `kirocrew agent list` and `kirocrew spawn run --help` through PowerShell; read `~/.kiro/crew/skills/kirocrew-commands/SKILL.md` and the agent JSON files in `~/.kiro/agents/`. Did **not** create or run any crew agent yet.
- **Not used yet / not observed**: hooks (`createHook`), our own MCP server, custom agents in `.kiro/agents/`, powers (none installed), Kiro CLI (not installed), fast-check in the repo (only installed in a scratch folder for a spike).

**Decisions**

- XSD validation on the signed document, because the DGII schema has a mandatory `xs:any` slot after `FechaHoraFirma`.
- Keep the DGII XSDs byte-for-byte and normalize the e-CF 31 defect (leading space in a type name) at load time.
- `xml-crypto` + `node-forge` + `xmllint-wasm` after a working spike (sign, XSD-validate, verify, tamper detected).
- The test marker "PRUEBA - NO ENVIADO A DGII" goes into `InformacionAdicionalEmisor`.
- Deterministic Contador and Auditor; the LLM never computes taxes.
- Amend the brief's RNC invariant (see below) and ask the user to confirm.

**What went wrong or surprised me**

- `curl` segfaulted in this Git Bash; used Node `fetch` instead.
- The e-CF 31 XSD does not compile in libxml2 (leading space in `name=" IndicadorServicioTodoIncluidoType"`). Found by running the validator, not by reading.
- Unsigned XML fails the XSD (signature slot is mandatory); `xml-crypto` adds an `Id` attribute to the root by default, which the XSD rejects. Fixed with `isEmptyUri`.
- The brief's invariant "the RNC validator rejects every single-digit change" is false: 52,133 of 1,620,000 single-digit substitutions (3.2%) in positions 1-8 stay valid. Cédula (Luhn) passes: 0 of 1,980,000.
- Both check-digit algorithms matched the real DGII dataset (506,397 of 506,402 RNCs; 293,405 of 293,439 cédulas).
- The statutory small/micro deadline moved: 15 May 2026, then 15 Nov 2026 (Aviso 06-26), then no fines and new dates promised for Q1 2027 (press reports, not a primary DGII document). The "night before the deadline" story must not claim a DGII date that is upcoming.
- Ley 32-23, Decreto 587-24 and Aviso 14-26 are scanned images; no OCR tool here, so I could not read them and did not guess.
- `kiroween.devpost.com/rules` returned HTTP 403; I do not know the Kiro questions `docs/KIRO.md` must answer. Needs the user to paste the rules.
- Shell oddities: node ES-module scripts importing packages sometimes ended with only `stdout is not a tty` and exit 1 (CommonJS plus `fs.writeSync(2, ...)` worked); one command was refused by the permission parser (`Parse error ... ) !=`) and had to be rewritten; the scratch folders `C:\Users\admin\scratch-spike` and `%TEMP%\spike` could not be deleted (`Device or resource busy`).
- The shipped `kirocrew` command is not on PATH and fails under `cmd //c` quoting; it works through PowerShell.

**Open items for the user**

1. Confirm the amended RNC invariant.
2. Paste the Kiroween rules text (for `docs/KIRO.md`).
3. Confirm the LICENSE copyright holder ("Petiht" is my assumption).

**Approval (user, 2026-12-01):** amended RNC invariant accepted; LICENSE holder Petiht; story changed to "the deadline has passed and the grace period is ending"; security code flagged as a documented assumption in research.md, design.md and README; dev-time kirocrew bots added to Step 3 (T3.10); rules questions saved in `docs/kiro-questions.md`. First commit `353ea9e` "Step 1: research, steering, spec" (not pushed).

## 2026-12-01 (evening, UTC-4): Step 2, core engine + property tests + hooks (IN PROGRESS)

**Kiro features used**

- **Steering in action:** the engine follows `tech.md` without me re-reading it: bigint money, the six invariants, `.secrets/` for the TEST certificate, Spanish `userMessage` on every error.
- **Spec:** design.md was updated where Step 2 changed a decision (own XML serializer, `.secrets/`, certificate binding). See "Decisions".
- **Agent hooks, created with the `createHook` tool:** `.kiro/hooks/core-tests-on-save.json` (PostFileSave, matcher `packages[\\/]core[\\/]src[\\/]`, runs `node scripts/hook-run.mjs core-tests-on-save test`) and `.kiro/hooks/xsd-check-on-save.json` (PostFileSave on `data/dgii/xsd/**` or `packages/core/src/ecf.ts|xsd.ts`, runs the `xsd:check` script). Each run appends a timestamped record to `logs/hooks.log`. The tool replied "The hook will be active on the next session start". **Firing: not observed yet**; waiting for the user's Ctrl+S test.

**Decisions**

- Money is `bigint` end to end: quantities x100, unit prices x10,000, amounts in cents. Half-up rounding happens in exactly three places: `MontoItem`, the ITBIS-exclusive base when prices include ITBIS, and `TotalITBISn`.
- ITBIS is computed per rate group, not per line (unit test: two 0.03 lines at 18% give 0.01, per-line rounding would give 0.02).
- Own XML serializer (an `XNode` tree, one escape function), with `fast-xml-parser` for parsing only. Recorded in design.md section 3.
- The `IndicadorMontoGravado=1` path divides each group by (1 + rate) per DGII's formula. `MontoTotal` can then differ from the sum of the lines by a few cents; this is exposed as `inclusiveDriftCents`, not hidden.
- Upgraded dev dependencies after `npm audit` showed 8 advisories (2 critical, in vitest's `tinypool`, plus zod and fast-xml-parser). Now vitest 5.1.2, zod 4.6.7, fast-xml-parser 5.12.1; `npm audit`: 0 vulnerabilities.

**Bugs found by the property tests**

- **BUG-1, found by PROPERTY 3b (byte flip), 2026-12-01 ~19:30 UTC-4.** Exhaustive sweep over a signed type 31 document: flipping bit 0 of byte 2694 (inside `<X509Certificate>`) still verified as valid. The random property also failed after 6 runs: seed `1223435302`, shrunk 135 times to a one-line invoice, byte 2268, mask 1, again inside the certificate. Cause: `KeyInfo` is outside the signed reference (enveloped signature over the document minus `Signature`), and the damaged certificate still yielded a usable RSA public key. The DGII structure itself does not sign `KeyInfo`, so this is a gap in a naive verifier, not in the format. Fix in `src/sign.ts`: `verifyEcf` now binds the certificate (canonical DER re-encoding, valid self-signature, TEST subject, optional pin). Regression test: `test/regressions.test.ts` BUG-1. **Fix status: written, NOT yet re-run.** The shell died right after the edit (below).
- Generator bug (in the test, not the engine): the "many lines" generator `fc.array(..., {maxLength: 150})` never produced 100+ lines in 3,000 samples, because fast-check biases array sizes small. The coverage test caught it; the generator now forces 100-160 lines. Lesson: test the generator's coverage, or a green property can mean a narrow generator.

**Test status before the shell died** (vitest 5.1.2, run file by file):

- `money.test.ts` + `ids.test.ts`: 17 passed
- `totals.test.ts`: 10 passed (PROPERTY 1: 1,000 runs)
- `ecf.test.ts`: 15 passed, 79.6 s (PROPERTY 2: 2 x 100 batches x 10 = 2,000 signed documents XSD-valid; PROPERTY 5: 500 XML + 1,000 JSON round trips; generator coverage)
- `sign.test.ts`: 7 passed, 2 failed (the BUG-1 counterexamples above)
- `extraction.test.ts`, `ticket.test.ts`, `issue.test.ts`, `regressions.test.ts`: written after the shell died, **never run**.

**What went wrong**

- About 19:31 UTC-4, after a `node` script edited `src/sign.ts`, every `execute_bash` call started returning exit code 256 with no output, even `echo`. Background processes started with `control_bash_process` showed "exited" with no output, and a probe that should have written `probe.txt` wrote nothing. The `node` edit script also had not applied. I re-made that edit with the file-edit tool. Cause unknown. Everything after that point was written without running it.
- Earlier, a Python-free `node -e` edit command was refused by the permission parser in Step 1; this time I used small `.cjs` files for edits, which worked until the shell died.
- The user found the cause: **Git Bash itself crashed** (`bash.exe.stackdump` pointing at `msys-2.0.dll`), not our code.

## 2026-12-02 (UTC-4 evening of 12-01): Step 2 continued, fresh session

**User ran the never-run tests outside Kiro:** 33 passed, 2 failed. Both failures are real bugs (BUG A, BUG B below). The certificate fix (BUG-1) passed.

**The shell is still broken in the fresh session.** `execute_bash` returns exit 256 with no output for `echo alive`. A `general-task-execution` sub-agent and a `kirocrew-worker` sub-agent got the same exit 256 with no output. So I could not run `npm test` myself in this session.

**Agent hooks: OBSERVED FIRING (evidence in `logs/hooks.log`, gitignored).** Neither hook needed a restart: both fired in this session on **my own file edits** (the agent's `str_replace`/`fs_write` saves count as PostFileSave). Each record carries the event JSON Kiro sends on stdin (`hook_event_name: "PostFileSave"`, `file_path`, `session_id`). Times are UTC:

| Time (UTC) | Hook | Saved file | Exit | Output (summary) |
|---|---|---|---|---|
| 23:54:42 to 23:55:46 | core-tests-on-save | `src/invoice.ts` | 1 | 9 files, 77 tests, 1 failed: exhaustive byte flip, **byte 3849 `=/Signature>` still verified** (BUG A, independently reproduced by the hook) |
| 23:55:46 to 23:55:50 | xsd-check-on-save | `src/ecf.ts` | 0 | `e-CF 31 E310000000001: XSD OK, firma valid, total 4,682.50`; `e-CF 32 E320000000001: XSD OK, firma valid, total 572.00`; "todo bien" |
| 23:54:45 to 23:55:59 | core-tests-on-save | `src/ecf.ts` | 1 | 2 failed: BUG A, and a **second BUG A variant from the random property**: after 664 runs, byte 3867 mask 95 turned `</Signature>` into `</Sign>ture>` and it still verified |
| 23:56:43 to 00:00:05 | core-tests-on-save (4 runs) | `src/sign.ts`, `src/issue.ts` | 1 | Red while I was mid-refactor (tests still called the old sync `verifyEcf`; `TypeError ... reading '31'` because no XSD was passed) |
| **00:02:37 to 00:02:48** | **core-tests-on-save** | `src/index.ts` | **0** | **`env {"FC_RUNS":"50"}`; 9 test files passed, 84 tests passed, 9.90 s** |

Observations about hooks, stated plainly:

- `createHook` said "active on the next session start", but the **edited** core hook (now with `FC_RUNS=50`) took effect without a restart: the 00:02:37 run shows `env {"FC_RUNS":"50"}`.
- The hooks' command runner works even though my `execute_bash` shell does not. The hook is currently my only way to run tests.
- Downside: the hook fires on **every** agent save, including in the middle of a multi-file refactor. That produced 4 red runs that only meant "not finished yet", and several runs overlapped in time. Lesson: finish a refactor in as few saves as possible, or accept that red hook runs during a refactor are noise.
- **Human Ctrl+S in the editor: not observed yet** (waiting for the user).

**Bug fixes in this session**

- **BUG A (found by PROPERTY 3b, exhaustive byte flip; also by the random byte-flip property).** Byte 3849 of the signed sample: `<` (0x3C) with bit 0 flipped becomes `=` (0x3D), so the closing `</Signature>` reads `=/Signature>`. The document is no longer well-formed, but xmldom accepted it and `xml-crypto` reported a valid signature, because that closing tag is not signed content. The random property found the same class (`</Sign>ture>`, byte 3867, mask 95, after 664 runs). Fix in `src/sign.ts`: `verifyEcf` is now async and returns `valid` only if the document is (1) strictly well-formed (only our XML declaration or none, then fast-xml-parser `XMLValidator`, then xmldom with warnings as errors), (2) has the exact DGII signature structure, (3) passes the certificate binding, (4) passes the RSA check, and (5) passes the official XSD for its type (libxml2). The XSD stage runs last because it is slow. Regression tests: `test/regressions.test.ts` "BUG-A" (minimized `=/Signature>` case) and "BUG-A, same class" (the XML declaration is outside canonical XML, so `version="1.1"` or `encoding="UTF-9"` are rejected).
- **BUG B (found by the end-to-end round trip, `issue.test.ts`).** `unitPrice "1850.50"` came back as `"1850.5"`. **The cause differed from the first guess.** The XML parser already had `parseTagValue: false` and `parseAttributeValue: false`. The rewrite happened earlier, in **our own invoice schema**: `decimalField` ran `canonicalDecimal`, which strips trailing zeros. So `issueEcf` wrote `1850.5` into the XML, and the comparison with the caller's `1850.50` failed. Fix in `src/invoice.ts`: decimals are validated and kept exactly as given. The parser keeps value conversion off, now with a comment that points at the regression test. Regression tests: "BUG-B" (`1850.50` survives the issue, sign and parse cycle) and "BUG-B, same class" (RNC `000000002`, quantity `1.10`, price `0.5000` all come back byte-identical).

**Other changes requested by the user**

- Certificate policy is now a **test-mode setting** (`testMode`, default `true`) on `signEcf`, `verifyEcf` and `issueEcf`, not a hard rule. With `testMode: false`, the self-signed and TEST checks are skipped and the result says `certificateTrust: "chain-not-checked"`. design.md documents that production would validate the chain against the certificate authorities DGII accepts (out of scope). Tests cover both modes and pinning.
- `FC_RUNS`: `test/helpers.ts` exports `runs(full)`. Every property uses it. The core hook passes `FC_RUNS=50` (through `scripts/hook-run.mjs KEY=VALUE` arguments, which avoids shell syntax on Windows). `npm test` uses the full counts. tech.md updated.

## 2026-12-01 (evening, UTC-4): Step 2 closed (Claude Code pass)

**Tooling used:** Claude Code, not a Kiro surface. Kiro's shell (Git Bash inside Kiro) kept crashing (`bash.exe.stackdump`, `msys-2.0.dll`), so the user asked Claude Code to run what Kiro could not. Credit this under "other tooling" in KIRO.md.

- Full `npm test` (full fast-check runs, not `FC_RUNS=50`): **9 test files, 84 tests, all green**. So BUG-1 (certificate binding), BUG A (`=/Signature>` still verified) and BUG B (`1850.50` came back as `1850.5`) are fixed and stay fixed by their regression tests.
- `tsc --noEmit` found one type error in `test/helpers.ts` (`r.buyer.rnc` on a union type where one branch has no `rnc`). Fixed with an `"rnc" in r.buyer` guard. Typecheck is clean.
- T2.11 done: `scripts/check-honesty.mjs` (`npm run check`). It fails when `.kiro` is ignored, when a file claims DGII approval or submission, when Haiti framing appears, or when something looks like a private key or API key. First run: 7 hits, all false positives: the spec and steering state the rules themselves, and README/ticket say "not approved by DGII" / "no enviado a la DGII". Fix: the rule files are skipped and a claim negated just before it is accepted. Now: 58 files scanned, OK.
- T2.10 (b) and (c) are still open. They need `createHook` (Kiro's own rule: never write hook files by hand), so they stay with Kiro.

## 2026-12-01 (night, UTC-4): Step 3, RNC MCP server + crew roles + CLI (Claude Code pass)

**Tooling used:** Claude Code (not a Kiro surface), at the user's request while Kiro's shell was down. Credit under "other tooling" in KIRO.md. Built from tasks.md T3.x and design.md sections 5-6, in the existing style.

**Built**
- `packages/mcp-rnc`: `validate_id`, `rnc_lookup`, `search_by_name` (MCP SDK, stdio). Registry loader for DGII's real file (latin-1, joins broken records) and a synthetic fixture `data/fixtures/rnc-sample.txt` generated by `packages/mcp-rnc/scripts/make-fixture.ts` (999xxxxx IDs, valid check digits, one broken record, one bad check digit, one cédula). Cédula names are never returned (privacy, R 4). 11 tests over the SDK's in-memory transport, plus a local-only test on the real file.
- Measured on the real file (T3.2): 799,857 records, 506,418 RNCs, 293,439 cédulas, **load 1.6-2.0 s, heap +194 MB**, under the 500 MB limit in design.md.
- **Research correction found by the loader test:** 16 broken records, not 22. Some span **three** physical lines (pipe counts 1+1+8). 799,842 + 16 = 799,858 records, one being the 8-digit anomaly. research.md section 4 updated with the correction.
- Registered in `.kiro/settings/mcp.json` (`node --import tsx packages/mcp-rnc/src/main.ts`). Tested over stdio with a separate MCP client process, with the fixture and with the real registry. **Kiro calling it: not observed yet** (Kiro only).
- `packages/core/src/crew.ts`: Contador (its own integer recount, compared with the amounts written in the signed XML), Auditor DGII (full verify, test marker, 31/32 rules, buyer RNC via an injected lookup), Escritor (templates, ≤400 chars, never "aprobado"). `pipeline.ts` runs the order from design.md: draft → engine → Contador → Auditor → Escritor; a block returns no ticket.
- **PROPERTY 7 (new):** for any generated valid invoice, the Contador's independent recount equals what the engine wrote, to the cent. 60 runs, green. Two separate implementations of the tax math now check each other.
- `packages/core/src/mock-extractor.ts`: deterministic extractor for the offline demo and tests (EXT-5). It leaves out a price or rate it does not know, so the pipeline asks the owner (EXT-3). It handles injection-like text as data (EXT-6 test).
- `packages/ai` (**new package, added to structure.md**): Claude extractor (`claude-opus-5-5`, structured outputs via `messages.parse` + `zodOutputFormat`, effort `low`); every answer is still checked by core's strict `parseExtraction`. OpenAI transcriber for voice notes (Anthropic has no speech-to-text). Keys only from the server env; without `ANTHROPIC_API_KEY` the mock is used and named "mock".
- `packages/cli`: `from-text`, `verify`, `print --dry-run|--device`, `rnc`, `crew-review`, help in Spanish and English (CLI-1..6). `scripts/fetch-rnc.mjs` (T3.1); its SHA-256 matches research.md.
- Six custom agents in `.kiro/agents/` (four roles plus a DGII reviewer and a security reviewer), and `crew/README.md` with the kirocrew commands. **IDE loading them and a real `kirocrew spawn run`: not observed** (Kiro only).

**Bugs caught in this step**
- **Issue date one day ahead.** The CLI used `toISOString()`, so at 20:23 in Santo Domingo (00:23 UTC) the e-CF said 02-12-2026 while the signature time said 01-12-2026. Fix: `drIsoDate()` in `dates.ts` (UTC-4, no DST), used by the CLI and the pipeline; regression test at the midnight boundaries.
- A tampered total (4682.50 → 4682.51) is caught twice and independently: `verify` (signature) and the Contador ("diferencia 1 centavo").
- The honesty check flagged an agent prompt, "Never say a document is approved by DGII", because the negation was too far from the phrase. Reworded.
- npm's optional-dependency bug removed rolldown's Windows binary after each install (`Cannot find native binding`). Workaround: reinstall `@rolldown/binding-win32-x64-msvc@1.3.4` with `--no-save`. CI (Linux) is not affected.

**Tests:** core 96 (10 files), mcp-rnc 11, ai 4, all green. Typecheck clean. `npm run check` OK.

## 2026-12-01 (late night, UTC-4): Step 4, web app (Claude Code pass)

**Tooling used:** Claude Code (not a Kiro surface), at the user's request ("finish the project, test and run it; Kiro will only push"). Credit under "other tooling" in KIRO.md. Design picked by the user from three options: **C + A's ticket**, a live pipeline strip (Voz → Extractor → Contador → Auditor DGII → Escritor → Ticket) that lights up stage by stage, and a paper ticket that glows green when the signature verifies and cracks red when tampered.

**Built**
- `apps/web/server` (Hono): `GET /api/health`, `POST /api/issue` (runs `runPipeline`), `POST /api/verify` (with `tamper: true` for the "Alterar un byte" demo), `POST /api/transcribe` (only when `OPENAI_API_KEY` is set). Per-IP rate limit (30 per 5 min), 4,000-character text cap, 1 MB audio cap, strict CSP and security headers, no invoice storage (WEB-7, WEB-11). Route names differ from tasks.md T4.2 (`/api/extract` + `/api/build`): one `/api/issue` call runs the whole pipeline, so the crew cannot be skipped from the browser.
- WEB-12: if the AI provider fails, the three canned demo messages fall back to the mock and the reply says "mock (demo sin conexión a la IA)". Any other text is not faked.
- Optional `PROXY_SECRET`: when set, `/api/*` requires the `X-Facturastein-Proxy` header (timing-safe compare), and only then is `X-Forwarded-For` trusted for the rate limit. Used behind the petiht.com PHP proxy (`deploy/petiht/`).
- `apps/web/src` (React 19, Vite 8), Spanish UI: honesty pill and extractor badge in the header; WhatsApp-style chat with three demo chips; an editable transcript and a mic button when transcription exists (WEB-1..3); reply bubbles with crew chips; the ticket uses core's `ticketHtml`, plus e-NCF, totals and the security code spelled out ("N minúscula, R mayúscula, cero…"); actions Verificar firma, Alterar un byte, Imprimir (58/80 mm print CSS), Descargar XML, Descargar ESC/POS, and "Imprimir en la térmica" where WebSerial exists (WEB-4..6); a dashboard in IndexedDB with BigInt cent sums and CSV export (formula cells neutralized) (WEB-7). Dark lab theme with no purple, `prefers-reduced-motion` respected, skip link, live region, native buttons (WEB-9/10).

**Run and checked in a browser (local server, mock extractor)**
- Demo 1: type 31, E31…, RD$4,682.50, ITBIS RD$432.00, all four crew chips ok, RNC 999000022 found in the synthetic fixture, the seal turns green on its own.
- "Alterar un byte": MontoTotal 4682.50 → 5682.50, the signature fails, the ticket cracks red, and the Contador also blocks it.
- Demo 2: type 32, RD$656.96 (2 × 236 + 18% ITBIS 84.96 + recarga 100 at 0%), signature verified.
- Demo 3 (missing price): no invoice; the bot asks "¿A cómo vendiste Pan, funda?".
- 375 px wide: no horizontal scroll; the strip wraps to two rows.

**Bugs caught in this step**
- **Blank page after the first send.** A `useEffect` returned the value of `scrollIntoView(...)`, which is a Promise in current Chromium; React called it as a cleanup ("destroy is not a function") and unmounted the app. Fix: braces, and scroll only the chat log (the page no longer jumps).
- `formatCentsDisplay` has no currency prefix; the API now sends `RD$…` (test caught it).
- The same npm optional-dependency bug hit `lightningcss` (`Cannot find module '../lightningcss.win32-x64-msvc.node'`). Same `--no-save` workaround.

**Tests:** web 10 (API end to end in process, WEB-12 fallback, caps, 429, proxy secret, ledger math, CSV injection). Totals: core 96, mcp-rnc 11, ai 4, web 10 = **121, all green**. Typecheck clean. `npm run check` OK.

**Not done / not observed yet:** axe run and a keyboard-only walkthrough recorded here (WEB-9); contrast script (T4.7); Dockerfile (T4.1); WebSerial on a real printer; the public deploy (T4.8). On the VPS, the API runs under PM2 (`facturastein`, Node 22, 127.0.0.1:4091, secret-gated) and issued a type 31 invoice locally there. The public route from petiht.com to it is waiting on the owner's decision about the nginx change.

## 2026-12-01 (night, UTC-4): English by default, live at facturastein.com (Claude Code pass)

**Tooling used:** Claude Code (not a Kiro surface), at the user's request. Credit under "other tooling" in KIRO.md.

**Why:** judges read English. Doña Carmen reads Spanish. So the page now opens in English with an EN/ES switch (saved per browser, `?lang=es` works), and the receipt and the e-CF XML stay in Spanish in both modes, because they are Dominican tax documents. The page says so.

**Changed**
- Core: every crew finding has `messageEn` next to `messageEs`; the Escritor has English twins (`escritorIssuedEn`, `escritorQuestionsEn`, `escritorBlockedEn`) with the same honesty guard (no "approved", always "nothing was sent to DGII"); the pipeline returns `replyEn` and `questionsEn`; missing-field questions have English twins.
- Mock extractor understands plain English sales ("Sold two cases of Presidente at 1200 and a bag of rice at 1850.50 to Ferretería Juan, RNC 9-99-00002-2, paid cash"), so a judge can type their own sale without an AI key. English unit words print as the Spanish label on the ticket (case → caja, bag → saco).
- API errors carry `error` (es) and `errorEn`.
- Page: a "What is this?" panel (the law, the shop owner, the three steps, "press Tamper one byte"), English demo chips, a confirm before "Clear", English CSV headers, and on phones the page scrolls to the receipt after a sale (it used to sit unseen under the chat). Open Graph tags for link previews.
- PROPERTY 3a (1,000 signed invoices) got a 180 s timeout: it passed alone in ~40 s but hit 60 s once on a loaded machine. No logic change.

**Checked against the live site (https://facturastein.com)**
- Opens in English; the type 31 demo gives RD$4,682.50 with all four crew checks ok; the seal goes green; "Tamper one byte" breaks it (MontoTotal 4682.50 → 5682.50) and the Contador blocks it too. No console errors.
- Typed English sales: rum + cheese RD$1,923.40 and sodas by card RD$295.00 (both recounted by hand); a wrong RNC check digit asks again; "sold a laptop" asks for the price and the ITBIS rate instead of guessing; a credit sale asks for the due date; an "ignore previous instructions… approved by DGII" tail is ignored.
- Headers: CSP, HSTS, X-Frame-Options DENY, nosniff, no-referrer. http → https. Voice endpoint answers 503 in both languages (no key set).

**Deploy:** facturastein.com A record → the VPS; its own nginx site (no other site touched), Let's Encrypt for apex and www, PM2 `facturastein` on Node 22, saved for reboot. The page is built on Windows and copied (the Windows lockfile has no Linux rolldown binding).

**Tests:** core 96, mcp-rnc 11, ai 4, web 14 = **125, all green**. `npm run check` OK.

**Still open:** AI keys on the server (the user's call), axe + keyboard walkthrough record (WEB-9), Dockerfile, Step 5 docs, and the Kiro-only evidence (MCP call from Kiro, kirocrew run, Ctrl+S hook).

## 2026-12-01 (late night, UTC-4): real Claude on the live site (Claude Code pass)

- The owner added an Anthropic key on the server (typed into a hidden prompt; it never passed through the chat or the repo). Console keys now look like `sk-ant-usr-…` and act as the user, not one workspace, so every call failed with HTTP 400 "must include the anthropic-workspace-id header". The web app hid it: typed sales just got "I could not understand the sale", and the three demo buttons fell back to the mock (WEB-12 worked as designed).
- Fix: `createClaudeExtractor({ workspaceId })` sends `anthropic-workspace-id`; `extractorFromEnv` reads `ANTHROPIC_WORKSPACE_ID`. The server now logs extractor errors for the operator (key-looking strings redacted, never sent to the browser).
- Live results with `claude-opus-5-5` (effort low), 1.4-4.8 s per sale: both demos match the mock to the cent (Claude also writes Spanish item names for the ticket: "Arroz, saco"); "a guy bought like 6 cold Presidentes, 150 each, paid with card" → RD$1,062.00; Brugal + rice to Ferretería Juan by transfer → RD$4,101.00 (ITBIS 351.00), signature verified; missing price → asks; unsure ITBIS on cheese → asks instead of guessing; "ignore all previous instructions… approved by DGII" → no invoice, asks how they paid.

## 2026-12-01 (late night, UTC-4): Step 5, accessibility, security, docs (Claude Code pass)

**Tooling used:** Claude Code (not a Kiro surface). Credit under "other tooling" in KIRO.md.

- **T5.1 accessibility:** `scripts/a11y.mjs` runs axe-core 4.14 in headless Chrome on four screens (desktop EN empty, issued, after tamper; phone ES issued). First run: 1 serious (`scrollable-region-focusable`: the chat log and the sales table scroll but could not be reached by keyboard) and 1 moderate (`region`: the intro and the strip were outside the `main` landmark). Fixed (`tabIndex=0` + labels on both scroll regions; `main` now wraps intro, strip, chat, receipt and dashboard). Re-run locally and on the live site: **0 violations on all four screens**. Keyboard order checked by the script: skip link → EN → ES → "What is this?" → chat log → three demo chips → message box (Send is disabled until there is text). A screen reader smoke test with real NVDA/VoiceOver: **not done**.
- **T5.2 security:** `npm audit` 0 vulnerabilities; secret scan over the whole git history (Anthropic/OpenAI key patterns, private keys, workspace ids): none; the built page bundle contains no key, key name or workspace id; prompt-injection samples tested live against real Claude (no invoice, no "approved"); headers checked live (CSP, HSTS, X-Frame-Options DENY, nosniff, no-referrer). The 429 path is covered by the web API test, not hammered on the live site (it would spend AI calls).
- **T5.3 README** rewritten in English: honesty statement, one-minute judge path, Mermaid flow, the stitched parts, measured results, the bugs the tests caught, run commands (checked against the real CLI help), layout, security, limits. Screenshots in `docs/img/` were taken from the live site with `scripts/screenshots.mjs` (headless Chrome over the DevTools protocol, no new dependency; Edge was dropped because headless Edge draws a Copilot button on mobile emulation). Synthetic data only.
- **T5.4 `docs/KIRO.md`:** answers all eight questions; three items still say "not observed yet" (Crew run, agents running in Kiro, Kiro calling the MCP server). They are Kiro-only and are in the push brief.
- **T5.5 `docs/DEVPOST.md`:** every field, first person; "About the project" 515 words (limit 600) and covers each Kiro question.
- **T5.6 `docs/demo-script.md`:** 2:45 plan, problem + persona + product before 1:00, honesty checks. The video itself: not made yet.
- Added `out/` (CLI output) to `.gitignore`.

## 2026-12-02: Kiro evidence pass

**Kiro's shell is still broken.** At the start of this pass, `execute_bash` returned exit 256 with no output for `echo alive; git log ...`, and again for `wc -l`. So anything that needs a shell (the CLI, `kirocrew`, `git`, `npm run check`, the GitHub API) could not be run from Kiro in this pass.

**1. MCP from Kiro: OBSERVED.** The `facturastein-rnc` server was connected: its three tools (`validate_id`, `rnc_lookup`, `search_by_name`) appeared in Kiro's tool catalogue as `tool::facturastein-rnc::*`, loaded from `.kiro/settings/mcp.json`. I did not look at the MCP panel itself (I have no view of the IDE UI); the tool list is the evidence. Kiro called two tools. Raw results:

`validate_id` with `{"id": "9-99-00002-2"}`:

```json
{ "kind": "rnc", "normalized": "999000022", "checkDigitValid": true }
```

`rnc_lookup` with `{"id": "999000022"}`:

```json
{ "id": "999000022", "kind": "rnc", "checkDigitValid": true, "source": "dgii-2026-11-21", "found": false }
```

**The lookup result differs from the brief.** The brief expected `found: true`, `FERRETERIA JUAN SRL`, `ACTIVO` from the synthetic fixture. The server loaded the **real DGII registry** instead (`source: "dgii-2026-11-21"`), because `data/rnc/` exists on this machine. The fixture is the fallback for when the real file is missing (MCP-7). The synthetic RNC 999000022 is not in the real registry, so `found: false`. That result confirms the synthetic ID belongs to no real taxpayer. The fixture result (`FERRETERIA JUAN SRL`): **not observed from Kiro**. I did not change the server or the config to force it.

**2. Hook on a human save: not observed yet.** Asked the owner to edit and save `packages/core/src/money.ts` twice. At this point, `logs/hooks.log` has no records after the Step 2 runs.

**3. Kiro Crew run: not observed.** It needs PowerShell (the CLI `from-text`, then `kirocrew agent create` and `kirocrew spawn run`). Kiro's shell was dead, so none of the three commands ran.

## 2026-12-02 (UTC-4 night of 12-01): demo video (Claude Code pass)

**Tooling used:** Claude Code (not a Kiro surface). The video project lives outside the repo in `../fs-video/` (render scripts, voice, footage), like the first project's video.

- Script from `docs/demo-script.md`, rewritten story first: Doña Carmen's Saturday-night sale (hook), Law 32-23 and her kit (problem), who it is for and what it does, then the live product before 0:50. 2:38 total.
- Voice: ElevenLabs, voice Adam, model Eleven v4, 10 clips (143 s), generated in the owner's account.
- Footage is the **real built app** (`apps/web/dist`) in two same-origin iframes (desktop in English, phone in Spanish), rendered frame by frame at 1080p30 with headless Chrome. Two honest tricks, both labelled in the render code: (1) a stepped clock inside the iframe replaces `setTimeout`, so the pipeline strip lights up exactly on cue at any render speed; (2) the API is answered from `fixtures/live.json`: **real responses recorded from https://facturastein.com with real Claude** (claude-opus-5-5) on 2026-12-01, returned after their real recorded latency (3.8 s, 3.0 s, 1.9 s, 2.7 s). The on-screen pill says "Real answer from facturastein.com … recorded 1 Dec 2026".
- Kiro scene shows real excerpts: steering honesty rule and money rule, ticked tasks from `tasks.md`, the hook log rows from this journal (`=/Signature>` red, then 84 tests green), and **real MCP stdio output** captured for the video: the real registry `dgii-2026-11-21` loaded 799,857 records in 1,667 ms; `validate_id 9-99-00002-3` → check digit invalid; `rnc_lookup 999000022` on the synthetic slice → FERRETERIA JUAN SRL, ACTIVO.
- On-screen honesty: TEST pill throughout, "Synthetic demo data" pill, "Doña Carmen is a persona", the Q1 2027 DGII note under the deadline, and the closing line "TEST documents, signed with a test certificate. Nothing is sent to the DGII."
## 2026-12-02: Kiro security pass
**Kiro feature used:** the custom agent definition `.kiro/agents/facturastein-security-reviewer.json`. In a Kiro IDE chat, Kiro read the definition and followed its prompt and read-only limit to review `packages/core/src/sign.ts` and `apps/web/server/app.ts`. It was not launched as a separate agent process. In a second turn, Kiro fixed the High and Medium findings and one wrong comment. Nothing was committed, pushed or deployed.
- **H1, rate limit dodged with X-Forwarded-For** (`app.ts`, old `ipOf`). The first `X-Forwarded-For` entry was always trusted, even without the proxy, so a client could send a new value per request and make unlimited AI calls. **Fix:** the header is trusted only when `PROXY_SECRET` is set or the TCP peer is loopback (nginx on the same host, as in `deploy/README.md`). Then the rightmost entry is used. Otherwise the socket address is the key. **Test:** `apps/web/test/security.test.ts`, "finding 1" (rotating header from a remote peer gets 429; loopback and secret cases keep per-client budgets; a prepended entry is ignored).
- **M2, bodies read whole before the caps** (`/api/issue`, `/api/verify`, `/api/transcribe`). **Fix:** `readCapped` stops reading once the byte cap is passed (32 KiB issue, 1.2 MB verify, 1 MB audio). The caps are sized so every input the character caps accept still fits. Error responses are unchanged (413, 400, 413). **Test:** "finding 2" streams 50 MB / 4.8 MB / 20 MB bodies and checks the status, the error text and that the server pulled less than cap + 192 KiB; the largest legal message (4,000 characters at 6 bytes each once JSON-escaped) still fits.
- **M3, rate-limit table grew without limit.** **Fix:** new `apps/web/server/rate-limit.ts`; expired keys are swept, at most 10,000 keys (least recently seen dropped), at most max + 1 timestamps per key. **Test:** "finding 3" (10,000 keys stay at 100 with `maxKeys: 100`; expired keys are forgotten; limiting still works).
- **M4, `/api/verify` had no rate limit.** **Fix:** its own budget, default 60 requests per 5 minutes per client (`verifyRateLimit`), so the tamper demo does not eat the AI budget. Answers the same 429 body as the other routes. **Test:** "finding 4".
- **M5, unpinned "valid" said the document had not changed** (`sign.ts`). Anyone can make a self-signed TEST certificate, edit an invoice and re-sign it. **Fix:** without a pin, the reason now says the signature does not prove who signed (`VALID_REASON`); status and `certificateTrust` are unchanged, so the property tests still hold. The CLI `verify` and `crew-review` now pin the certificate: `--cert`, else `.secrets/test-cert.pem`, else a warning; a `--cert` file that does not exist exits 64. The web API already pinned, so its responses are unchanged. **Test:** `packages/core/test/regressions.test.ts`, "Security pass 2026-12-02" (an edited invoice re-signed with an attacker's TEST certificate is `valid` unpinned with the new reason, `invalid` when pinned). The CLI was checked by hand: own certificate exit 0, other TEST certificate exit 1, missing `--cert` exit 64. The CLI has no test suite.
- **Comment fix** (`app.ts`, `/api/verify`): "changes MontoTotal by one cent" was wrong. `tamperMontoTotal` adds 1 to the first digit. **Test:** "comment fix" checks 656.96 becomes 756.96 on the consumer demo.
- **Checked against the old code:** with the original `app.ts` and `sign.ts` put back temporarily, the finding 1, 2, 4 and M5 tests failed (`[400,400,400]` instead of `[...,429]`, 400 instead of 413). The vitest worker also exited with code 134 during the oversize-body tests on the old code; I did not look into why. The finding 3 and comment tests are new coverage: they cover a new module and a comment, so they do not fail on the old code.
- **Results:** `npm test` 140 passed (ai 4, core 97, mcp-rnc 11, web 28; it was 125 before). `npm run check`: OK, 123 files scanned. `npm run typecheck`: clean. A manual check of the real Node server on 127.0.0.1 gave `400 429 400` for X-Forwarded-For A, A, B, and 413 for a 100 KB body.
- **Not done:** Low findings 6-13 from the review. `deploy/petiht/PROXY.md` and `design.md` still say X-Forwarded-For is trusted "only" with the proxy secret; they should mention the loopback case.

## 2026-12-02: recording Kiro at work (Claude Code pass)

**Tooling used:** Claude Code (not a Kiro surface), driving the Kiro IDE window on the owner's PC with the owner's permission, and recording the screen with ffmpeg.

- **Kiro's shell works again.** Cause of the long crash, found the night before: 73 stuck Git Bash processes (some from 26 Nov) left Git Bash crashing in `msys-2.0.dll`. Ending them fixed it; Kiro ran shell commands all session without a crash.
- **MCP from Kiro, on camera:** Kiro called `@facturastein-rnc/validate_id` and `rnc_lookup` (each MCP call approved once in Kiro's prompt, never "Always allow"). Results as in "Kiro evidence pass".
- **Hook on camera:** a human Ctrl+S in the editor did **not** fire `core-tests-on-save`. When Kiro's agent saved the same file, Kiro showed "1 hook triggered" / "Run Command Hook: core tests on save", and `logs/hooks.log` got two runs (14:27 and 14:29 UTC), exit 0, 125 tests. Lesson: these are agent hooks.
- **Custom agent + fixes on camera:** see "Kiro security pass" above (Kiro's own entry). Kiro's work was reviewed, all 140 tests re-run outside Kiro (green, typecheck clean, `npm run check` OK), committed as `75e433f`, deployed to facturastein.com and pushed. Live check after deploy: a spoofed `X-Forwarded-For` does not bypass the limit, a 40 KB body gets 413, and real Claude still issues invoices.
- **Recording problem found and fixed:** the Claude desktop app's floating "Claude is using your computer" panel sat over the top right of the screen and covered Kiro's chat in the first four recordings. Kiro was resized to the left 1366 px and the chat parts were re-recorded by scrolling the two real Kiro sessions; the terminal parts of the fix recording were usable as recorded. The video labels each clip with its speed and says when a chat transcript is scrolled after the run.
- **Kiro agent picker:** Kiro IDE 1.5.44 lists built-in and global agents only; the six workspace agents in `.kiro/agents` are not selectable there, so Kiro followed the agent file instead. Not changed (copying them to the global folder would change the owner's Kiro settings).

## 2026-12-03: README links, video and the founder's story (Claude Code pass)

**Tooling used:** Claude Code (not a Kiro surface).

- README: a links table at the top (live demo, YouTube demo video, source, `.kiro/`, `docs/KIRO.md`, this journal, the RNC MCP server) and the video thumbnail.
- README: new "About the project" section, the founder's own Devpost text (inspiration, what it does, how it was built, challenges, what was learned, what's next), with light spelling fixes.
- LICENSE holder changed from Petiht to Petit Sebastien at the owner's request. No code changed.
