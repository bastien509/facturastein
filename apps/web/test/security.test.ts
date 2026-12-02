// Regression tests for the 2026-12-02 security pass (docs/kiro-journal.md). One block per finding.
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { generateTestCertificate } from "@facturastein/core";
import { loadOfficialXsds } from "@facturastein/core/node/xsd-files";
import { MAX_AUDIO_BYTES, mockExtractor, type Transcriber } from "@facturastein/ai";
import { loadDefaultRegistry } from "@facturastein/mcp-rnc";
import { MAX_ISSUE_BODY_BYTES, MAX_VERIFY_BODY_BYTES, createApp, type AppDeps } from "../server/app";
import { createRateLimiter } from "../server/rate-limit";
import { DEMO_MESSAGES } from "../src/demos";
const repo = resolve(__dirname, "../../..");
const xsd = loadOfficialXsds(resolve(repo, "data/dgii/xsd"));
const signing = generateTestCertificate(new Date());
const registry = loadDefaultRegistry({ preferFixture: true });
const make = (extra: Partial<AppDeps> = {}) =>
  createApp({ extractor: mockExtractor, registry, xsd, signing, now: () => new Date("2026-12-01T15:00:00Z"), ...extra });
type App = ReturnType<typeof make>;
/** Node server bindings as @hono/node-server passes them, so getConnInfo sees a TCP peer. */
const peer = (remoteAddress: string) => ({ incoming: { socket: { remoteAddress, remotePort: 50000, remoteFamily: remoteAddress.includes(":") ? "IPv6" : "IPv4" } } });
/** An empty message is cheap (400 after the rate-limit hit), so it measures the limiter without running the pipeline. */
const issueFrom = async (app: App, from: string, xff?: string, headers: Record<string, string> = {}) =>
  (
    await app.request(
      "/api/issue",
      { method: "POST", headers: { "content-type": "application/json", ...(xff ? { "x-forwarded-for": xff } : {}), ...headers }, body: '{"message":""}' },
      peer(from),
    )
  ).status;
/** A body stream that counts how many bytes the server actually pulled. */
function countingStream(totalBytes: number, chunk = 64 * 1024) {
  const state = { pulled: 0 };
  const stream = new ReadableStream<Uint8Array>({
    pull(ctrl) {
      if (state.pulled >= totalBytes) return ctrl.close();
      const n = Math.min(chunk, totalBytes - state.pulled);
      state.pulled += n;
      ctrl.enqueue(new Uint8Array(n).fill(0x20));
    },
  });
  return { stream, state };
}
describe("finding 1: X-Forwarded-For is trusted only from our own proxy", () => {
  it("a remote client cannot dodge the limit by rotating X-Forwarded-For", async () => {
    const app = make({ rateLimit: { max: 2, windowMs: 60_000 } });
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push(await issueFrom(app, "203.0.113.7", `198.51.100.${i}`));
    expect(codes).toEqual([400, 400, 429]);
  });
  it("behind nginx on loopback, each forwarded client has its own budget", async () => {
    const app = make({ rateLimit: { max: 1, windowMs: 60_000 } });
    expect(await issueFrom(app, "127.0.0.1", "198.51.100.1")).toBe(400);
    expect(await issueFrom(app, "127.0.0.1", "198.51.100.1")).toBe(429);
    expect(await issueFrom(app, "::ffff:127.0.0.1", "198.51.100.2")).toBe(400);
  });
  it("uses the rightmost entry (the one the proxy wrote), not one the client prepended", async () => {
    const app = make({ rateLimit: { max: 1, windowMs: 60_000 } });
    expect(await issueFrom(app, "127.0.0.1", "10.0.0.1, 198.51.100.9")).toBe(400);
    expect(await issueFrom(app, "127.0.0.1", "10.0.0.2, 198.51.100.9")).toBe(429);
  });
  it("with the proxy secret, the forwarded address is trusted from a remote peer", async () => {
    const app = make({ rateLimit: { max: 1, windowMs: 60_000 }, proxySecret: "s3cret-value" });
    const h = { "x-facturastein-proxy": "s3cret-value" };
    expect(await issueFrom(app, "203.0.113.7", "198.51.100.1", h)).toBe(400);
    expect(await issueFrom(app, "203.0.113.7", "198.51.100.2", h)).toBe(400);
    expect(await issueFrom(app, "203.0.113.7", "198.51.100.2", h)).toBe(429);
  });
});
describe("finding 2: bodies are capped while reading, with the same error responses", () => {
  it("/api/issue: a huge streamed body is cut off early and answers the usual 413", async () => {
    const { stream, state } = countingStream(50 * 1024 * 1024);
    const res = await make().request("/api/issue", { method: "POST", headers: { "content-type": "application/json" }, body: stream, duplex: "half" } as RequestInit);
    expect(res.status).toBe(413);
    expect((await res.json()).errorEn).toBe("The message is too long (max 4000 characters).");
    expect(state.pulled).toBeLessThan(MAX_ISSUE_BODY_BYTES + 3 * 64 * 1024);
  });
  it("/api/issue: a declared Content-Length over the cap is refused before reading", async () => {
    const body = JSON.stringify({ message: "hola", pad: "x".repeat(MAX_ISSUE_BODY_BYTES) });
    const res = await make().request("/api/issue", { method: "POST", headers: { "content-type": "application/json", "content-length": String(body.length) }, body });
    expect(res.status).toBe(413);
  });
  it("/api/issue: the largest allowed message, JSON-escaped at 6 bytes per character, still fits", async () => {
    const body = JSON.stringify({ message: "a" + "\u0001".repeat(3999) });
    expect(body.length).toBeLessThanOrEqual(MAX_ISSUE_BODY_BYTES);
    const res = await make().request("/api/issue", { method: "POST", headers: { "content-type": "application/json" }, body });
    expect(res.status).not.toBe(413);
  });
  it("/api/verify: an oversize body answers the usual 400", async () => {
    const { stream, state } = countingStream(MAX_VERIFY_BODY_BYTES * 4);
    const res = await make().request("/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body: stream, duplex: "half" } as RequestInit);
    expect(res.status).toBe(400);
    expect((await res.json()).errorEn).toBe("XML is empty or too large.");
    expect(state.pulled).toBeLessThan(MAX_VERIFY_BODY_BYTES + 3 * 64 * 1024);
  });
  it("/api/transcribe: an oversize voice note is cut off early, answers the usual 413 and never reaches the transcriber", async () => {
    let calls = 0;
    const transcriber: Transcriber = { name: "fake", transcribe: async () => (calls++, { text: "hola" }) } as unknown as Transcriber;
    const { stream, state } = countingStream(20 * 1024 * 1024);
    const res = await make({ transcriber }).request("/api/transcribe", { method: "POST", headers: { "content-type": "audio/webm" }, body: stream, duplex: "half" } as RequestInit);
    expect(res.status).toBe(413);
    expect((await res.json()).errorEn).toBe("The voice note is too long (max 1 MB).");
    expect(state.pulled).toBeLessThan(MAX_AUDIO_BYTES + 3 * 64 * 1024);
    expect(calls).toBe(0);
  });
});
describe("finding 3: the rate-limit table stays bounded", () => {
  it("never tracks more than maxKeys clients, dropping the least recently seen", () => {
    let t = 0;
    const rl = createRateLimiter({ max: 1, windowMs: 60_000, maxKeys: 100 }, () => t);
    for (let i = 0; i < 10_000; i++) rl.hit(`198.51.${i >> 8}.${i & 255}`);
    expect(rl.size).toBe(100);
    expect(rl.hit("198.51.39.15")).toBe(true); // the most recent key is kept (i = 9999), so it is now over max 1
  });
  it("forgets clients whose last hit is outside the window", () => {
    let t = 0;
    const rl = createRateLimiter({ max: 1, windowMs: 1000 }, () => t);
    for (let i = 0; i < 500; i++) rl.hit(`k${i}`);
    expect(rl.size).toBe(500);
    t = 1000;
    rl.hit("fresh");
    expect(rl.size).toBe(1);
  });
  it("still limits within the window", () => {
    let t = 0;
    const rl = createRateLimiter({ max: 2, windowMs: 1000 }, () => t);
    expect([rl.hit("a"), rl.hit("a"), rl.hit("a")]).toEqual([false, false, true]);
    t = 2000;
    expect(rl.hit("a")).toBe(false);
  });
});
describe("finding 4: /api/verify is rate-limited, with its own budget", () => {
  it("answers 429 with the usual body once the verify budget is spent; issue is unaffected", async () => {
    const app = make({ verifyRateLimit: { max: 1, windowMs: 60_000 }, rateLimit: { max: 5, windowMs: 60_000 } });
    const verify = () => app.request("/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body: '{"xml":""}' });
    expect((await verify()).status).toBe(400);
    const limited = await verify();
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: "Demasiadas solicitudes. Espera unos minutos.", errorEn: "Too many requests. Wait a few minutes." });
    expect((await app.request("/api/issue", { method: "POST", headers: { "content-type": "application/json" }, body: '{"message":""}' })).status).toBe(400);
  });
});
describe("comment fix: 'Alterar un byte' changes the first digit of MontoTotal, not one cent", () => {
  it("656.96 becomes 756.96 on the consumer demo", async () => {
    const app = make();
    const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const r = await (await post("/api/issue", { message: DEMO_MESSAGES[1].text.es })).json();
    const v = await (await post("/api/verify", { xml: r.invoice.xml, tamper: true })).json();
    expect(v.changed).toEqual({ from: "656.96", to: "756.96" });
    expect(v.status).not.toBe("valid");
  });
});
