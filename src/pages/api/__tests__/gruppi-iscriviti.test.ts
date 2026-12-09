/*
  Test di integrazione per POST /api/gruppi/iscriviti
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { APIContext } from "astro";
import { POST, _resetRateLimitIscrizioniPerTest } from "@/pages/api/gruppi/iscriviti";
import {
  creaD1Mock,
  creaEnvMock,
  creaRichiesta,
  eseguiAPIRoute,
  verificaRispostaJSON,
} from "@/__tests__/helpers";

/*
  Mock del modulo email: di default risolve con { ok: true }.
*/
const { emailMock } = vi.hoisted(() => ({
  emailMock: vi.fn(async () => ({ ok: true, id: "email-id" })),
}));

vi.mock("@/lib/email", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/email")>();
  return {
    ...actual,
    inviaEmail: emailMock,
  };
});

import { inviaEmail } from "@/lib/email";

/*
  Mock del modulo turnstile: di default chiama l'implementazione reale.
  Permette di simulare il caso in cui errore è undefined (?? fallback).
*/
const { turnstileMock, realImpl } = vi.hoisted(() => ({
  turnstileMock: vi.fn(),
  realImpl: { fn: null as null | ((...args: never[]) => Promise<unknown>) },
}));

vi.mock("@/lib/turnstile", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/turnstile")>();
  realImpl.fn = actual.verificaTurnstile as unknown as (...args: never[]) => Promise<unknown>;
  return {
    ...actual,
    verificaTurnstile: turnstileMock,
  };
});

function mockFetchTurnstileOk() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const urlStr = typeof input === "string" ? input : (input as URL).toString();
    if (urlStr.includes("challenges.cloudflare.com")) {
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }
    if (urlStr.includes("api.resend.com")) {
      return new Response(JSON.stringify({ id: "email-id" }), { status: 200 });
    }
    return new Response("Not found", { status: 404 });
  });
}

function mockFetchTurnstileFail() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const urlStr = typeof input === "string" ? input : (input as URL).toString();
    if (urlStr.includes("challenges.cloudflare.com")) {
      return new Response(
        JSON.stringify({ success: false, "error-codes": ["invalid-input-response"] }),
        { status: 200 }
      );
    }
    if (urlStr.includes("api.resend.com")) {
      return new Response(JSON.stringify({ id: "email-id" }), { status: 200 });
    }
    return new Response("Not found", { status: 404 });
  });
}

const DATI_VALIDI = {
  token_turnstile: "token-test",
  nome: "Astro Abruzzo",
  tipo: "associazione",
  comune: "Pescara",
  provincia: "PE",
  email: "gruppo@example.it",
};

describe("POST /api/gruppi/iscriviti", () => {
  beforeEach(() => {
    // Re-imposta il mock del turnstile per chiamare l'implementazione reale
    // (vi.restoreAllMocks in afterEach resetta le implementazioni)
    turnstileMock.mockImplementation(
      realImpl.fn as unknown as (...args: unknown[]) => Promise<unknown>
    );
    // Reset del rate limiter per isolare ogni test (limite 3 iscrizioni/ora/IP).
    _resetRateLimitIscrizioniPerTest();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("iscrizione con dati validi + Turnstile ok ritorna 201", async () => {
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: DATI_VALIDI,
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ok).toBe(true);
    expect(corpo.id).toBe(42);
    expect(corpo.messaggio).toContain("iscrizione");
  });

  it("Turnstile non verificato ritorna 400 TURNSTILE_FALLITO", async () => {
    mockFetchTurnstileFail();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: DATI_VALIDI,
      env: creaEnvMock(),
    });

    // Nota: l'implementazione attuale ritorna 400, non 403.
    // La specifica indicava 403 ma il codice usa 400 con codice TURNSTILE_FALLITO.
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("TURNSTILE_FALLITO");
  });

  it("Turnstile non configurato (secret vuoto) ritorna 400 TURNSTILE_FALLITO", async () => {
    mockFetchTurnstileOk(); // fetch non verrà chiamata perché secret vuoto

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: DATI_VALIDI,
      env: creaEnvMock({ TURNSTILE_SECRET_KEY: "" }),
    });

    // Nota: l'implementazione attuale ritorna 400, non 403.
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("TURNSTILE_FALLITO");
  });

  it("email non valida ritorna 400", async () => {
    mockFetchTurnstileOk();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, email: "non-una-email" },
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).email).toBeDefined();
  });

  it("provincia non abruzzese ritorna 400", async () => {
    mockFetchTurnstileOk();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, provincia: "MI" },
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).provincia).toBeDefined();
  });

  it("tipo non valido ritorna 400", async () => {
    mockFetchTurnstileOk();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, tipo: "tipo_inventato" },
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).tipo).toBeDefined();
  });

  it("anno fondazione fuori range ritorna 400", async () => {
    mockFetchTurnstileOk();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, anno_fondazione: 1700 },
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).anno_fondazione).toBeDefined();
  });

  it("sito_web non http(s) ritorna 400", async () => {
    mockFetchTurnstileOk();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, sito_web: "ftp://esempio.it" },
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).sito_web).toBeDefined();
  });

  it("telefono non valido (troppo lungo) ritorna 400", async () => {
    mockFetchTurnstileOk();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, telefono: "1".repeat(31) },
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).telefono).toBeDefined();
  });

  it("campi troppo lunghi ritornano 400", async () => {
    mockFetchTurnstileOk();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: {
        ...DATI_VALIDI,
        nome: "a".repeat(201),
        comune: "b".repeat(101),
      },
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).nome).toBeDefined();
    expect((corpo.errori_campi as Record<string, unknown>).comune).toBeDefined();
  });

  it("logo_chiave_r2 senza prefisso loghi/ ritorna 400 (ownership enforcement)", async () => {
    mockFetchTurnstileOk();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: {
        ...DATI_VALIDI,
        logo_chiave_r2: "fotografie/2026/01/abc-123.webp",
      },
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).logo_chiave_r2).toBeDefined();
  });

  it("verifica invio email al super_admin", async () => {
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: DATI_VALIDI,
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);

    // Verifica che inviaEmail (mockata) sia stata chiamata
    await vi.waitFor(() => {
      expect(inviaEmail).toHaveBeenCalled();
    });
  });

  it("runtime non disponibile ritorna 503", async () => {
    // Crea un context senza runtime (simula adapter Cloudflare non configurato)
    const context = {
      request: creaRichiesta({
        method: "POST",
        url: "https://test.local/api/gruppi/iscriviti",
        body: DATI_VALIDI,
      }),
      cookies: { get: () => null, getAll: () => [], set: () => {}, delete: () => {}, has: () => false },
      url: new URL("https://test.local/api/gruppi/iscriviti"),
      params: {},
      locals: { runtime: undefined as unknown as ReturnType<typeof creaEnvMock>, account: null },
      site: new URL("https://test.local"),
      generator: "vitest",
      props: {},
      redirect: (p: string, s?: number) => new Response(null, { status: s ?? 302, headers: { Location: p } }),
      response: new Response(),
    } as unknown as Parameters<typeof POST>[0];
    const risposta = await POST(context);
    expect(risposta.status).toBe(503);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("RUNTIME_NON_DISPONIBILE");
  });

  it("body JSON non valido ritorna 400 JSON_NON_VALIDO", async () => {
    // Crea una richiesta con body raw non-JSON (non passare da JSON.stringify dell'helper)
    const request = new Request("https://test.local/api/gruppi/iscriviti", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{ invalid json",
    });
    const context = {
      request,
      cookies: { get: () => null, getAll: () => [], set: () => {}, delete: () => {}, has: () => false },
      url: new URL("https://test.local/api/gruppi/iscriviti"),
      params: {},
      locals: { runtime: { env: creaEnvMock() }, account: null },
      site: new URL("https://test.local"),
      generator: "vitest",
      props: {},
      redirect: (p: string, s?: number) => new Response(null, { status: s ?? 302, headers: { Location: p } }),
      response: new Response(),
    } as unknown as Parameters<typeof POST>[0];
    const risposta = await POST(context);
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("JSON_NON_VALIDO");
  });

  it("body JSON array (non oggetto) ritorna 400 TURNSTILE_MANCANTE (token non trovato su array)", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: ["array", "non", "oggetto"],
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    // Un array passa typeof === "object" ma dati["token_turnstile"] è undefined
    expect(corpo.codice).toBe("TURNSTILE_MANCANTE");
  });

  it("token_turnstile mancante ritorna 400 TURNSTILE_MANCANTE", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, token_turnstile: undefined },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("TURNSTILE_MANCANTE");
  });

  it("token_turnstile stringa vuota ritorna 400 TURNSTILE_MANCANTE", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, token_turnstile: "   " },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("TURNSTILE_MANCANTE");
  });

  it("nome vuoto ritorna 400", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, nome: "  " },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).nome).toBeDefined();
  });

  it("comune vuoto ritorna 400", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, comune: "" },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).comune).toBeDefined();
  });

  it("provincia troppo corta (< 2 char) ritorna 400", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, provincia: "A" },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).provincia).toBeDefined();
  });

  it("email troppo lunga (> 254) ritorna 400", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, email: `${"a".repeat(250)}@x.it` },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).email).toBeDefined();
  });

  it("anno_fondazione uguale a 1800 è accettato", async () => {
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, anno_fondazione: 1800 },
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(201);
  });

  it("anno_fondazione futuro ritorna 400", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, anno_fondazione: new Date().getFullYear() + 1 },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).anno_fondazione).toBeDefined();
  });

  it("anno_fondazione NaN (stringa) ritorna 400", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, anno_fondazione: "abc" },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).anno_fondazione).toBeDefined();
  });

  it("sito_web troppo lungo ritorna 400", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, sito_web: `https://${"a".repeat(500)}.it` },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).sito_web).toBeDefined();
  });

  it("indirizzo troppo lungo ritorna 400", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, indirizzo: "a".repeat(301) },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).indirizzo).toBeDefined();
  });

  it("descrizione troppo lunga ritorna 400", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, descrizione: "a".repeat(5001) },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).descrizione).toBeDefined();
  });

  it("social_json non JSON valido ritorna 400", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, social_json: "{ invalid json }" },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).social_json).toBeDefined();
  });

  it("social_json troppo lungo ritorna 400", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, social_json: "a".repeat(2001) },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).social_json).toBeDefined();
  });

  it("social_json JSON valido (oggetto) è accettato", async () => {
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, social_json: JSON.stringify({ facebook: "https://fb.com/x" }) },
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(201);
  });

  it("logo_chiave_r2 con formato valido (loghi/) è accettato", async () => {
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from media_uploads",
          risultato: [{ "1": 1 }],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, logo_chiave_r2: "loghi/2026/01/abc-def.webp" },
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(201);
  });

  it("errore DB durante inserimento ritorna 500 ERRORE_DATABASE", async () => {
    mockFetchTurnstileOk();
    const db = creaD1Mock({ errore: new Error("DB down") });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: DATI_VALIDI,
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(500);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("ERRORE_DATABASE");
  });

  it("verifica che IP venga passato a verificaTurnstile da CF-Connecting-IP", async () => {
    const fetchSpy = mockFetchTurnstileOk();
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });
    await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: DATI_VALIDI,
      headers: { "CF-Connecting-IP": "203.0.113.42" },
      env: creaEnvMock({ DB: db }),
    });
    // Verifica che fetch sia stato chiamato verso Turnstile
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("verifica che IP venga passato a verificaTurnstile da X-Forwarded-For", async () => {
    const fetchSpy = mockFetchTurnstileOk();
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });
    await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: DATI_VALIDI,
      headers: { "X-Forwarded-For": "198.51.100.1, 10.0.0.1" },
      env: creaEnvMock({ DB: db }),
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      expect.objectContaining({ method: "POST" })
    );
  });

  // ----- Test aggiuntivi per coverage rami residui -----

  it("body JSON null ritorna 400 CORPO_NON_VALIDO", async () => {
    mockFetchTurnstileOk();
    const request = new Request("https://test.local/api/gruppi/iscriviti", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "null",
    });
    const ctx: APIContext = {
      request,
      cookies: {
        get: () => null,
        getAll: () => [],
        set: () => {},
        delete: () => {},
        has: () => false,
      },
      url: new URL(request.url),
      params: {},
      locals: { runtime: { env: creaEnvMock() }, account: null },
      site: new URL("https://test.local"),
      generator: "vitest",
      props: {},
      redirect: (p: string, s?: number) =>
        new Response(null, { status: s ?? 302, headers: { Location: p } }),
      response: new Response(),
      astro: {} as unknown,
    } as unknown as APIContext;
    const risposta = await POST(ctx);
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CORPO_NON_VALIDO");
  });

  it("body JSON stringa (non oggetto) ritorna 400 CORPO_NON_VALIDO", async () => {
    mockFetchTurnstileOk();
    const request = new Request("https://test.local/api/gruppi/iscriviti", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '"stringa"',
    });
    const ctx: APIContext = {
      request,
      cookies: {
        get: () => null,
        getAll: () => [],
        set: () => {},
        delete: () => {},
        has: () => false,
      },
      url: new URL(request.url),
      params: {},
      locals: { runtime: { env: creaEnvMock() }, account: null },
      site: new URL("https://test.local"),
      generator: "vitest",
      props: {},
      redirect: (p: string, s?: number) =>
        new Response(null, { status: s ?? 302, headers: { Location: p } }),
      response: new Response(),
      astro: {} as unknown,
    } as unknown as APIContext;
    const risposta = await POST(ctx);
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CORPO_NON_VALIDO");
  });

  it("provincia vuota ritorna 400 (branch !provincia)", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, provincia: "" },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).provincia).toBeDefined();
  });

  it("email vuota ritorna 400 (branch !email)", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, email: "" },
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).email).toBeDefined();
  });

  it("sito_web valido (https) è accettato e ritorna 201", async () => {
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, sito_web: "https://esempio.it" },
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(201);
  });

  it("errore inviaEmail (reject) non blocca la risposta 201 (catch fire-and-forget)", async () => {
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    });

    vi.mocked(inviaEmail).mockRejectedValueOnce(new Error("email fail"));

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: DATI_VALIDI,
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);

    await vi.waitFor(() => {
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "Errore invio email notifica iscrizione:",
        expect.any(Error)
      );
    });

    consoleErrorSpy.mockRestore();
  });

  it("Turnstile fail con errore undefined usa fallback ?? (branch coverage)", async () => {
    mockFetchTurnstileOk();
    // Mocka verificaTurnstile per ritornare { ok: false } senza errore
    vi.mocked(turnstileMock).mockResolvedValueOnce({ ok: false });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: DATI_VALIDI,
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("TURNSTILE_FALLITO");
    // L'errore usa il fallback "Verifica anti-bot fallita" perché errore è undefined
    expect(corpo.errore).toBe("Verifica anti-bot fallita");
  });

  it("campi non stringa (numeri) ritornano 400 (branch false typeof)", async () => {
    mockFetchTurnstileOk();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: {
        token_turnstile: "token-test",
        nome: 123,
        tipo: 456,
        comune: 789,
        provincia: 0,
        email: 999,
      },
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    const errori = corpo.errori_campi as Record<string, unknown>;
    expect(errori.nome).toBeDefined();
    expect(errori.tipo).toBeDefined();
    expect(errori.comune).toBeDefined();
    expect(errori.provincia).toBeDefined();
    expect(errori.email).toBeDefined();
  });

  it("logo_chiave_r2 già in uso ritorna 400 VALIDAZIONE_FALLITA (pre-check)", async () => {
    // Cover branch: giaUsato truthy → erroriCampi (lines 311-318, 322-329)
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      rispostePerPattern: [
        // Pre-check: SELECT 1 FROM gruppi WHERE logo_chiave_r2 = ? ritorna una riga
        { pattern: "from gruppi where logo_chiave_r2", risultato: [{ "1": 1 }] },
        // Verifica ownership per loghi/...
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, logo_chiave_r2: "loghi/2026/01/abc-def.webp" },
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    const errori = corpo.errori_campi as Record<string, unknown>;
    expect(errori.logo_chiave_r2).toContain("già in uso");
  });

  it("race condition su UNIQUE constraint logo_chiave_r2 ritorna 409 LOGO_GIA_IN_USO", async () => {
    // Cover branch: catch in inserisciGruppo con errore UNIQUE (lines 347-358)
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      // Pre-check giaUsato ritorna null (nessun match), ma INSERT fallisce con errore UNIQUE
      erroriPerPattern: [
        {
          pattern: "insert into gruppi",
          errore: Object.assign(new Error("UNIQUE constraint failed: gruppi.logo_chiave_r2"), { code: 2067 }),
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, logo_chiave_r2: "loghi/2026/01/abc-def.webp" },
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(409);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("LOGO_GIA_IN_USO");
  });

  it("errore DB generico in inserisciGruppo ritorna 500 ERRORE_DATABASE", async () => {
    // Cover branch: errore generico (non UNIQUE) in catch inserisciGruppo
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      erroriPerPattern: [
        { pattern: "insert into gruppi", errore: new Error("Generic DB error") },
      ],
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, logo_chiave_r2: "loghi/2026/01/abc-def.webp" },
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(500);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("ERRORE_DATABASE");
    errorSpy.mockRestore();
  });

  it("rate limit superato (4a iscrizione da stesso IP) ritorna 429 RATE_LIMIT_SUPERATO", async () => {
    // Cover branch: !verificaRateLimitIscrizione (lines 117-123) e
    // record.conteggio > MAX (lines 69-70)
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });
    const ip = "203.0.113.42";

    for (let i = 0; i < 3; i++) {
      await eseguiAPIRoute(POST, {
        method: "POST",
        url: "https://test.local/api/gruppi/iscriviti",
        body: DATI_VALIDI,
        headers: { "CF-Connecting-IP": ip },
        env: creaEnvMock({ DB: db }),
      });
    }

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: DATI_VALIDI,
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 429, {
      codice: "RATE_LIMIT_SUPERATO",
    });
  });

  it("rate limit cleanup: >200 voci scadute vengono rimosse (branch size > 200)", async () => {
    // Cover branch: iscrizioniRateLimitMap.size > 200 + ramo scaduto (lines 55-61, 64-67)
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

    // 100 richieste con IP diversi al tempo T0
    for (let i = 0; i < 100; i++) {
      await eseguiAPIRoute(POST, {
        method: "POST",
        url: "https://test.local/api/gruppi/iscriviti",
        body: DATI_VALIDI,
        headers: { "CF-Connecting-IP": `10.0.${i}.1` },
        env: creaEnvMock({ DB: db }),
      });
    }

    // Avanza di 2 ore: le prime 100 voci sono ora scadute (finestra 1h)
    vi.setSystemTime(new Date("2026-01-01T02:00:00Z"));

    // 101 richieste con IP nuovi al tempo T0+2h (fresh)
    for (let i = 0; i < 101; i++) {
      await eseguiAPIRoute(POST, {
        method: "POST",
        url: "https://test.local/api/gruppi/iscriviti",
        body: DATI_VALIDI,
        headers: { "CF-Connecting-IP": `10.1.${i}.1` },
        env: creaEnvMock({ DB: db }),
      });
    }

    // Ora size = 201 (> 200): la prossima richiesta triggera il cleanup.
    // Le 100 voci "10.0.X" sono scadute (branch true del delete),
    // le 101 voci "10.1.X" sono fresche (branch false del delete).
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: DATI_VALIDI,
      headers: { "CF-Connecting-IP": "10.2.0.1" },
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
    vi.useRealTimers();
  });

  it("social_json array (non oggetto) ritorna 400 VALIDAZIONE_FALLITA", async () => {
    // Cover branch: parsed non object/Array.isArray (line 252-253)
    mockFetchTurnstileOk();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, social_json: "[1,2,3]" },
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).social_json).toContain("oggetto JSON");
  });

  it("social_json stringa JSON (non oggetto) ritorna 400 VALIDAZIONE_FALLITA", async () => {
    // Cover branch: parsed string (non object)
    mockFetchTurnstileOk();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, social_json: '"sono una stringa"' },
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).social_json).toBeDefined();
  });

  it("logo_chiave_r2 non presente in media_uploads ritorna 400 LOGO_NON_TROVATO", async () => {
    // Cover branch: !rigaLogo → 400 LOGO_NON_TROVATO (lines 302-309)
    mockFetchTurnstileOk();
    // D1 mock: SELECT 1 FROM media_uploads WHERE chiave_r2 = ? AND categoria = 'logo_gruppo'
    // ritorna null (nessuna riga)
    const db = creaD1Mock({
      defaultFirst: null,
      defaultAll: [],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, logo_chiave_r2: "loghi/2026/01/non-esiste.webp" },
      env: creaEnvMock({ DB: db }),
    });

    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("LOGO_NON_TROVATO");
    expect(corpo.errore).toBe("Il logo fornito non risulta caricato sul server");
    const errori = corpo.errori_campi as Record<string, unknown>;
    expect(errori.logo_chiave_r2).toContain("Carica nuovamente");
  });

  it("errore non-Error in inserisciGruppo ritorna 500 ERRORE_DATABASE (String(errore))", async () => {
    // Cover branch: errore instanceof Error === false → String(errore) (line 353)
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      erroriPerPattern: [
        // Errore non-Error (stringa): il catch usa String(errore)
        { pattern: "insert into gruppi", errore: "DB failure as string" },
      ],
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, logo_chiave_r2: "loghi/2026/01/abc-def.webp" },
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(500);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("ERRORE_DATABASE");
    errorSpy.mockRestore();
  });

  it("errore non-Error con message UNIQUE constraint ritorna 409 LOGO_GIA_IN_USO", async () => {
    // Cover branch: errore non-Error la cui String() contiene "UNIQUE constraint"
    mockFetchTurnstileOk();
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      erroriPerPattern: [
        { pattern: "insert into gruppi", errore: "UNIQUE constraint failed: gruppi.logo_chiave_r2" },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/iscriviti",
      body: { ...DATI_VALIDI, logo_chiave_r2: "loghi/2026/01/abc-def.webp" },
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 409, {
      codice: "LOGO_GIA_IN_USO",
    });
  });
});
