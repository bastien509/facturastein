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
