// EXT-5: without a server key the deterministic mock is used, and the UI can say so (name "mock").
import { describe, expect, it } from "vitest";
import { CLAUDE_MODEL, extractorFromEnv, mockExtractor, transcriberFromEnv } from "../src";

describe("@facturastein/ai", () => {
  it("falls back to the mock extractor when no ANTHROPIC_API_KEY is set", () => {
    expect(extractorFromEnv({}).name).toBe("mock");
    expect(extractorFromEnv({ ANTHROPIC_API_KEY: "x", FACTURASTEIN_EXTRACTOR: "mock" }).name).toBe("mock");
  });

  it("uses Claude when a key is set (no network call here)", () => {
    expect(extractorFromEnv({ ANTHROPIC_API_KEY: "test-key-not-real" }).name).toBe(CLAUDE_MODEL);
  });

  it("has no transcriber without OPENAI_API_KEY (the web app hides the microphone)", () => {
    expect(transcriberFromEnv({})).toBeUndefined();
  });

  it("the mock returns the same draft shape the model must return", async () => {
    expect(await mockExtractor.extract("Vendí dos litros de aceite a 236, en efectivo")).toEqual({
      items: [{ name: "Aceite, litro", quantity: "2", unitPrice: "236", rate: "ITBIS18", kind: "BIEN" }],
      payment: "EFECTIVO",
    });
  });
});
