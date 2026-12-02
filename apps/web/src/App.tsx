// Facturastein web app (design C + A's ticket): a WhatsApp-style chat, a live pipeline strip that lights up bolt
// by bolt, and a paper ticket that glows green when the signature verifies and cracks red when tampered.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type CrewReport, type CrewStatus, type Health, type IssueResponse, type VerifyResponse } from "./api";
import { DEMO_MESSAGES } from "./demos";
import { ledger, money, summarize, toCsv, toRow, type LedgerRow } from "./ledger";

const HONESTY = "PRUEBA - NO ENVIADO A DGII";
type StageState = "idle" | "active" | CrewStatus;
const STAGES = ["Voz", "Extractor", "Contador", "Auditor DGII", "Escritor", "Ticket"] as const;
type Stage = (typeof STAGES)[number];

interface ChatTurn {
  id: number;
  from: "owner" | "bot";
  text: string;
  result?: IssueResponse;
  error?: boolean;
}

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const wait = (ms: number) => new Promise((r) => setTimeout(r, reducedMotion() ? 0 : ms));

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

const DIGITS = ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve"];
/** WEB-4: the security code spelled out so it can be read aloud over the phone. */
function spell(code: string) {
  return [...code]
    .map((ch) => (/\d/.test(ch) ? DIGITS[Number(ch)] : /[A-Z]/.test(ch) ? `${ch} mayúscula` : /[a-z]/.test(ch) ? `${ch.toUpperCase()} minúscula` : ch === "+" ? "más" : ch === "/" ? "barra" : ch))
    .join(", ");
}

export function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([
    { id: 0, from: "bot", text: "Hola, Doña Carmen. Mándeme la venta por nota de voz o escríbala, y le preparo la factura electrónica de prueba con su ticket." },
  ]);
  const [busy, setBusy] = useState(false);
  const [stages, setStages] = useState<Record<Stage, StageState>>(() => Object.fromEntries(STAGES.map((s) => [s, "idle"])) as Record<Stage, StageState>);
  const [current, setCurrent] = useState<IssueResponse | null>(null);
  const [seal, setSeal] = useState<"none" | "checking" | "valid" | "tampered">("none");
  const [verifyInfo, setVerifyInfo] = useState<VerifyResponse | null>(null);
  const [paper, setPaper] = useState<58 | 80>(80);
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [live, setLive] = useState("");
  const [rec, setRec] = useState<{ state: "idle" | "recording" | "sending"; note?: string }>({ state: "idle" });
  const recorder = useRef<MediaRecorder | null>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);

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
  const resetStages = () => setStages(Object.fromEntries(STAGES.map((s) => [s, "idle"])) as Record<Stage, StageState>);
  const push = (t: Omit<ChatTurn, "id">) => setTurns((p) => [...p, { ...t, id: nextId.current++ }]);

  const verify = useCallback(async (xml: string, tamper: boolean) => {
    setSeal("checking");
    try {
      const v = await api.verify(xml, tamper);
      setVerifyInfo(v);
      setSeal(v.status === "valid" ? "valid" : "tampered");
      setLive(v.status === "valid" ? "Firma verificada." : "La firma no coincide: el documento fue alterado.");
    } catch (e) {
      setSeal("none");
      setLive((e as Error).message);
    }
  }, []);

  async function send(message: string) {
    const text = message.trim();
    if (!text || busy) return;
    setBusy(true);
    setDraft("");
    setCurrent(null);
    setSeal("none");
    setVerifyInfo(null);
    push({ from: "owner", text });
    resetStages();
    setStage("Voz", "ok");
    await wait(250);
    setStage("Extractor", "active");
    setLive("Procesando la venta…");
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
      }
      push({ from: "bot", text: r.reply, result: r });
      setLive(r.reply);
    } catch (e) {
      setStage("Extractor", "block");
      push({ from: "bot", text: (e as Error).message, error: true });
      setLive((e as Error).message);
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
      setRec({ state: "idle", note: "Este navegador no puede grabar audio. Escriba la venta." });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const mr = new MediaRecorder(stream);
      recorder.current = mr;
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRec({ state: "sending" });
        try {
          const { text } = await api.transcribe(new Blob(chunks, { type: mr.mimeType || "audio/webm" }));
          setDraft(text); // WEB-3: editable before sending
          setRec({ state: "idle", note: "Revise el texto y toque Enviar." });
        } catch (e) {
          setRec({ state: "idle", note: (e as Error).message });
        }
      };
      mr.start();
      setRec({ state: "recording" });
      setTimeout(() => mr.state === "recording" && mr.stop(), 45_000);
    } catch {
      setRec({ state: "idle", note: "No hay permiso para el micrófono. Puede escribir la venta." });
    }
  }

  async function printSerial(bytes: Uint8Array) {
    const serial = (navigator as Navigator & { serial?: { requestPort(): Promise<{ open(o: { baudRate: number }): Promise<void>; writable: WritableStream<Uint8Array>; close(): Promise<void> }> } }).serial;
    if (!serial) return;
    try {
      const port = await serial.requestPort();
      await port.open({ baudRate: 9600 });
      const w = port.writable.getWriter();
      await w.write(bytes);
      w.releaseLock();
      await port.close();
      setLive("Ticket enviado a la impresora térmica.");
    } catch (e) {
      setLive(`No se pudo imprimir: ${(e as Error).message}`);
    }
  }

  const inv = current?.invoice;
  const sum = summarize(rows);
  const offline = health?.extractor.startsWith("mock") ?? true;
  const hasSerial = typeof navigator !== "undefined" && "serial" in navigator;

  return (
    <div className="app">
      <a className="skip" href="#composer">Ir a escribir la venta</a>
      <header className="top">
        <div className="brand">
          <svg viewBox="0 0 32 32" aria-hidden="true" className="bolt-logo"><path d="M18 3 8 18h7l-2 11 11-16h-7z" /></svg>
          <div>
            <h1>Facturastein</h1>
            <p className="tag">De nota de voz a factura electrónica firmada, en segundos.</p>
          </div>
        </div>
        <div className="pills">
          <span className="pill honesty" role="note">{HONESTY}</span>
          <span className={`pill ${offline ? "mock" : "ai"}`} title={health ? `Registro RNC: ${health.rncSource}` : undefined}>
            {health ? (offline ? "Extractor: demo sin IA" : `Extractor: ${health.extractor}`) : "Conectando…"}
          </span>
        </div>
      </header>

      <ol className="strip" aria-label="Línea de montaje de la factura">
        {STAGES.map((s, i) => (
          <li key={s} className={`stage s-${stages[s].replace(" ", "")}`} aria-current={stages[s] === "active" ? "step" : undefined}>
            <span className="node">{i + 1}</span>
            <span className="label">{s}</span>
            <span className="sr">{stateLabel(stages[s])}</span>
            {i < STAGES.length - 1 && <span className="wire" aria-hidden="true" />}
          </li>
        ))}
      </ol>

      <main className="grid">
        <section className="chat" aria-label="Chat con Facturastein">
          <div className="chat-head">
            <span className="avatar" aria-hidden="true">F</span>
            <div>
              <strong>Facturastein</strong>
              <small>Colmado Doña Carmen · Santiago</small>
            </div>
          </div>
          <div className="messages" role="log" aria-live="off">
            {turns.map((t) => (
              <div key={t.id} className={`bubble ${t.from} ${t.error ? "err" : ""}`}>
                <p>{t.text}</p>
                {t.result && <CrewChips crew={t.result.crew} />}
                {t.result?.extractor && t.from === "bot" && <small className="meta">Extractor: {t.result.extractor}</small>}
              </div>
            ))}
            {busy && <div className="bubble bot typing" aria-hidden="true"><span /><span /><span /></div>}
            <div ref={chatEnd} />
          </div>
          <div className="chips" role="group" aria-label="Ventas de ejemplo">
            {DEMO_MESSAGES.map((d) => (
              <button key={d.label} type="button" className="chip" disabled={busy} onClick={() => send(d.text)}>
                {d.label}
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
            <label htmlFor="msg" className="sr">Mensaje de la venta</label>
            <textarea
              id="msg"
              value={draft}
              maxLength={4000}
              rows={2}
              placeholder="Ej.: Le vendí dos cajas de Presidente a 1200 a Ferretería Juan, RNC…"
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
                {rec.state === "recording" ? "Detener" : rec.state === "sending" ? "Transcribiendo…" : "Nota de voz"}
              </button>
            )}
            <button type="submit" className="send" disabled={busy || !draft.trim()}>Enviar</button>
          </form>
          <p className="note" aria-live="polite">
            {rec.note ?? (health && !health.transcriber ? "La nota de voz necesita una clave de transcripción en el servidor; escriba la venta o use un ejemplo." : "")}
          </p>
        </section>

        <section className="bench" aria-label="Ticket y firma">
          {inv ? (
            <>
              <div className={`paper p${paper} seal-${seal}`}>
                <div className="crack" aria-hidden="true" />
                {/* Ticket HTML is produced by @facturastein/core with every value escaped (escapeHtml). */}
                <div className="ticket-wrap" dangerouslySetInnerHTML={{ __html: inv.ticketHtml }} />
              </div>
              <div className={`seal-status ${seal}`} role="status">
                {seal === "checking" && "Verificando la firma…"}
                {seal === "valid" && "Firma verificada: XMLDSig RSA-SHA256 con el certificado de prueba."}
                {seal === "tampered" && (
                  <>
                    Firma rota: {verifyInfo?.changed ? `MontoTotal cambió de ${verifyInfo.changed.from} a ${verifyInfo.changed.to}. ` : ""}
                    {verifyInfo?.contador?.status === "block" ? "El Contador también lo detectó." : ""}
                  </>
                )}
              </div>
              <dl className="facts">
                <div><dt>e-NCF</dt><dd>{inv.encf}</dd></div>
                <div><dt>Tipo</dt><dd>{inv.docType === 31 ? "31 · Crédito fiscal" : "32 · Consumo"}</dd></div>
                <div><dt>Total</dt><dd>{inv.totals.totalDisplay}</dd></div>
                <div><dt>ITBIS</dt><dd>{inv.totals.itbisDisplay}</dd></div>
                <div className="wide"><dt>Código de seguridad</dt><dd><code>{inv.securityCode}</code> <small>({spell(inv.securityCode)})</small></dd></div>
              </dl>
              <div className="actions">
                <button type="button" onClick={() => verify(inv.xml, false)}>Verificar firma</button>
                <button type="button" className="danger" onClick={() => verify(inv.xml, true)}>Alterar un byte</button>
                <button type="button" onClick={() => window.print()}>Imprimir</button>
                <fieldset className="paper-size">
                  <legend className="sr">Ancho del papel</legend>
                  {[58, 80].map((w) => (
                    <label key={w}><input type="radio" name="paper" checked={paper === w} onChange={() => setPaper(w as 58 | 80)} /> {w} mm</label>
                  ))}
                </fieldset>
                <button type="button" onClick={() => download(`${inv.encf}.xml`, inv.xml, "application/xml")}>Descargar XML</button>
                <button type="button" onClick={() => download(`${inv.encf}.bin`, b64ToBytes(inv.escposBase64), "application/octet-stream")}>Descargar ESC/POS</button>
                {hasSerial && <button type="button" onClick={() => printSerial(b64ToBytes(inv.escposBase64))}>Imprimir en la térmica</button>}
              </div>
            </>
          ) : (
            <div className="empty">
              <svg viewBox="0 0 120 120" aria-hidden="true"><rect x="30" y="14" width="60" height="92" rx="3" /><path d="M40 34h40M40 46h40M40 58h28M40 80h40" /></svg>
              <p>El ticket aparece aquí cuando el Contador y el Auditor DGII terminan de revisar los números y la firma.</p>
              <small>{HONESTY}. Documentos de prueba con certificado de prueba.</small>
            </div>
          )}
        </section>
      </main>

      <section className="dash" aria-labelledby="dash-h">
        <div className="dash-head">
          <h2 id="dash-h">Ventas de esta sesión</h2>
          <div className="dash-actions">
            <button type="button" disabled={!rows.length} onClick={() => download("facturastein-ventas.csv", "﻿" + toCsv(rows), "text/csv;charset=utf-8")}>Exportar CSV</button>
            <button type="button" disabled={!rows.length} onClick={async () => { await ledger.clear(); setRows([]); }}>Borrar</button>
          </div>
        </div>
        <div className="kpis">
          <Kpi label="Facturas" value={String(sum.count)} sub={`${sum.count31} crédito fiscal · ${sum.count32} consumo`} />
          <Kpi label="Subtotal" value={money(sum.subtotal)} />
          <Kpi label="ITBIS 18%" value={money(sum.itbis18)} sub={sum.itbis16 ? `16%: ${money(sum.itbis16)}` : undefined} />
          <Kpi label="Total" value={money(sum.total)} sub={`31: ${money(sum.total31)} · 32: ${money(sum.total32)}`} />
        </div>
        {rows.length > 0 && (
          <div className="table-wrap">
            <table>
              <caption className="sr">Facturas de prueba guardadas en este navegador</caption>
              <thead><tr><th scope="col">e-NCF</th><th scope="col">Tipo</th><th scope="col">Comprador</th><th scope="col" className="num">ITBIS</th><th scope="col" className="num">Total</th></tr></thead>
              <tbody>
                {rows.slice().reverse().map((r) => (
                  <tr key={r.encf}><td>{r.encf}</td><td>{r.docType}</td><td>{r.buyer}</td><td className="num">{money(BigInt(r.itbisCents))}</td><td className="num">{money(BigInt(r.totalCents))}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="fine">Se guardan solo en este navegador. El servidor no guarda facturas. Nada se envía a la DGII.</p>
      </section>

      <footer className="foot">
        <p>Facturastein · proyecto de hackatón (Kiroween 2026) para colmados de República Dominicana. e-CF tipos 31 y 32 según los XSD de la DGII, firmados con un certificado de prueba. {HONESTY}.</p>
      </footer>
      <div className="sr" aria-live="polite">{live}</div>
    </div>
  );
}

function stateLabel(s: StageState) {
  return { idle: "en espera", active: "trabajando", ok: "listo", warn: "con aviso", block: "detenido" }[s];
}

function CrewChips({ crew }: { crew: CrewReport[] }) {
  if (!crew.length) return null;
  return (
    <ul className="crew" aria-label="Revisión del equipo">
      {crew.map((c) => (
        <li key={c.role} className={`crew-chip ${c.status}`}>
          <strong>{c.role}</strong> {c.status === "ok" ? "✓" : c.status === "warn" ? "aviso" : "detenido"}
          {c.findings.length > 0 && (
            <ul>{c.findings.map((f, i) => <li key={i}>{f.messageEs}</li>)}</ul>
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
