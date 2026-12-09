/*
  Test di integrazione per POST /api/articoli
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { APIContext, APIRoute } from "astro";
import { POST } from "@/pages/api/articoli/index";
import {
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
  creaRichiesta,
  eseguiAPIRoute,
  verificaRispostaJSON,
  type EnvMock,
} from "@/__tests__/helpers";

/*
  Mock del modulo email: wrappa inviaEmail con vi.fn() per permettere
  di simulare il fallimento (catch fire-and-forget) nei test mirati.
  Di default risolve con { ok: true } (fire-and-forget non blocca).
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
function creaContextSenzaRuntime(opzioni: { body?: unknown } = {}): APIContext {
  const request = creaRichiesta({
    method: "POST",
    url: "https://test.local/api/articoli",
    body: opzioni.body ?? { titolo: "Titolo", corpo: "Corpo", id_gruppo: 1 },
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
  Costruisce un APIContext con body raw non JSON (per testare JSON_NON_VALIDO).
*/
function creaContextConBodyRaw(corpoRaw: string): APIContext {
  const env = creaEnvMock();
  const request = new Request("https://test.local/api/articoli", {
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

describe("POST /api/articoli", () => {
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
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Articolo test",
        corpo: "Corpo dell'articolo",
        id_gruppo: 1,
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

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Articolo test",
        corpo: "Corpo",
        id_gruppo: 1,
      },
      account: null,
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  it("titolo vuoto ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "",
        corpo: "Corpo",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).titolo).toBeDefined();
  });

  it("corpo vuoto ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).corpo).toBeDefined();
  });

  it("id_gruppo mancante per moderatore/referente ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "Corpo",
        // id_gruppo mancante
      },
      account: creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: null }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).id_gruppo).toBeDefined();
  });

  it("corpo troppo lungo (> 100_000) ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "a".repeat(100_001),
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).corpo).toBeDefined();
  });

  it("titolo troppo lungo (> 200) ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "a".repeat(201),
        corpo: "Corpo",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).titolo).toBeDefined();
  });

  it("corpo con chiavi inline http:// ritorna 400 (ownership enforcement)", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "Testo [[immagine:http://evil.com/x.png|didascalia]]",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).corpo).toContain("http");
  });

  it("corpo con chiavi inline valide ritorna 201", async () => {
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
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "Testo [[immagine:inline/2026/01/abc-123.webp|Didascalia]] fine",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
  });

  it("verifica inserimento immagini_inline", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from media_uploads",
          risultato: [{ "1": 1 }],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "Testo1 [[immagine:inline/2026/01/abc-123.webp|Didascalia1]] Testo2 [[immagine:inline/2026/01/def-456.png]]",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);

    // Verifica che siano stati fatti 2 INSERT INTO immagini_inline
    const inserts = queryLog.filter(
      (q) => q.sql.toLowerCase().includes("insert into immagini_inline")
    );
    expect(inserts.length).toBe(2);
    expect(inserts[0]?.params[1]).toBe("inline/2026/01/abc-123.webp");
    expect(inserts[1]?.params[1]).toBe("inline/2026/01/def-456.png");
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

  it("body JSON array (non oggetto) ritorna 400 VALIDAZIONE_FALLITA (array passa typeof object)", async () => {
    const ctx = creaContextConBodyRaw("[1,2,3]");
    const risposta = await POST(ctx);
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    // Un array passa typeof === "object" ma dati["titolo"] è undefined
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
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
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "Corpo",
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
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "Corpo",
        // id_gruppo mancante: deve usare account.id_gruppo
      },
      account: creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: 5 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ok).toBe(true);
  });

  it("errore DB durante inserisciArticolo ritorna 500 ERRORE_DATABASE", async () => {
    const db = creaD1Mock({ errore: new Error("DB down") });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "Corpo",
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

  it("errore DB durante inserisciImmagineInline non blocca la risposta (best-effort)", async () => {
    // D1 mock custom: la prima INSERT (articoli) ha last_row_id, le INSERT
    // successive (immagini_inline) sollevano un errore per verificare il
    // catch fire-and-forget del blocco immagini inline.
    let chiamate = 0;
    const db = {
      prepare: (sql: string) => {
        return {
          bind(..._params: unknown[]) {
            return {
              run: async () => {
                chiamate++;
                if (chiamate > 1) {
                  // Seconda chiamata = INSERT INTO immagini_inline
                  throw new Error("DB down su immagini_inline");
                }
                return {
                  success: true,
                  meta: { changes: 1, last_row_id: 1 },
                };
              },
              all: async () => ({ results: [], success: true, meta: { changes: 0 } }),
              first: async () => {
                // La SELECT FROM media_uploads (ownership) deve restituire
                // una riga per consentire la verifica ownership.
                if (sql.toLowerCase().includes("from media_uploads")) {
                  return { "1": 1 };
                }
                return null;
              },
            };
          },
          all: async () => ({ results: [], success: true, meta: { changes: 0 } }),
          first: async () => {
            if (sql.toLowerCase().includes("from media_uploads")) {
              return { "1": 1 };
            }
            return null;
          },
          run: async () => {
            chiamate++;
            return { success: true, meta: { changes: 1, last_row_id: 1 } };
          },
        };
      },
      batch: async (statements: unknown[]) =>
        Promise.all(
          (statements as unknown[]).map(() =>
            Promise.resolve({ results: [], success: true, meta: { changes: 0 } })
          )
        ),
      exec: async () => ({ success: true, meta: { changes: 0 } }),
      dump: async () => "",
    } as unknown as D1Database;

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "Testo [[immagine:inline/2026/01/abc-123.webp|Didascalia]] fine",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    // La risposta deve essere 201 (l'errore immagini_inline non blocca)
    expect(risposta.status).toBe(201);

    // Attendi che il catch fire-and-forget sia eseguito
    await vi.waitFor(() => {
      expect(consoleErrorSpy).toHaveBeenCalled();
    });

    consoleErrorSpy.mockRestore();
  });

  it("errore inviaEmail (reject) non blocca la risposta 201 (catch fire-and-forget)", async () => {
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    // Forza inviaEmail a reject per triggerare il catch fire-and-forget
    vi.mocked(inviaEmail).mockRejectedValueOnce(new Error("email fail"));

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "Corpo",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    // La risposta deve essere 201 (l'errore email non blocca)
    expect(risposta.status).toBe(201);

    // Attendi che il catch fire-and-forget sia eseguito
    await vi.waitFor(() => {
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        "Errore email notifica articolo:",
        expect.any(Error)
      );
    });

    consoleErrorSpy.mockRestore();
  });

  it("ownership immagine inline fallita ritorna 403 OWNERSHIP_IMMAGINE_INLINE", async () => {
    // Cover branch: !possiede (line 117-123)
    const db = creaD1Mock({
      // La query di verifica ownership ritorna [] (nessun match → possiede = false)
      defaultFirst: null,
      defaultAll: [],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "Testo [[immagine:inline/2026/01/abc-123.webp|Didascalia]] fine",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 403, {
      codice: "OWNERSHIP_IMMAGINE_INLINE",
    });
  });

  it("chiave R2 duplicata nel corpo viene registrata una sola volta (deduplica)", async () => {
    // Cover branch: chiaviUniche.has(chiaveR2) → return false (line 146)
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        // verificaOwnershipChiave: SELECT FROM media_uploads → ok
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        // La stessa chiave ripetuta due volte: deve essere registrata una sola volta
        corpo: "Testo1 [[immagine:inline/2026/01/dup-123.webp|Didascalia]] Testo2 [[immagine:inline/2026/01/dup-123.webp|Altro]]",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
    // Solo una INSERT INTO immagini_inline con la chiave dup-123.webp
    const inserts = queryLog.filter(
      (q) => q.sql.toLowerCase().includes("insert into immagini_inline")
    );
    expect(inserts).toHaveLength(1);
    expect(inserts[0]?.params).toContain("inline/2026/01/dup-123.webp");
  });

  it("errore UNIQUE in inserisciImmagineInline viene ignorato (best-effort, no log)", async () => {
    // Cover branch: msg.includes("UNIQUE") in catch di inserisciImmagineInline
    // (line 157-160) - il ramo "silenzioso" (no console.error)
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      erroriPerPattern: [
        {
          pattern: "insert into immagini_inline",
          errore: Object.assign(new Error("UNIQUE constraint failed: immagini_inline.chiave_r2"), { code: 2067 }),
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "Testo [[immagine:inline/2026/01/abc-123.webp|Didascalia]] fine",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
    // Per il ramo UNIQUE, NON viene chiamato console.error con "Errore registrazione immagine inline"
    // (verifica che non si entra nel ramo else)
    const erroriInline = consoleErrorSpy.mock.calls.filter(
      (call) => typeof call[0] === "string" && call[0].includes("Errore registrazione immagine inline")
    );
    expect(erroriInline).toHaveLength(0);
    consoleErrorSpy.mockRestore();
  });

  it("errore non-Error con 'constraint' in inserisciImmagineInline viene ignorato (best-effort)", async () => {
    // Cover branch: errore non-Error → String(errore) include "constraint" (line 156, 157)
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      erroriPerPattern: [
        {
          pattern: "insert into immagini_inline",
          // Errore non-Error (stringa): il catch usa String(errore)
          errore: "constraint violation: chiave duplicata",
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/articoli",
      body: {
        titolo: "Titolo",
        corpo: "Testo [[immagine:inline/2026/01/abc-123.webp|Didascalia]] fine",
        id_gruppo: 1,
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
    // Per il ramo constraint, NON viene chiamato console.error con "Errore registrazione immagine inline"
    const erroriInline = consoleErrorSpy.mock.calls.filter(
      (call) => typeof call[0] === "string" && call[0].includes("Errore registrazione immagine inline")
    );
    expect(erroriInline).toHaveLength(0);
    consoleErrorSpy.mockRestore();
  });
});
