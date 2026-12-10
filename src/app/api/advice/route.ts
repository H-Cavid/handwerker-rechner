// src/app/api/advice/route.ts
// Bu kod YALNIZ serverdə işləyir. API açarı brauzerə heç vaxt getmir.

import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";
import {
  calculateHourlyRate,
  DEFAULT_INPUT,
  type CalculatorInput,
} from "@/lib/calculator";
import { DICTIONARIES, LOCALES, type Locale } from "@/lib/i18n";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
});
const MODEL = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";

// Hər dil üçün öz təlimatı
const LANGUAGE_NAMES: Record<Locale, string> = {
  de: "German",
  it: "Italian",
  en: "English",
  es: "Spanish",
  nl: "Dutch",
};

const INSTRUCTIONS: Record<Locale, string> = {
  de:
    "Du bist ein erfahrener Betriebsberater für Handwerksbetriebe in Deutschland. " +
    "Antworte auf Deutsch, in der Sie-Form, in höchstens 3 kurzen Sätzen (maximal 60 Wörter). " +
    "Konkret und ehrlich, keine Floskeln, kein Markdown, keine Aufzählungen. " +
    "Keine Steuer- oder Rechtsberatung.",
  it:
    "Sei un consulente esperto per imprese artigiane in Italia. " +
    "Rispondi in italiano, dando del tu, in massimo 3 frasi brevi (massimo 60 parole). " +
    "Concreto e onesto, niente frasi fatte, niente Markdown, niente elenchi. " +
    "Nessuna consulenza fiscale o legale.",
  en:
    "You are an experienced business consultant for trade businesses (Handwerk) in Germany. " +
    "Answer in English, in at most 3 short sentences (max. 60 words). " +
    "Concrete and honest, no filler, no Markdown, no bullet points. " +
    "No tax or legal advice.",
  es:
    "Eres un asesor experto para empresas de oficios y reformas en España. " +
    "Responde en español, tuteando, en un máximo de 3 frases cortas (máximo 60 palabras). " +
    "Concreto y honesto, sin frases hechas, sin Markdown, sin listas. " +
    "Sin asesoramiento fiscal ni legal.",
  nl:
    "Je bent een ervaren bedrijfsadviseur voor vakbedrijven in Nederland. " +
    "Antwoord in het Nederlands, met je/jij, in maximaal 3 korte zinnen (maximaal 60 woorden). " +
    "Concreet en eerlijk, geen clichés, geen Markdown, geen opsommingen. " +
    "Geen fiscaal of juridisch advies.",
};

function isValidInput(value: unknown): value is CalculatorInput {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as Record<string, unknown>;
  return Object.keys(DEFAULT_INPUT).every(
    (key) => typeof obj[key] === "number" && Number.isFinite(obj[key])
  );
}

const euro = (n: number) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(n);

// Hər model üçün maksimum gözləmə vaxtı
const MODEL_TIMEOUT_MS = 7000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout after ${ms} ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

// AI əlçatan olmayanda: ən böyük rıçaqı rəqəmlərdən sadə qaydalarla seçirik
function fallbackAdvice(
  locale: Locale,
  netRate: number,
  currentRate: number,
  billableSharePercent: number
): string {
  const gap = netRate - currentRate;
  const lever: "price" | "time" | "costs" =
    gap > 0 ? "price" : billableSharePercent < 75 ? "time" : "costs";
  const rate = euro(netRate);
  const diff = euro(Math.abs(gap));

  const texts: Record<Locale, Record<typeof lever, string>> = {
    de: {
      price: `Ihr größter Hebel ist der Preis: Sie liegen ${diff} pro Stunde unter Ihrem Mindestsatz von ${rate}. Kalkulieren Sie neue Angebote ab sofort mit mindestens ${rate} und passen Sie bestehende Kunden schrittweise an.`,
      time: `Ihr Preis deckt die Kosten. Der größte Hebel ist jetzt die abrechenbare Zeit: Prüfen Sie in den nächsten 30 Tagen, wo Fahrt- und Bürozeit verloren geht, und bündeln Sie Termine.`,
      costs: `Ihr Preis und Ihre Auslastung sind solide. Prüfen Sie in den nächsten 30 Tagen Ihre größten Fixkosten wie Fahrzeug, Versicherungen und Software auf Einsparpotenzial.`,
    },
    en: {
      price: `Your biggest lever is price: you are ${diff} per hour below your minimum rate of ${rate}. Quote all new jobs at ${rate} or more from now on and adjust existing customers step by step.`,
      time: `Your price covers your costs. The biggest lever now is billable time: over the next 30 days, check where travel and office time gets lost and group your appointments.`,
      costs: `Your price and workload look solid. Over the next 30 days, review your biggest fixed costs, such as vehicle, insurance and software, for savings.`,
    },
    it: {
      price: `La leva più importante è il prezzo: sei ${diff} all'ora sotto la tua tariffa minima di ${rate}. Da subito fai i nuovi preventivi ad almeno ${rate} e adegua i clienti esistenti gradualmente.`,
      time: `Il tuo prezzo copre i costi. Ora la leva più importante è il tempo fatturabile: nei prossimi 30 giorni verifica dove perdi tempo tra spostamenti e ufficio e raggruppa gli appuntamenti.`,
      costs: `Prezzo e carico di lavoro sono solidi. Nei prossimi 30 giorni controlla i costi fissi più alti, come veicolo, assicurazioni e software, per trovare risparmi.`,
    },
    es: {
      price: `Tu mayor palanca es el precio: estás ${diff} por hora por debajo de tu tarifa mínima de ${rate}. Presupuesta los nuevos trabajos a partir de ahora con al menos ${rate} y ajusta poco a poco a los clientes actuales.`,
      time: `Tu precio cubre los costes. Ahora la mayor palanca es el tiempo facturable: en los próximos 30 días revisa dónde pierdes tiempo en desplazamientos y oficina y agrupa tus citas.`,
      costs: `Tu precio y tu carga de trabajo son sólidos. En los próximos 30 días revisa tus mayores costes fijos, como vehículo, seguros y software, para ahorrar.`,
    },
    nl: {
      price: `Je grootste hefboom is de prijs: je zit ${diff} per uur onder je minimale tarief van ${rate}. Bereken nieuwe offertes vanaf nu met minstens ${rate} en pas bestaande klanten stap voor stap aan.`,
      time: `Je prijs dekt je kosten. De grootste hefboom is nu declarabele tijd: kijk de komende 30 dagen waar reistijd en kantoortijd verloren gaan en plan afspraken slimmer.`,
      costs: `Je prijs en bezetting zijn goed. Bekijk de komende 30 dagen je grootste vaste kosten, zoals voertuig, verzekeringen en software, op besparingen.`,
    },
  };

  return texts[locale][lever];
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { input, currentRate } = body ?? {};

    const locale: Locale = LOCALES.includes(body?.locale) ? body.locale : "de";

    if (!isValidInput(input) || typeof currentRate !== "number") {
      return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    }

    const r = calculateHourlyRate(input, DICTIONARIES[locale].vatRate);


    const prompt = `Data of a trade business (Handwerk):
- Annual costs: ${euro(r.totalCosts)} (owner salary ${euro(input.ownerSalary)}, vehicle ${euro(input.vehicleCosts)}, insurance ${euro(input.insuranceCosts)}, tools ${euro(input.toolCosts)}, other ${euro(input.otherCosts)}, employee wages ${euro(input.employeeWages)})
- Productive people: ${input.workers}
- Working days per person: ${r.workDays}, ${input.hoursPerDay} h/day
- Billable share of time: ${input.billableSharePercent} %
- Billable hours per year: ${Math.round(r.billableHours)}
- Minimum net hourly rate (incl. ${input.profitPercent} % profit): ${euro(r.netRate)}
- Current hourly rate: ${euro(currentRate)}

Give a short, personal assessment: where is the biggest lever (price, billable time or costs)? Name one concrete action for the next 30 days.

IMPORTANT: Write your entire answer in ${LANGUAGE_NAMES[locale]} only.`;



    // Model alınmasa (429 limit / 503 yüklənmə / 404 bağlanmış model / timeout),
    // növbəti modelə keçirik. gemini-2.5-flash-lite Google tərəfindən bağlanıb.
    const models = Array.from(
      new Set([MODEL, "gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash"])
    );
    let advice = "";

    for (const model of models) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model,
            contents: prompt,
            config: { systemInstruction: INSTRUCTIONS[locale] },
          }),
          MODEL_TIMEOUT_MS
        );
        // Markdown simvollarını təmizləyirik
        advice = (response.text ?? "").replace(/[*_#]/g, "").trim();
        if (advice) break;
      } catch (err) {
        console.warn(`Model ${model} failed, trying next`, err);
      }
    }

    // Heç bir model cavab verməsə, istifadəçi xəta yox, rəqəmlərə əsaslanan məsləhət görür
    if (!advice) {
      console.warn("All AI models failed, using rule-based fallback advice");
      return NextResponse.json({
        advice: fallbackAdvice(locale, r.netRate, currentRate, input.billableSharePercent),
        fallback: true,
      });
    }
    return NextResponse.json({ advice });
  } catch (error) {
    console.error("AI advice error:", error);
    return NextResponse.json({ error: "AI unavailable" }, { status: 500 });
  }
}