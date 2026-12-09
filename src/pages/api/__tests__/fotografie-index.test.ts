/*
  Test di integrazione per POST /api/fotografie
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { APIContext } from "astro";
import { POST } from "@/pages/api/fotografie/index";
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
    url: "https://test.local/api/fotografie",
    body: {
      titolo: "Foto",
      chiave_r2: "fotografie/2026/01/abc-123.webp",
      id_gruppo: 1,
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
  const request = new Request("https://test.local/api/fotografie", {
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

describe("POST /api/fotografie", () => {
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
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto test",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 1,
        didascalia: "Una didascalia",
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

  it("chiave_r2 senza prefisso fotografie/ ritorna 400 (ownership enforcement)", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "loghi/2026/01/abc-123.webp",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).foto).toBeDefined();
  });

  it("chiave_r2 con formato non valido ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc-123", // senza estensione
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).foto).toBeDefined();
  });

  it("dati_acquisizione_json non JSON ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 1,
        dati_acquisizione_json: "non-json{",
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).dati_acquisizione_json).toBeDefined();
  });

  it("dati_acquisizione_json non oggetto (array) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 1,
        // L'endpoint verifica che il JSON parsed sia un oggetto (non array,
        // non primitiva): un array come "[1, 2, 3]" viene rifiutato con 400.
        dati_acquisizione_json: "[1, 2, 3]",
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    // Un array JSON non è un oggetto: l'endpoint lo rifiuta con 400.
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).dati_acquisizione_json).toBeDefined();
  });

  it("titolo/didascalia troppo lunghi ritornano 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "a".repeat(201),
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 1,
        didascalia: "b".repeat(501),
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).titolo).toBeDefined();
    expect((corpo.errori_campi as Record<string, unknown>).didascalia).toBeDefined();
  });

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 1,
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

  it("moderatore_gruppo cerca di pubblicare per altro gruppo ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 999, // diverso da account.id_gruppo
      },
      account: creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).id_gruppo).toBeDefined();
  });

  it("moderatore_gruppo senza id_gruppo nel body usa account.id_gruppo (fallback)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        // id_gruppo mancante: usa account.id_gruppo
      },
      account: creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: 5 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
  });

  it("super_admin senza id_gruppo ritorna 400 (id_gruppo obbligatorio)", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        // id_gruppo mancante
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin", id_gruppo: null }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).id_gruppo).toBeDefined();
  });

  it("dati_acquisizione_json troppo lungo (> 4000) ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 1,
        dati_acquisizione_json: "a".repeat(4001),
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect(
      (corpo.errori_campi as Record<string, unknown>).dati_acquisizione_json
    ).toBeDefined();
  });

  it("dati_acquisizione_json JSON valido è accettato e ritorna 201", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 1,
        dati_acquisizione_json: JSON.stringify({ iso: 100, tempo: "1/60" }),
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
  });

  it("titolo vuoto ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).titolo).toBeDefined();
  });

  it("titolo non stringa (numero) ritorna 400 (branch false typeof)", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: 123,
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).titolo).toBeDefined();
  });

  it("chiave_r2 non stringa (numero) ritorna 400 (branch false typeof)", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: 123,
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).foto).toBeDefined();
  });

  it("chiave_r2 vuota ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect((corpo.errori_campi as Record<string, unknown>).foto).toBeDefined();
  });

  it("errore DB durante inserisciFotografia ritorna 500 ERRORE_DATABASE", async () => {
    // Mock: ownership check OK (media_uploads risponde), ma INSERT su fotografie fallisce
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      erroriPerPattern: [
        { pattern: "insert into fotografie", errore: new Error("DB down on INSERT") },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore durante il salvataggio",
      codice: "ERRORE_DATABASE",
    });
  });

  it("ownership chiave R2 fallita (chiave non appartiene all'utente) ritorna 403", async () => {
    // Mock: media_uploads non trova la chiave (first() ritorna null)
    const db = creaD1Mock({ defaultFirst: null });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/chiave-altrui.webp",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(403);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CHIAVE_R2_NON_POSSESSA");
  });

  it("ownership chiave R2 con errore DB ritorna 403 (catch ritorna false)", async () => {
    const db = creaD1Mock({ errore: new Error("DB error on ownership check") });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc.webp",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(403);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CHIAVE_R2_NON_POSSESSA");
  });

  it("errore inviaEmail (reject) non blocca la risposta 201 (catch fire-and-forget)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    vi.mocked(inviaEmail).mockRejectedValueOnce(new Error("email fail"));

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);

    await vi.waitFor(() => {
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "Errore email notifica fotografia:",
        expect.any(Error)
      );
    });

    consoleErrorSpy.mockRestore();
  });

  it("inserisciFotografia con errore UNIQUE constraint ritorna 409 CHIAVE_R2_GIA_USATA", async () => {
    // Cover branch: msg.includes("UNIQUE") → 409 (lines 148-149)
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      erroriPerPattern: [
        {
          pattern: "insert into fotografie",
          errore: Object.assign(new Error("UNIQUE constraint failed: fotografie.chiave_r2"), { code: 2067 }),
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 409, {
      codice: "CHIAVE_R2_GIA_USATA",
    });
  });

  it("inserisciFotografia con errore generico contenente 'constraint' ritorna 500 ERRORE_DATABASE (match ristretto)", async () => {
    // Cover branch: errore non-Error → String(errore) generico che non
    // corrisponde a UNIQUE constraint failed: fotografie.chiave_r2 né a
    // FOREIGN KEY constraint failed. Il matching ristretto evita di
    // scambiare errori di chiave esterna o altre constraint per duplicato
    // chiave R2: in questi casi si ritorna 500 ERRORE_DATABASE.
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      erroriPerPattern: [
        {
          pattern: "insert into fotografie",
          errore: "constraint violation: chiave duplicata",
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/fotografie",
      body: {
        titolo: "Foto",
        chiave_r2: "fotografie/2026/01/abc-123.webp",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      codice: "ERRORE_DATABASE",
    });
  });
});
