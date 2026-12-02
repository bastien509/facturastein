// The three canned demo messages (design.md, T2.9), in Spanish (what Doña Carmen really sends) and English
// (the web demo's default language, for judges). Shared by the UI chips and the server's offline fallback
// (WEB-12): if the AI is unreachable, these still work with the mock extractor.
// The RNC is synthetic (999xxxxx range, valid check digit); no real taxpayer appears in the demo.
export const DEMO_MESSAGES = [
  {
    label: { en: "Sale to a hardware store (tax-credit invoice)", es: "Venta a Ferretería Juan (crédito fiscal)" },
    text: {
      en: "Sold two cases of Presidente at 1200 and a bag of rice at 1850.50 to Ferretería Juan, RNC 9-99-00002-2, paid cash",
      es: "Le vendí dos cajas de Presidente a 1200 y un saco de arroz a 1850.50 a Ferretería Juan, RNC 9-99-00002-2, pagó en efectivo",
    },
  },
  {
    label: { en: "Walk-in customer (consumer invoice)", es: "Venta al público (consumo)" },
    text: {
      en: "Sold two liters of oil at 236 and a phone top-up at 100, cash",
      es: "Vendí dos litros de aceite a 236 y una recarga a 100, en efectivo",
    },
  },
  {
    label: { en: "A price is missing", es: "Falta un precio" },
    text: {
      en: "Sold three loaves of bread to Doña Rosa, cash",
      es: "Le vendí tres fundas de pan a Doña Rosa, en efectivo",
    },
  },
] as const;

export const isDemoMessage = (m: string) => DEMO_MESSAGES.some((d) => d.text.en === m.trim() || d.text.es === m.trim());
