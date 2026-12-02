// The three canned demo messages (design.md, T2.9). Shared by the UI chips and the server's offline
// fallback (WEB-12): if the AI is unreachable, these three still work with the mock extractor.
// The RNC is synthetic (999xxxxx range, valid check digit); no real taxpayer appears in the demo.
export const DEMO_MESSAGES = [
  {
    label: "Venta a Ferretería Juan (crédito fiscal)",
    text: "Le vendí dos cajas de Presidente a 1200 y un saco de arroz a 1850.50 a Ferretería Juan, RNC 9-99-00002-2, pagó en efectivo",
  },
  {
    label: "Venta al público (consumo)",
    text: "Vendí dos litros de aceite a 236 y una recarga a 100, en efectivo",
  },
  {
    label: "Falta un precio",
    text: "Le vendí tres fundas de pan a Doña Rosa, en efectivo",
  },
] as const;

export const isDemoMessage = (m: string) => DEMO_MESSAGES.some((d) => d.text === m.trim());
