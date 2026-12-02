// Transcriber adapter (design.md section 7): voice note (webm/ogg) -> Spanish text. Anthropic has no
// speech-to-text, so this adapter uses OpenAI's transcription endpoint when OPENAI_API_KEY is set on the
// server. Without a key the web app hides the microphone and says why (EXT-5); typed messages still work.
import OpenAI, { toFile } from "openai";

export interface Transcriber {
  name: string;
  transcribe(audio: Uint8Array, mimeType: string): Promise<{ text: string } | { error: string }>;
}

export const MAX_AUDIO_BYTES = 1_000_000; // design.md: 1 MB audio cap

export function createOpenAiTranscriber(apiKey: string, model = "whisper-1"): Transcriber {
  const client = new OpenAI({ apiKey });
  return {
    name: `openai:${model}`,
    async transcribe(audio, mimeType) {
      if (audio.byteLength > MAX_AUDIO_BYTES) return { error: "La nota de voz es muy larga (máximo 1 MB)." };
      try {
        const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "mp4" : "webm";
        const file = await toFile(audio, `nota.${ext}`, { type: mimeType });
        const r = await client.audio.transcriptions.create({ file, model, language: "es" });
        const text = r.text.trim();
        return text === "" ? { error: "No se escuchó nada en la nota de voz." } : { text };
      } catch (e) {
        if (e instanceof OpenAI.APIError) return { error: `No pude transcribir la nota (${e.status ?? "red"}).` };
        throw e;
      }
    },
  };
}
