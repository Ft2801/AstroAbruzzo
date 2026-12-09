/*
  Test di integrazione per POST /api/eventi
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { APIContext } from "astro";
import { POST } from "@/pages/api/eventi/index";
import {
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
  creaRichiesta,
  eseguiAPIRoute,
  verificaRispostaJSON,
} from "@/__tests__/helpers";

/*
  Mock del modulo email: di default risolve con { ok: true }.
  Permette di simulare il fallimento (catch fire-and-forget) nei test mirati.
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
  Costruisce un APIContext con locals.runtime undefined (per testare 503).
*/
function creaContextSenzaRuntime(): APIContext {
  const request = creaRichiesta({
    method: "POST",
    url: "https://test.local/api/eventi",
    body: {
      titolo: "Evento",
      descrizione: "Desc",
      data_inizio: "2026-06-01T20:00:00Z",
      luogo: "Pescara",
      categoria: "osservazione",
      id_gruppo_organizzatore: 1,
    },
  });
  return {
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
    locals: {
      runtime: undefined as unknown as ReturnType<typeof creaEnvMock>,
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    },
    site: new URL("https://test.local"),
    generator: "vitest",
    props: {},
    redirect: (p: string, s?: number) =>
      new Response(null, { status: s ?? 302, headers: { Location: p } }),
    response: new Response(),
    astro: {} as unknown,
  } as unknown as APIContext;
}

/*
  Costruisce un APIContext con body raw non JSON.
*/
function creaContextConBodyRaw(corpoRaw: string): APIContext {
  const env = creaEnvMock();
  const request = new Request("https://test.local/api/eventi", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: corpoRaw,
  });
  return {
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
    locals: { runtime: { env }, account: creaAccountMock({ id: 1, ruolo: "super_admin" }) },
    site: new URL("https://test.local"),
    generator: "vitest",
    props: {},
    redirect: (p: string, s?: number) =>
      new Response(null, { status: s ?? 302, headers: { Location: p } }),
    response: new Response(),
    astro: {} as unknown,
  } as unknown as APIContext;
}

describe("POST /api/eventi", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "email-id" }), { status: 200 })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creazione con dati validi ritorna 201", async () => {
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento test",
        descrizione: "Descrizione",
        data_inizio: "2026-06-01T20:00:00Z",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ok).toBe(true);
    expect(corpo.id).toBe(1);
    expect(corpo.messaggio).toContain("approvazione");
  });

  it("data_fine < data_inizio ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        data_fine: "2026-05-31T20:00:00Z",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).data_fine).toBeDefined();
  });

  it("data_fine uguale a data_inizio ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        data_fine: "2026-06-01T20:00:00Z",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).data_fine).toBeDefined();
  });

  it("categoria non valida ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        luogo: "Pescara",
        categoria: "categoria_inventata",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).categoria).toBeDefined();
  });

  it("titolo/descrizione/luogo troppo lunghi ritornano 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "a".repeat(201),
        descrizione: "b".repeat(10_001),
        data_inizio: "2026-06-01T20:00:00Z",
        luogo: "c".repeat(301),
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).titolo).toBeDefined();
    expect((corpo.errori_campi as Record<string, unknown>).descrizione).toBeDefined();
    expect((corpo.errori_campi as Record<string, unknown>).luogo).toBeDefined();
  });

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: null,
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  // ----- Test aggiuntivi per coverage rami residui -----

  it("runtime non disponibile ritorna 503", async () => {
    const ctx = creaContextSenzaRuntime();
    const risposta = await POST(ctx);
    await verificaRispostaJSON(risposta, 503, {
      errore: "Servizio non disponibile",
      codice: "RUNTIME_NON_DISPONIBILE",
    });
  });

  it("body JSON non valido ritorna 400 JSON_NON_VALIDO", async () => {
    const ctx = creaContextConBodyRaw("{ invalid json");
    const risposta = await POST(ctx);
    await verificaRispostaJSON(risposta, 400, {
      errore: "Corpo della richiesta non valido",
      codice: "JSON_NON_VALIDO",
    });
  });

  it("body JSON null ritorna 400 CORPO_NON_VALIDO", async () => {
    const ctx = creaContextConBodyRaw("null");
    const risposta = await POST(ctx);
    await verificaRispostaJSON(risposta, 400, {
      errore: "Corpo della richiesta non valido",
      codice: "CORPO_NON_VALIDO",
    });
  });

  it("body JSON stringa (non oggetto) ritorna 400 CORPO_NON_VALIDO", async () => {
    const ctx = creaContextConBodyRaw('"stringa"');
    const risposta = await POST(ctx);
    await verificaRispostaJSON(risposta, 400, {
      errore: "Corpo della richiesta non valido",
      codice: "CORPO_NON_VALIDO",
    });
  });

  it("body JSON array ritorna 400 VALIDAZIONE_FALLITA (array passa typeof object)", async () => {
    const ctx = creaContextConBodyRaw("[1,2,3]");
    const risposta = await POST(ctx);
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
  });

  it("data_inizio vuota ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).data_inizio).toBeDefined();
  });

  it("data_inizio con formato non valido ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "non-una-data",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).data_inizio).toBeDefined();
  });

  it("data_fine valida (successiva a data_inizio) è accettata e ritorna 201", async () => {
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        data_fine: "2026-06-02T20:00:00Z",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
  });

  it("data_fine vuota (stringa vuota) non imposta dataFine", async () => {
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        data_fine: "",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    // data_fine vuota: df è "", il if (df && !isNaN(...)) salta, dataFine resta null
    expect(risposta.status).toBe(201);
  });

  it("titolo vuoto ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).titolo).toBeDefined();
  });

  it("descrizione vuota ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "",
        data_inizio: "2026-06-01T20:00:00Z",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).descrizione).toBeDefined();
  });

  it("luogo vuoto ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        luogo: "",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).luogo).toBeDefined();
  });

  it("moderatore_gruppo cerca di associare altro gruppo ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 999,
      },
      account: creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect(
      (corpo.errori_campi as Record<string, unknown>).id_gruppo_organizzatore
    ).toBeDefined();
  });

  it("super_admin senza id_gruppo_organizzatore nel body ritorna 201 (opzionale)", async () => {
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        luogo: "Pescara",
        categoria: "osservazione",
        // id_gruppo_organizzatore mancante: opzionale per super_admin
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
  });

  it("errore DB durante inserisciEvento ritorna 500 ERRORE_DATABASE", async () => {
    const db = creaD1Mock({ errore: new Error("DB down") });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore durante il salvataggio",
      codice: "ERRORE_DATABASE",
    });
  });

  it("errore inviaEmail (reject) non blocca la risposta 201 (catch fire-and-forget)", async () => {
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    vi.mocked(inviaEmail).mockRejectedValueOnce(new Error("email fail"));

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);

    await vi.waitFor(() => {
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "Errore invio email notifica evento:",
        expect.any(Error)
      );
    });

    consoleErrorSpy.mockRestore();
  });

  it("data_fine con formato non valido ritorna 400 VALIDAZIONE_FALLITA", async () => {
    // Cover branch: isNaN(Date.parse(df)) per data_fine (line 91)
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        data_fine: "non-una-data",
        luogo: "Pescara",
        categoria: "osservazione",
        id_gruppo_organizzatore: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(risposta.status).toBe(400);
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    const erroriCampi = corpo.errori_campi as Record<string, string>;
    expect(erroriCampi.data_fine).toContain("Formato data di fine non valido");
  });

  it("moderatore senza id_gruppo: id_gruppo_organizzatore mancante ritorna 400", async () => {
    // Cover branch: !idGruppoOrganizzatore && !haRuolo super_admin (lines 128-130)
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/eventi",
      body: {
        titolo: "Evento",
        descrizione: "Desc",
        data_inizio: "2026-06-01T20:00:00Z",
        luogo: "Pescara",
        categoria: "osservazione",
        // id_gruppo_organizzatore mancante
      },
      account: creaAccountMock({ id: 5, ruolo: "moderatore_gruppo", id_gruppo: null }),
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(risposta.status).toBe(400);
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    const erroriCampi = corpo.errori_campi as Record<string, string>;
    expect(erroriCampi.id_gruppo_organizzatore).toContain("Seleziona un gruppo organizzatore");
  });
});
