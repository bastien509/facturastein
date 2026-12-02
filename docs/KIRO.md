# How Kiro was used

Answers to the eight Kiro questions in the Kiroween rules ([kiro-questions.md](kiro-questions.md)). Every claim points at a file in this repo or an entry in the [Kiro journal](kiro-journal.md). Where something did not happen, it says **not observed**.

**Who did what.** Kiro (IDE 1.5.44) did the research, steering, spec, hooks and the first half of the engine. On 2026-12-01 Kiro's built-in Git Bash crashed (`bash.exe.stackdump`, `msys-2.0.dll`) and stayed broken in a fresh session. From then on the owner used **Claude Code** to run what Kiro could not: tests, the rest of the engine, the MCP server, the web app and the deploy. Claude Code followed Kiro's steering, spec and task list and logged every pass in the same journal as "Claude Code, not a Kiro surface". Kiro creates the repo and pushes it.

## 1. Kiro IDE, CLI, Web, Crew: which did we use?

- **Kiro IDE: yes, the main tool.** Agent sessions with shell, file, web fetch and web search tools. They downloaded the DGII XSDs, PDFs and the 23 MB taxpayer registry; analysed them with `pdftotext`, Python and Node; and wrote the steering, the spec and the first engine code ([journal, Step 1](kiro-journal.md)).
- **Kiro Crew 0.13.1: installed and inspected.** We read its skill file, listed agents and wrote the crew mapping in [crew/README.md](../crew/README.md). It is not on PATH on Windows and only works from PowerShell with its full path. A real `kirocrew spawn run`: **not observed yet** (see the journal for the final status).
- **Kiro CLI: not installed** on the dev machine (`kiro` is the IDE launcher). **Kiro Web: not used.**
- **How they differed:** the IDE is where the spec, steering and hooks live and act. Crew is a separate command-line runner for agents defined as JSON, which is why our agents are JSON files the IDE and Crew can share.

## 2. Custom agents

Six agents in [.kiro/agents/](../.kiro/agents): four match the runtime crew (`facturastein-extractor`, `-contador`, `-auditor`, `-escritor`) and two are development reviewers (`facturastein-dgii-reviewer`, `facturastein-security-reviewer`). Each loads the steering, is read-only except for running the CLI and tests, and the ones that need the registry start our MCP server themselves.

**Impact:** writing the agents forced us to decide what each crew role may and may not do, and that became the runtime design. The Contador and the Auditor are deterministic code; the model is only allowed to extract. The web app runs the same roles in code ([packages/core/src/crew.ts](../packages/core/src/crew.ts)), so the demo never depends on an agent runtime being up.

**Observed on 2 Dec 2026 (recorded on video):** in a Kiro IDE chat, Kiro read `.kiro/agents/facturastein-security-reviewer.json` and followed its prompt and read-only limit. It reviewed `sign.ts` and `app.ts` and reported 13 findings with file and line. In the next turn Kiro fixed the High and Medium ones, added regression tests, proved they fail on the old code, and logged it all (journal, "Kiro security pass"). Honest limit: Kiro IDE 1.5.44's agent picker lists built-in and global agents only, so our workspace agents were *followed* from their files, not selected from the picker. A `kirocrew spawn run`: **not observed**.

## 3. Agent hooks

Two hooks, created with Kiro's `createHook` tool (never hand-written):

- [core-tests-on-save](../.kiro/hooks/core-tests-on-save.json): on any save under `packages/core/src`, run the core suite with fast-check capped at 50 runs.
- [xsd-check-on-save](../.kiro/hooks/xsd-check-on-save.json): on a save of an official XSD or the e-CF builder, build, sign and XSD-validate one type 31 and one type 32 sample.

**Observed firing** (journal, "Step 2 continued"): both fired on Kiro's own file edits, with timestamps and exit codes in `logs/hooks.log`. The core hook **independently reproduced a real bug**: flipping one bit turned `</Signature>` into `=/Signature>` and the document still verified. After the fix it went green (84 tests, 9.9 s with `FC_RUNS=50`).

**Observed again on 2 Dec 2026 (recorded on video):** Kiro's chat showed "1 hook triggered" and "Run Command Hook: core tests on save" after Kiro's agent saved `money.ts`; both runs exited 0. The hook also fired during Kiro's security fixes. Two things we learned: these hooks fire on **agent** saves, not on a human Ctrl+S in the editor; and the hook script runs every workspace's tests (125, later 140), not only core as its description says. Kiro noticed that mismatch itself.

**How it helped:** while Kiro's shell was dead, the hooks were the only way Kiro could still run tests. **The honest downside:** they fire on every agent save, so a multi-file refactor produced four red runs that only meant "not finished yet".

## 4. Spec-driven development

[.kiro/specs/facturastein/](../.kiro/specs/facturastein): `requirements.md` (68 EARS requirements in groups: engine, extraction, crew, web, CLI, MCP, hackathon), `design.md`, and `tasks.md` (49 tasks in five steps, each with an exit check, plus a cut list and a "never cut" list).

**How it helped:** the spec decided the hard things before any code. Money is integer cents; ITBIS is computed per rate group, not per line; the XSD runs on the *signed* document, because DGII's schema has a mandatory signature slot; and the model never computes taxes. When the plan changed, the spec changed first (own XML serializer, certificate binding, one `/api/issue` call instead of two).

**Compared with vibe coding:** the requirements gave the tests something to aim at: the property tests come straight from the invariants in the spec, and the research step even corrected the brief (the RNC check digit does not catch every typo, so that requirement was amended before any code). The cost is up-front time and keeping three files in sync. Note: the spec files were written by hand into the folder, not through the IDE's spec UI (journal, Step 1).

## 5. Steering docs

Three files, all `inclusion: always`: [product.md](../.kiro/steering/product.md) (problem, persona Doña Carmen, honesty rule, business model, "do not"), [tech.md](../.kiro/steering/tech.md) (bigint money, the six invariants, signing, security), [structure.md](../.kiro/steering/structure.md) (packages and dependency direction).

**What made the biggest difference:** a short, non-negotiable **honesty rule**: never claim DGII approval or submission, and print `PRUEBA - NO ENVIADO A DGII` everywhere. It is enforced three ways: by the steering, by a guard in the Escritor, and by `scripts/check-honesty.mjs` (`npm run check`), which fails the build on an approval claim, off-brief framing, a secret, or an ignored `.kiro`. Observed: Kiro received each steering file back as an injected rule right after writing it, and later code followed `tech.md` without being told again (journal, Steps 1 and 2).

## 6. MCP

We wrote our own MCP server, [packages/mcp-rnc](../packages/mcp-rnc), over the DGII's public taxpayer registry, with tools `validate_id`, `rnc_lookup` and `search_by_name`. It is registered for Kiro in [.kiro/settings/mcp.json](../.kiro/settings/mcp.json).

**What it enabled:** the registry is a 92 MB latin-1 text file with 799,857 records, some broken across three lines. No model can hold or query it. As a tool, any agent can check in milliseconds whether a buyer's RNC exists and is active. It loads in 1.6 to 2.0 s. That matters because the RNC check digit alone lets 3.2% of single-digit typos through. Cédula holders' names are never returned. Tested over stdio with a separate MCP client against the synthetic fixture and the real file. **Kiro calling the tools: observed** (journal, "Kiro evidence pass"). Kiro loaded the server from `.kiro/settings/mcp.json` and called `validate_id("9-99-00002-2")`, which returned a valid RNC check digit. It also called `rnc_lookup("999000022")`, which searched the real DGII registry (`source: "dgii-2026-11-21"`) and answered `found: false`, as it should for a synthetic ID that belongs to no real taxpayer.

## 7. Property-based testing

fast-check properties in [packages/core/test](../packages/core/test), enabled for the engine requirements (totals, XSD, signing, round trip, extraction, crew):

1. Totals are exact (integer recount).
2. Every generated e-CF passes the official XSD after signing.
3. (a) Sign then verify always succeeds, over 1,000 random invoices. (b) Changing any single byte breaks verification, both randomly and in an exhaustive sweep over every byte.
4. ID validators: a cédula (Luhn) rejects every single-digit change; an RNC (mod 11) rejects a single-digit change in positions 1-8 exactly when the check digit changes. This is the amended invariant: Kiro's research showed the original "rejects every change" claim was false for RNCs.
5. `parse(serialize(invoice))` is identical.
6. The extraction schema rejects malformed objects and never returns a partial result.
7. The Contador's independent recount equals what the engine wrote, to the cent.

**What PBT caught that unit tests missed:** (1) a bit flip inside the embedded certificate still verified, because DGII's structure does not sign `KeyInfo` (seed `1223435302`, shrunk to a one-line invoice); (2) `</Signature>` → `=/Signature>` still verified; (3) our own "many lines" generator never produced 100+ lines in 3,000 samples, so a green property was really a narrow one. All three are fixed and are regression tests.

## 8. Kiro powers

**None installed or used** (journal, Step 1). No third-party tooling came in through powers.

## Other tooling, stated plainly

- **Claude Code** (see "Who did what").
- **Claude API** (`claude-opus-5-5`) is part of the product: it reads the sale message, inside a strict schema.
- **OpenAI Whisper** for voice notes, only when a key is set, because Anthropic has no speech-to-text.
