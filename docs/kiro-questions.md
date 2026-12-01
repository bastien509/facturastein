# Kiro questions from the official hackathon rules

Supplied by the project owner on 2026-12-01 (the rules page itself returned HTTP 403 to my fetcher). `docs/KIRO.md` (Step 5) must answer every question below, with real artifacts and "not observed" where true.

1. **Kiro IDE, CLI, Web, Crew:** which did you use? How did they differ, if you tried multiple?
2. **Custom agents:** did you create or use any? Which Kiro app did you try them in? How did they impact your build?
3. **Agent hooks:** what specific workflows did you automate? How did they improve your process?
4. **Spec-driven development:** how did you structure your spec? How did it improve your process? How did it compare to vibe coding?
5. **Steering docs:** how did you use steering to improve Kiro's responses? Which strategy made the biggest difference?
6. **MCP:** how did extending Kiro help your project? What did MCP enable that would otherwise be hard or impossible?
7. **Property-based testing:** did PBT catch issues unit tests missed? Which requirements did you enable PBT for?
8. **Kiro powers:** which powers did you use for bundled best practices? Any third-party tooling you would not have used otherwise?

## Where the evidence lives (kept current in the journal)

| Question | Evidence to collect |
|---|---|
| 1 | `docs/kiro-journal.md` entries per tool; Kiro CLI status (not installed on 2026-12-01); Crew 0.13.1 runs |
| 2 | `.kiro/agents/*.json`, `crew/`, real `kirocrew spawn run` outputs (Step 3) |
| 3 | `.kiro/hooks/*`, journal entries recording whether each hook fired |
| 4 | `.kiro/specs/facturastein/*`, task ticks, what changed after the spec |
| 5 | `.kiro/steering/*`; observation that steering text was injected into the session |
| 6 | `.kiro/settings/mcp.json`, real tool-call results in the journal (Step 3) |
| 7 | Property tests in `packages/core/test`, counterexamples and bugs found (journal) |
| 8 | Powers panel findings (Step 3); none installed on 2026-12-01 |
