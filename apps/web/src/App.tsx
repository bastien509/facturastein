// Facturastein web app (design C + A's ticket): a WhatsApp-style chat, a live pipeline strip that lights up stage
// by stage, and a paper ticket that glows green when the signature verifies and cracks red when tampered.
// English by default (judges), Spanish one click away (shop owners). The receipt itself is always Spanish.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, type CrewReport, type CrewStatus, type Health, type IssueResponse, type VerifyResponse } from "./api";
import { DEMO_MESSAGES } from "./demos";
import { STRINGS, initialLang, saveLang, spell, type Lang, type Strings } from "./i18n";
import { ledger, money, summarize, toCsv, toRow, type LedgerRow } from "./ledger";

type StageState = "idle" | "active" | CrewStatus;
const STAGES = ["Voz", "Extractor", "Contador", "Auditor DGII", "Escritor", "Ticket"] as const;
type Stage = (typeof STAGES)[number];

/** Bot turns keep both languages so switching language re-renders the whole conversation. */
interface ChatTurn {
  id: number;
  from: "owner" | "bot";
  es: string;
  en: string;
  result?: IssueResponse;
  error?: boolean;
  demo?: boolean;
}
type Bi = { es: string; en: string };

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const wait = (ms: number) => new Promise((r) => setTimeout(r, reducedMotion() ? 0 : ms));
const errText = (e: unknown): Bi => (e instanceof ApiError ? { es: e.es, en: e.en } : { es: (e as Error).message, en: (e as Error).message });

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const idleStages = () => Object.fromEntries(STAGES.map((s) => [s, "idle"])) as Record<Stage, StageState>;

export function App() {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const t: Strings = STRINGS[lang];
  const [health, setHealth] = useState<Health | null>(null);
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([{ id: 0, from: "bot", es: STRINGS.es.greeting, en: STRINGS.en.greeting }]);
  const [busy, setBusy] = useState(false);
  const [stages, setStages] = useState<Record<Stage, StageState>>(idleStages);
  const [current, setCurrent] = useState<IssueResponse | null>(null);
  const [seal, setSeal] = useState<"none" | "checking" | "valid" | "tampered">("none");
  const [verifyInfo, setVerifyInfo] = useState<VerifyResponse | null>(null);
  const [paper, setPaper] = useState<58 | 80>(80);
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [live, setLive] = useState("");
  const [rec, setRec] = useState<{ state: "idle" | "recording" | "sending"; note?: Bi }>({ state: "idle" });
  const recorder = useRef<MediaRecorder | null>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  const bench = useRef<HTMLElement>(null);
  const nextId = useRef(1);

  const setLang = (l: Lang) => {
    setLangState(l);
    saveLang(l);
  };
  useEffect(() => {
    document.documentElement.lang = lang === "en" ? "en" : "es-DO";
  }, [lang]);
  useEffect(() => {
    api.health().then(setHealth).catch(() => setHealth(null));
    ledger.all().then(setRows);
  }, []);
  useEffect(() => {
    // Scroll only the chat log, never the page. (Braces matter: an effect must not return a value.)
    const box = chatEnd.current?.parentElement;
    if (box) box.scrollTo({ top: box.scrollHeight, behavior: reducedMotion() ? "auto" : "smooth" });
  }, [turns]);

  const setStage = (s: Stage, v: StageState) => setStages((p) => ({ ...p, [s]: v }));
  const push = (turn: Omit<ChatTurn, "id">) => setTurns((p) => [...p, { ...turn, id: nextId.current++ }]);
  const say = (b: Bi) => setLive(lang === "en" ? b.en : b.es);

  const verify = useCallback(
    async (xml: string, tamper: boolean) => {
      setSeal("checking");
      try {
        const v = await api.verify(xml, tamper);
        setVerifyInfo(v);
        setSeal(v.status === "valid" ? "valid" : "tampered");
        setLive(STRINGS[lang][v.status === "valid" ? "liveValid" : "liveBroken"]);
      } catch (e) {
        setSeal("none");
        say(errText(e));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang],
  );

  async function send(message: string, demo = false) {
    const text = message.trim();
    if (!text || busy) return;
    setBusy(true);
    setDraft("");
    setCurrent(null);
    setSeal("none");
    setVerifyInfo(null);
    push({ from: "owner", es: text, en: text, demo });
    setStages(idleStages());
    setStage("Voz", "ok");
    await wait(250);
    setStage("Extractor", "active");
    setLive(t.working);
    try {
      const r = await api.issue(text);
      const by = Object.fromEntries(r.crew.map((c) => [c.role, c.status])) as Partial<Record<CrewReport["role"], CrewStatus>>;
      for (const s of ["Extractor", "Contador", "Auditor DGII", "Escritor"] as const) {
        if (!by[s]) break;
        setStage(s, "active");
        await wait(320);
        setStage(s, by[s]!);
      }
      if (r.status === "issued" && r.invoice) {
        setStage("Ticket", "active");
        await wait(320);
        setStage("Ticket", "ok");
        setCurrent(r);
        await ledger.add(toRow(r.invoice));
        setRows(await ledger.all());
        void verify(r.invoice.xml, false);
        // On a phone the receipt sits under the chat: bring it into view so the result is not missed.
        if (window.matchMedia?.("(max-width: 860px)").matches) {
          setTimeout(() => bench.current?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" }), 200);
        }
      }
      push({ from: "bot", es: r.reply, en: r.replyEn ?? r.reply, result: r });
      say({ es: r.reply, en: r.replyEn ?? r.reply });
    } catch (e) {
      setStage("Extractor", "block");
      push({ from: "bot", ...errText(e), error: true });
      say(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function toggleRecording() {
    if (rec.state === "recording") {
      recorder.current?.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setRec({ state: "idle", note: { es: STRINGS.es.noRecorder, en: STRINGS.en.noRecorder } });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const mr = new MediaRecorder(stream);
      recorder.current = mr;
      mr.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        setRec({ state: "sending" });
        try {
          const { text } = await api.transcribe(new Blob(chunks, { type: mr.mimeType || "audio/webm" }));
          setDraft(text); // WEB-3: editable before sending
          setRec({ state: "idle", note: { es: STRINGS.es.reviewText, en: STRINGS.en.reviewText } });
        } catch (e) {
          setRec({ state: "idle", note: errText(e) });
        }
      };
      mr.start();
      setRec({ state: "recording" });
      setTimeout(() => mr.state === "recording" && mr.stop(), 45_000);
    } catch {
      setRec({ state: "idle", note: { es: STRINGS.es.noMic, en: STRINGS.en.noMic } });
    }
  }

  async function printSerial(bytes: Uint8Array) {
    type Port = { open(o: { baudRate: number }): Promise<void>; writable: WritableStream<Uint8Array>; close(): Promise<void> };
    const serial = (navigator as Navigator & { serial?: { requestPort(): Promise<Port> } }).serial;
    if (!serial) return;
    try {
      const port = await serial.requestPort();
      await port.open({ baudRate: 9600 });
      const w = port.writable.getWriter();
      await w.write(bytes);
      w.releaseLock();
      await port.close();
      setLive(t.serialSent);
    } catch (e) {
      setLive(t.serialFail((e as Error).message));
    }
  }

  const inv = current?.invoice;
  const sum = summarize(rows);
  const offline = health?.extractor.startsWith("mock") ?? true;
  const hasSerial = typeof navigator !== "undefined" && "serial" in navigator;
  const pick = (b: Bi) => (lang === "en" ? b.en : b.es);
  const finding = (f: { messageEs: string; messageEn?: string }) => (lang === "en" ? (f.messageEn ?? f.messageEs) : f.messageEs);
  const voiceNote = rec.note ? pick(rec.note) : health && !health.transcriber ? t.voiceOff : "";

  return (
    <div className="app">
      <a className="skip" href="#composer">{t.skip}</a>
      <header className="top">
        <div className="brand">
          <svg viewBox="0 0 32 32" aria-hidden="true" className="bolt-logo"><path d="M18 3 8 18h7l-2 11 11-16h-7z" /></svg>
          <div>
            <h1>Facturastein</h1>
            <p className="tag">{t.tagline}</p>
          </div>
        </div>
        <div className="pills">
          <span className="pill honesty" role="note">{t.honesty}</span>
          <span className={`pill ${offline ? "mock" : "ai"}`} title={health ? t.rncSource(health.rncSource) : undefined}>
            {health ? (offline ? t.extractorMock : t.extractor(health.extractor)) : t.connecting}
          </span>
          <div className="lang" role="group" aria-label={t.lang}>
            {(["en", "es"] as const).map((l) => (
              <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} lang={l}>
                {l.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main id="main">
      <details className="intro" open>
        <summary>{t.introTitle}</summary>
        <p>{t.introBody}</p>
        <ol>
          {t.introSteps.map((s) => <li key={s}>{s}</li>)}
        </ol>
        <p className="intro-note">{t.receiptNote}</p>
      </details>

      <ol className="strip" aria-label={t.stripLabel}>
        {STAGES.map((s, i) => (
          <li key={s} className={`stage s-${stages[s]}`} aria-current={stages[s] === "active" ? "step" : undefined}>
            <span className="node">{i + 1}</span>
            <span className="label">{t.stages[s]}</span>
            <span className="sr">{t.stageState[stages[s]]}</span>
            {i < STAGES.length - 1 && <span className="wire" aria-hidden="true" />}
          </li>
        ))}
      </ol>

      <div className="grid">
        <section className="chat" aria-label={t.chatLabel}>
          <div className="chat-head">
            <span className="avatar" aria-hidden="true">F</span>
            <div>
              <strong>Facturastein</strong>
              <small>{t.shop}</small>
            </div>
          </div>
          {/* tabIndex: keyboard users can focus the log and scroll it with the arrow keys (axe scrollable-region-focusable). */}
          <div className="messages" role="log" aria-live="off" aria-label={t.chatLabel} tabIndex={0}>
            {turns.map((turn) => (
              <div key={turn.id} className={`bubble ${turn.from} ${turn.error ? "err" : ""}`}>
                <p>{pick(turn)}</p>
                {turn.result && <CrewChips crew={turn.result.crew} t={t} finding={finding} />}
                {turn.result?.extractor && <small className="meta">{t.extractorUsed(turn.result.extractor)}</small>}
              </div>
            ))}
            {busy && <div className="bubble bot typing" aria-hidden="true"><span /><span /><span /></div>}
            <div ref={chatEnd} />
          </div>
          <div className="chips" role="group" aria-label={t.examples}>
            {DEMO_MESSAGES.map((d) => (
              <button key={d.label.en} type="button" className="chip" disabled={busy} onClick={() => send(d.text[lang], true)}>
                {d.label[lang]}
              </button>
            ))}
          </div>
          <form
            id="composer"
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void send(draft);
            }}
          >
            <label htmlFor="msg" className="sr">{t.msgLabel}</label>
            <textarea
              id="msg"
              value={draft}
              maxLength={4000}
              rows={2}
              placeholder={t.placeholder}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send(draft);
                }
              }}
            />
            {health?.transcriber && (
              <button type="button" className={`mic ${rec.state}`} onClick={toggleRecording} disabled={busy || rec.state === "sending"} aria-pressed={rec.state === "recording"}>
                {rec.state === "recording" ? t.stop : rec.state === "sending" ? t.transcribing : t.voice}
              </button>
            )}
            <button type="submit" className="send" disabled={busy || !draft.trim()}>{t.send}</button>
          </form>
          <p className="note" aria-live="polite">{voiceNote}</p>
        </section>

        <section className="bench" aria-label={t.benchLabel} ref={bench}>
          {inv ? (
            <>
              <div className={`paper p${paper} seal-${seal}`}>
                <div className="crack" aria-hidden="true" />
                {/* Ticket HTML is produced by @facturastein/core with every value escaped (escapeHtml). */}
                <div className="ticket-wrap" lang="es-DO" dangerouslySetInnerHTML={{ __html: inv.ticketHtml }} />
              </div>
              <div className={`seal-status ${seal}`} role="status">
                {seal === "checking" && t.checking}
                {seal === "valid" && t.valid}
                {seal === "tampered" && (
                  <>
                    {t.broken} {verifyInfo?.changed ? t.changed(verifyInfo.changed.from, verifyInfo.changed.to) : ""}{" "}
                    {verifyInfo?.contador?.status === "block" ? t.contadorToo : ""}
                  </>
                )}
              </div>
              <dl className="facts">
                <div><dt>{t.encf}</dt><dd>{inv.encf}</dd></div>
                <div><dt>{t.type}</dt><dd>{inv.docType === 31 ? t.type31 : t.type32}</dd></div>
                <div><dt>{t.total}</dt><dd>{inv.totals.totalDisplay}</dd></div>
                <div><dt>{t.itbis}</dt><dd>{inv.totals.itbisDisplay}</dd></div>
                <div className="wide"><dt>{t.code}</dt><dd><code>{inv.securityCode}</code> <small>({spell(inv.securityCode, lang)})</small></dd></div>
              </dl>
              <div className="actions">
                <button type="button" onClick={() => verify(inv.xml, false)}>{t.verify}</button>
                <button type="button" className="danger" onClick={() => verify(inv.xml, true)}>{t.tamper}</button>
                <button type="button" onClick={() => window.print()}>{t.print}</button>
                <fieldset className="paper-size">
                  <legend className="sr">{t.paper}</legend>
                  {([58, 80] as const).map((w) => (
                    <label key={w}><input type="radio" name="paper" checked={paper === w} onChange={() => setPaper(w)} /> {w} mm</label>
                  ))}
                </fieldset>
                <button type="button" onClick={() => download(`${inv.encf}.xml`, inv.xml, "application/xml")}>{t.xml}</button>
                <button type="button" onClick={() => download(`${inv.encf}.bin`, b64ToBytes(inv.escposBase64), "application/octet-stream")}>{t.escpos}</button>
                {hasSerial && <button type="button" onClick={() => printSerial(b64ToBytes(inv.escposBase64))}>{t.serial}</button>}
              </div>
            </>
          ) : (
            <div className="empty">
              <svg viewBox="0 0 120 120" aria-hidden="true"><rect x="30" y="14" width="60" height="92" rx="3" /><path d="M40 34h40M40 46h40M40 58h28M40 80h40" /></svg>
              <p>{t.empty}</p>
              <small>{t.emptyNote}</small>
            </div>
          )}
        </section>
      </div>

      <section className="dash" aria-labelledby="dash-h">
        <div className="dash-head">
          <h2 id="dash-h">{t.dashTitle}</h2>
          <div className="dash-actions">
            <button type="button" disabled={!rows.length} onClick={() => download("facturastein-sales.csv", "﻿" + toCsv(rows, lang), "text/csv;charset=utf-8")}>{t.csv}</button>
            <button
              type="button"
              disabled={!rows.length}
              onClick={async () => {
                if (!window.confirm(t.clearConfirm)) return;
                await ledger.clear();
                setRows([]);
              }}
            >
              {t.clear}
            </button>
          </div>
        </div>
        <div className="kpis">
          <Kpi label={t.invoices} value={String(sum.count)} sub={t.split(sum.count31, sum.count32)} />
          <Kpi label={t.subtotal} value={money(sum.subtotal)} />
          <Kpi label={t.itbis18} value={money(sum.itbis18)} sub={sum.itbis16 ? `16%: ${money(sum.itbis16)}` : undefined} />
          <Kpi label={t.total} value={money(sum.total)} sub={`31: ${money(sum.total31)} · 32: ${money(sum.total32)}`} />
        </div>
        {rows.length > 0 && (
          <div className="table-wrap" role="region" aria-label={t.tableCaption} tabIndex={0}>
            <table>
              <caption className="sr">{t.tableCaption}</caption>
              <thead><tr><th scope="col">e-NCF</th><th scope="col">{t.type}</th><th scope="col">{t.buyer}</th><th scope="col" className="num">ITBIS</th><th scope="col" className="num">{t.total}</th></tr></thead>
              <tbody>
                {rows.slice().reverse().map((r) => (
                  <tr key={r.encf}>
                    <td>{r.encf}</td>
                    <td>{r.docType}</td>
                    <td>{r.buyer === "Consumidor final" ? t.walkIn : r.buyer}</td>
                    <td className="num">{money(BigInt(r.itbisCents))}</td>
                    <td className="num">{money(BigInt(r.totalCents))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="fine">{t.fine}</p>
      </section>
      </main>

      <footer className="foot">
        <p>{t.footer} {t.honesty}.</p>
      </footer>
      <div className="sr" aria-live="polite">{live}</div>
    </div>
  );
}

function CrewChips({ crew, t, finding }: { crew: CrewReport[]; t: Strings; finding: (f: CrewReport["findings"][number]) => string }) {
  if (!crew.length) return null;
  return (
    <ul className="crew" aria-label={t.crewLabel}>
      {crew.map((c) => (
        <li key={c.role} className={`crew-chip ${c.status}`}>
          <strong>{c.role}</strong> {c.status === "ok" ? "✓" : c.status === "warn" ? t.crewWarn : t.crewBlock}
          {c.findings.length > 0 && (
            <ul>{c.findings.map((f, i) => <li key={i}>{finding(f)}</li>)}</ul>
          )}
        </li>
      ))}
    </ul>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="kpi">
      <span className="k-label">{label}</span>
      <span className="k-value">{value}</span>
      {sub && <span className="k-sub">{sub}</span>}
    </div>
  );
}
