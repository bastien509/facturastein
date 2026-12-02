// @facturastein/ai: model adapters used by the CLI and the web API. Keys come ONLY from the server
// environment (EXT-5); without ANTHROPIC_API_KEY the deterministic mock extractor from core is used and the
// UI says so.
import { mockExtract } from "@facturastein/core";
import { createClaudeExtractor } from "./claude-extractor";
import { createOpenAiTranscriber, type Transcriber } from "./transcriber";

export { CLAUDE_MODEL, createClaudeExtractor } from "./claude-extractor";
export { MAX_AUDIO_BYTES, createOpenAiTranscriber, type Transcriber } from "./transcriber";

export interface Extractor {
  /** "mock" or the model id; shown in the crew panel. */
  name: string;
  extract(message: string): Promise<unknown>;
}

export const mockExtractor: Extractor = { name: "mock", extract: async (m) => mockExtract(m) };

export function extractorFromEnv(env: NodeJS.ProcessEnv = process.env): Extractor {
  if (env.FACTURASTEIN_EXTRACTOR === "mock" || !env.ANTHROPIC_API_KEY) return mockExtractor;
  return createClaudeExtractor({ apiKey: env.ANTHROPIC_API_KEY, workspaceId: env.ANTHROPIC_WORKSPACE_ID || undefined });
}

export function transcriberFromEnv(env: NodeJS.ProcessEnv = process.env): Transcriber | undefined {
  return env.OPENAI_API_KEY ? createOpenAiTranscriber(env.OPENAI_API_KEY) : undefined;
}
