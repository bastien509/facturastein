// UI strings. English is the default (judges); Spanish is what Dominican shop owners see. The receipt and the
// e-CF XML stay in Spanish in both modes: they are Dominican tax documents.
export type Lang = "en" | "es";

export const STRINGS = {
  en: {
    honesty: "TEST - NOT SENT TO DGII",
    tagline: "A WhatsApp-style sale message becomes a signed Dominican e-invoice and a thermal receipt.",
    extractorMock: "Extractor: offline demo (no AI)",
    extractor: (n: string) => `Extractor: ${n}`,
    connecting: "Connecting…",
    rncSource: (s: string) => `RNC registry: ${s}`,
    skip: "Skip to the message box",
    introTitle: "What is this?",
    introBody:
      "Dominican Law 32-23 requires every business to issue electronic invoices (e-CF); the deadline for small and micro businesses was 15 Nov 2026. Corner shops (colmados) run on WhatsApp, not accountants. Facturastein turns a sale message into DGII's official e-CF XML, signs it, has a crew of checkers recount every peso, and prints the receipt.",
    introSteps: [
      "Send a sale: pick an example below or type your own.",
      "Watch the crew: the Extractor reads it, the Contador recounts it to the cent, the Auditor DGII checks the signature, DGII's schema and the buyer's tax ID.",
      "Get a signed e-CF and a receipt. Then press “Tamper one byte” to see the signature break.",
    ],
    receiptNote: "The receipt and the XML stay in Spanish: they are Dominican tax documents.",
    stripLabel: "Invoice assembly line",
    stages: { Voz: "Message", Extractor: "Extractor", Contador: "Contador", "Auditor DGII": "Auditor DGII", Escritor: "Escritor", Ticket: "Receipt" },
    stageState: { idle: "waiting", active: "working", ok: "done", warn: "warning", block: "stopped" },
    chatLabel: "Chat with Facturastein",
    shop: "Colmado Doña Carmen · Santiago, DR",
    greeting:
      "Hi, Doña Carmen. Send me the sale as a voice note or a message, and I'll make the TEST e-invoice and its receipt.",
    examples: "Example sales",
    msgLabel: "Sale message",
    placeholder: "e.g. Sold two cases of Presidente at 1200 to Ferretería Juan, RNC 9-99-00002-2, cash",
    send: "Send",
    voice: "Voice note",
    stop: "Stop",
    transcribing: "Transcribing…",
    voiceOff: "Voice notes need a transcription key on the server. Type the sale or use an example.",
    reviewText: "Check the text, then press Send.",
    noRecorder: "This browser cannot record audio. Type the sale instead.",
    noMic: "No microphone permission. You can type the sale.",
    working: "Processing the sale…",
    crewLabel: "Crew review",
    crewWarn: "warning",
    crewBlock: "stopped",
    extractorUsed: (n: string) => `Extractor: ${n}`,
    benchLabel: "Receipt and signature",
    checking: "Checking the signature…",
    valid: "Signature verified: XMLDSig RSA-SHA256 with the TEST certificate.",
    broken: "Signature broken.",
    changed: (a?: string, b?: string) => `MontoTotal changed from ${a} to ${b}.`,
    contadorToo: "The Contador caught it too.",
    liveValid: "Signature verified.",
    liveBroken: "The signature does not match: the document was altered.",
    encf: "e-NCF (invoice number)",
    type: "Type",
    type31: "31 · Tax-credit invoice",
    type32: "32 · Consumer invoice",
    total: "Total",
    itbis: "ITBIS (VAT)",
    code: "Security code",
    verify: "Verify signature",
    tamper: "Tamper one byte",
    print: "Print",
    paper: "Paper width",
    xml: "Download XML",
    escpos: "Download ESC/POS",
    serial: "Print to thermal printer",
    serialSent: "Receipt sent to the thermal printer.",
    serialFail: (m: string) => `Could not print: ${m}`,
    empty: "The receipt appears here once the Contador and the Auditor DGII finish checking the numbers and the signature.",
    emptyNote: "TEST - NOT SENT TO DGII. Test documents signed with a test certificate.",
    dashTitle: "Sales this session",
    csv: "Export CSV",
    clear: "Clear",
    clearConfirm: "Delete the invoices saved in this browser?",
    invoices: "Invoices",
    split: (a: number, b: number) => `${a} tax-credit · ${b} consumer`,
    subtotal: "Subtotal",
    itbis18: "ITBIS 18%",
    tableCaption: "Test invoices saved in this browser",
    buyer: "Buyer",
    walkIn: "Walk-in customer",
    fine: "Saved only in this browser. The server keeps no invoices. Nothing is sent to DGII.",
    footer:
      "Facturastein · Kiroween 2026 hackathon project for Dominican small shops. e-CF types 31 and 32 built against DGII's official XSDs and signed with a test certificate.",
    lang: "Language",
    demoGloss: "Sent as the owner would write it.",
  },
  es: {
    honesty: "PRUEBA - NO ENVIADO A DGII",
    tagline: "De nota de voz a factura electrónica firmada, en segundos.",
    extractorMock: "Extractor: demo sin IA",
    extractor: (n: string) => `Extractor: ${n}`,
    connecting: "Conectando…",
    rncSource: (s: string) => `Registro RNC: ${s}`,
    skip: "Ir a escribir la venta",
    introTitle: "¿Qué es esto?",
    introBody:
      "La Ley 32-23 obliga a todos los negocios a emitir comprobantes fiscales electrónicos (e-CF); el plazo para pequeños y micro negocios fue el 15 de noviembre de 2026. Los colmados trabajan por WhatsApp, no con contadores. Facturastein convierte un mensaje de venta en el e-CF oficial de la DGII, lo firma, un equipo de revisores cuenta cada peso, e imprime el ticket.",
    introSteps: [
      "Mande una venta: elija un ejemplo o escriba la suya.",
      "Mire al equipo: el Extractor la lee, el Contador la recuenta al centavo, el Auditor DGII revisa la firma, el esquema de la DGII y el RNC del cliente.",
      "Reciba el e-CF firmado y el ticket. Luego toque “Alterar un byte” para ver cómo se rompe la firma.",
    ],
    receiptNote: "El ticket y el XML siempre van en español: son documentos fiscales dominicanos.",
    stripLabel: "Línea de montaje de la factura",
    stages: { Voz: "Voz", Extractor: "Extractor", Contador: "Contador", "Auditor DGII": "Auditor DGII", Escritor: "Escritor", Ticket: "Ticket" },
    stageState: { idle: "en espera", active: "trabajando", ok: "listo", warn: "con aviso", block: "detenido" },
    chatLabel: "Chat con Facturastein",
    shop: "Colmado Doña Carmen · Santiago",
    greeting:
      "Hola, Doña Carmen. Mándeme la venta por nota de voz o escríbala, y le preparo la factura electrónica de prueba con su ticket.",
    examples: "Ventas de ejemplo",
    msgLabel: "Mensaje de la venta",
    placeholder: "Ej.: Le vendí dos cajas de Presidente a 1200 a Ferretería Juan, RNC 9-99-00002-2, en efectivo",
    send: "Enviar",
    voice: "Nota de voz",
    stop: "Detener",
    transcribing: "Transcribiendo…",
    voiceOff: "La nota de voz necesita una clave de transcripción en el servidor; escriba la venta o use un ejemplo.",
    reviewText: "Revise el texto y toque Enviar.",
    noRecorder: "Este navegador no puede grabar audio. Escriba la venta.",
    noMic: "No hay permiso para el micrófono. Puede escribir la venta.",
    working: "Procesando la venta…",
    crewLabel: "Revisión del equipo",
    crewWarn: "aviso",
    crewBlock: "detenido",
    extractorUsed: (n: string) => `Extractor: ${n}`,
    benchLabel: "Ticket y firma",
    checking: "Verificando la firma…",
    valid: "Firma verificada: XMLDSig RSA-SHA256 con el certificado de prueba.",
    broken: "Firma rota.",
    changed: (a?: string, b?: string) => `MontoTotal cambió de ${a} a ${b}.`,
    contadorToo: "El Contador también lo detectó.",
    liveValid: "Firma verificada.",
    liveBroken: "La firma no coincide: el documento fue alterado.",
    encf: "e-NCF",
    type: "Tipo",
    type31: "31 · Crédito fiscal",
    type32: "32 · Consumo",
    total: "Total",
    itbis: "ITBIS",
    code: "Código de seguridad",
    verify: "Verificar firma",
    tamper: "Alterar un byte",
    print: "Imprimir",
    paper: "Ancho del papel",
    xml: "Descargar XML",
    escpos: "Descargar ESC/POS",
    serial: "Imprimir en la térmica",
    serialSent: "Ticket enviado a la impresora térmica.",
    serialFail: (m: string) => `No se pudo imprimir: ${m}`,
    empty: "El ticket aparece aquí cuando el Contador y el Auditor DGII terminan de revisar los números y la firma.",
    emptyNote: "PRUEBA - NO ENVIADO A DGII. Documentos de prueba con certificado de prueba.",
    dashTitle: "Ventas de esta sesión",
    csv: "Exportar CSV",
    clear: "Borrar",
    clearConfirm: "¿Borrar las facturas guardadas en este navegador?",
    invoices: "Facturas",
    split: (a: number, b: number) => `${a} crédito fiscal · ${b} consumo`,
    subtotal: "Subtotal",
    itbis18: "ITBIS 18%",
    tableCaption: "Facturas de prueba guardadas en este navegador",
    buyer: "Comprador",
    walkIn: "Consumidor final",
    fine: "Se guardan solo en este navegador. El servidor no guarda facturas. Nada se envía a la DGII.",
    footer:
      "Facturastein · proyecto de hackatón (Kiroween 2026) para colmados de República Dominicana. e-CF tipos 31 y 32 según los XSD oficiales de la DGII, firmados con un certificado de prueba.",
    lang: "Idioma",
    demoGloss: "Enviado como lo escribiría la dueña.",
  },
} as const;

export type Strings = (typeof STRINGS)[Lang];

export function initialLang(): Lang {
  try {
    const q = new URLSearchParams(location.search).get("lang");
    if (q === "es" || q === "en") return q;
    const saved = localStorage.getItem("facturastein.lang");
    if (saved === "es" || saved === "en") return saved;
  } catch {
    /* storage blocked: use the default */
  }
  return "en";
}

export function saveLang(l: Lang) {
  try {
    localStorage.setItem("facturastein.lang", l);
  } catch {
    /* ignore */
  }
}

const DIGITS = {
  en: ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"],
  es: ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve"],
};
/** WEB-4: the security code spelled out so it can be read aloud over the phone. */
export function spell(code: string, lang: Lang) {
  const up = lang === "en" ? "uppercase" : "mayúscula";
  const low = lang === "en" ? "lowercase" : "minúscula";
  return [...code]
    .map((ch) =>
      /\d/.test(ch)
        ? DIGITS[lang][Number(ch)]
        : /[A-Z]/.test(ch)
          ? `${ch} ${up}`
          : /[a-z]/.test(ch)
            ? `${ch.toUpperCase()} ${low}`
            : ch === "+"
              ? lang === "en" ? "plus" : "más"
              : ch === "/"
                ? lang === "en" ? "slash" : "barra"
                : ch,
    )
    .join(", ");
}
