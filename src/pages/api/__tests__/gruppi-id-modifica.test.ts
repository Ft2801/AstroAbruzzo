/*
  Test di integrazione per POST /api/gruppi/[id]/modifica
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { APIContext, APIRoute } from "astro";
import { POST } from "@/pages/api/gruppi/[id]/modifica";
import {
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
  type EnvMock,
} from "@/__tests__/helpers";

const GRUPPO_BASE = {
  id: 1,
  nome: "Gruppo test",
  tipo: "associazione",
  anno_fondazione: 2020,
  comune: "Pescara",
  provincia: "PE",
  indirizzo: null,
  sito_web: null,
  email: "gruppo@example.it",
  telefono: null,
  social_json: null,
  descrizione: null,
  logo_chiave_r2: null,
  stato: "approvato",
  data_iscrizione: "2026-01-01T00:00:00Z",
  aggiornato_il: "2026-01-01T00:00:00Z",
};

/*
  Costruisce un APIContext con un corpo raw non JSON.
*/
function creaContextConBodyRaw(
  corpoRaw: string,
  opzioni: { env?: EnvMock } = {}
): APIContext {
  const env = opzioni.env ?? creaEnvMock();
  const account = creaAccountMock({ id: 1, ruolo: "super_admin" });
  const request = new Request("https://test.local/api/gruppi/1/modifica", {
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
    params: { id: "1" },
    locals: { runtime: { env }, account },
    site: new URL("https://test.local"),
    generator: "vitest",
    props: {},
    redirect: (path: string, status?: number) =>
      new Response(null, { status: status ?? 302, headers: { Location: path } }),
    response: new Response(),
    astro: {} as unknown,
  } as unknown as APIContext;
}

describe("POST /api/gruppi/[id]/modifica", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("modifica nome valida ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [GRUPPO_BASE],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { nome: "Nuovo nome" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ok).toBe(true);
  });

  it("modifica parziale (solo alcuni campi) NON resetta altri campi", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [GRUPPO_BASE],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      // Solo nome, nessun altro campo
      body: { nome: "Nuovo nome" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);

    // Verifica che la query UPDATE contenga solo "nome = ?" e non altri campi
    const updateQuery = queryLog.find(
      (q) => q.sql.toLowerCase().includes("update gruppi set")
    );
    expect(updateQuery).toBeDefined();
    expect(updateQuery?.sql.toLowerCase()).toContain("nome = ?");
    expect(updateQuery?.sql.toLowerCase()).not.toContain("email =");
    expect(updateQuery?.sql.toLowerCase()).not.toContain("comune =");
    expect(updateQuery?.sql.toLowerCase()).not.toContain("telefono =");
  });

  it("moderatore_gruppo cerca di modificare nome ritorna 403 CAMPO_NON_PERMESSO", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [{ ...GRUPPO_BASE, id: 1 }],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { nome: "Nuovo nome" },
      account: creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Il ruolo moderatore_gruppo non può modificare il campo 'nome'",
      codice: "CAMPO_NON_PERMESSO",
    });
  });

  it("moderatore_gruppo modifica descrizione ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [{ ...GRUPPO_BASE, id: 1 }],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { descrizione: "Nuova descrizione" },
      account: creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("super_admin modifica stato ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [GRUPPO_BASE],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { stato: "sospeso" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { nome: "Nuovo" },
      account: null,
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  it("gruppo non trovato ritorna 404", async () => {
    const db = creaD1Mock({}); // defaultFirst null

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/999/modifica",
      params: { id: "999" },
      body: { nome: "Nuovo" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 404, {
      errore: "Gruppo non trovato",
      codice: "NON_TROVATO",
    });
  });

  it("ID non valido ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/abc/modifica",
      params: { id: "abc" },
      body: { nome: "Nuovo" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "ID gruppo non valido",
      codice: "ID_NON_VALIDO",
    });
  });

  it("provincia non abruzzese ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [GRUPPO_BASE],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { provincia: "MI" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).provincia).toBeDefined();
  });

  it("anno fondazione non valido ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [GRUPPO_BASE],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { anno_fondazione: 1700 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).anno_fondazione).toBeDefined();
  });

  it("social_json non JSON ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [GRUPPO_BASE],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { social_json: "non-json{" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).social_json).toBeDefined();
  });

  it("logo_chiave_r2 non in loghi/ ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [GRUPPO_BASE],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { logo_chiave_r2: "fotografie/2026/01/abc.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).logo_chiave_r2).toBeDefined();
  });

  it("sito_web non http(s) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [GRUPPO_BASE],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { sito_web: "ftp://esempio.it" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).sito_web).toBeDefined();
  });

  it("JSON invalido ritorna 400", async () => {
    const ctx = creaContextConBodyRaw("non json {");

    const risposta = await POST(ctx);

    await verificaRispostaJSON(risposta, 400, {
      errore: "Corpo della richiesta non valido",
      codice: "JSON_NON_VALIDO",
    });
  });

  it("body non oggetto (array) ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: ["array", "non", "oggetto"],
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Corpo della richiesta non valido",
      codice: "CORPO_NON_VALIDO",
    });
  });

  it("nessun campo da aggiornare ritorna 400 NESSUN_CAMPO", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [GRUPPO_BASE],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Nessun campo da aggiornare",
      codice: "NESSUN_CAMPO",
    });
  });

  it("verifica log moderazione inserito", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [GRUPPO_BASE],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { nome: "Nuovo nome" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);

    // Verifica che sia stato inserito il log moderazione
    const insertLog = queryLog.find(
      (q) => q.sql.toLowerCase().includes("insert into log_moderazione")
    );
    expect(insertLog).toBeDefined();
    expect(insertLog?.params).toContain("gruppo");
    expect(insertLog?.params).toContain(1);
  });

  // ----- Test aggiuntivi per coverage rami residui -----

  it("modifica tipo valida ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { tipo: "osservatorio" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica tipo non valida ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { tipo: "inventato" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
  });

  it("modifica anno_fondazione null ritorna 200 (azzera)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { anno_fondazione: null },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica anno_fondazione non valido ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { anno_fondazione: 1700 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
  });

  it("modifica provincia valida ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { provincia: "AQ" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica provincia non abruzzese ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { provincia: "MI" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
  });

  it("modifica indirizzo null ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { indirizzo: null },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica indirizzo troppo lungo ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { indirizzo: "a".repeat(301) },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica sito_web valido (https) ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { sito_web: "https://nuovo-sito.it" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica sito_web non http(s) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { sito_web: "ftp://esempio.it" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
  });

  it("modifica sito_web null ritorna 200 (cancella)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { sito_web: null },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica email valida ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { email: "nuova@example.it" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica email non valida ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { email: "non-una-email" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica email vuota ritorna 400 (obbligatoria)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { email: "  " },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica telefono valido ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { telefono: "+39 0862 123456" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica telefono non valido (lettere) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { telefono: "abc12345" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica telefono null ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { telefono: null },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica social_json valido (oggetto JSON) ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { social_json: JSON.stringify({ facebook: "https://fb.com/x" }) },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica social_json non JSON ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { social_json: "{ invalid json }" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica social_json array (non oggetto) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { social_json: "[1,2,3]" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica social_json null ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { social_json: null },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica descrizione valida ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { descrizione: "Nuova descrizione" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica descrizione troppo lunga ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { descrizione: "a".repeat(5001) },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica logo_chiave_r2 valido ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { logo_chiave_r2: "loghi/2026/01/abc-def.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica logo_chiave_r2 senza prefisso loghi/ ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { logo_chiave_r2: "fotografie/2026/01/abc.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica logo_chiave_r2 null ritorna 200 (cancella)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { logo_chiave_r2: null },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("super_admin modifica stato a 'approvato' ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [{ ...GRUPPO_BASE, stato: "in_attesa" }] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { stato: "approvato" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("non-super_admin modifica stato ritorna 403 CAMPO_NON_PERMESSO (campo stato non in allowlist moderatore)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { stato: "approvato" },
      account: creaAccountMock({ id: 1, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(403);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    // Il moderatore non può modificare il campo 'stato' (non in CAMPI_MODIFICABILI_MODERATORE)
    expect(corpo.codice).toBe("CAMPO_NON_PERMESSO");
  });

  it("modifica stato non valido ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { stato: "inventato" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica multipla (più campi insieme) ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: {
        nome: "Nuovo nome",
        descrizione: "Nuova descrizione",
        indirizzo: "Nuovo indirizzo",
      },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica con campo non riconosciuto viene ignorato", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { nome: "Nuovo nome", campo_inventato: "ignorato" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("errore DB durante SELECT gruppo ritorna 500 (non gestito, lancia)", async () => {
    const db = creaD1Mock({ errore: new Error("DB down") });
    // L'endpoint non gestisce l'errore della SELECT, quindi l'errore si propaga.
    // Verifichiamo che venga lanciato.
    await expect(
      eseguiAPIRoute(POST, {
        method: "POST",
        url: "https://test.local/api/gruppi/1/modifica",
        params: { id: "1" },
        body: { nome: "Nuovo nome" },
        account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
        env: creaEnvMock({ DB: db }),
      })
    ).rejects.toThrow();
  });

  it("moderatore_gruppo può modificare descrizione del proprio gruppo", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { descrizione: "Nuova descrizione dal moderatore" },
      account: creaAccountMock({ id: 5, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("moderatore_gruppo NON può modificare nome del proprio gruppo", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { nome: "Nuovo nome dal moderatore" },
      account: creaAccountMock({ id: 5, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(403);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CAMPO_NON_PERMESSO");
  });

  it("referente_principale può modificare il proprio gruppo (tutti i campi)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { nome: "Nuovo nome dal referente" },
      account: creaAccountMock({ id: 5, ruolo: "referente_principale", id_gruppo: 1 }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("moderatore_gruppo di altro gruppo non può modificare (403)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { descrizione: "Hack" },
      account: creaAccountMock({ id: 5, ruolo: "moderatore_gruppo", id_gruppo: 999 }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(403);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("PERMESSI_INSUFFICIENTI");
  });

  it("referente_principale tenta di modificare stato ritorna 403 PERMESSI_INSUFFICIENTI (raggiunge branch specifico)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { stato: "approvato" },
      account: creaAccountMock({ id: 5, ruolo: "referente_principale", id_gruppo: 1 }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(403);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("PERMESSI_INSUFFICIENTI");
  });

  it("errore DB durante UPDATE gruppi ritorna 500 ERRORE_DATABASE", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      erroriPerPattern: [
        { pattern: "update gruppi", errore: new Error("DB error on UPDATE") },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { nome: "Nuovo nome" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(500);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("ERRORE_DATABASE");
  });

  it("errore in inserisciLogModerazione non blocca la risposta (catch silenzioso)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      erroriPerPattern: [
        { pattern: "insert into log_moderazione", errore: new Error("DB error on log") },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { nome: "Nuovo nome" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ok).toBe(true);
  });

  it("super_admin modifica stato a 'sospeso' ritorna 200 (azione 'gruppo_sospeso')", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { stato: "sospeso" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
    // Verifica che il log usi "gruppo_sospeso" (azione specifica di moderazione)
    const insertLog = queryLog.find((q) => q.sql.toLowerCase().includes("insert into log_moderazione"));
    expect(insertLog).toBeDefined();
    expect(insertLog?.params).toContain("gruppo_sospeso");
  });

  it("modifica social_json troppo lungo (> 2000 char) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { social_json: "a".repeat(2001) },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).social_json).toBeDefined();
  });

  it("modifica descrizione vuota ritorna 200 (cancella)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { descrizione: "" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica logo_chiave_r2 con formato non valido (estensione .txt) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { logo_chiave_r2: "loghi/2026/01/abc.txt" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).logo_chiave_r2).toBeDefined();
  });

  it("modifica logo_chiave_r2 con formato non valido (caratteri speciali) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { logo_chiave_r2: "loghi/2026/01/ab c.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica social_json non stringa (numero) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { social_json: 123 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).social_json).toBeDefined();
  });

  it("modifica anno_fondazione con valore valido (2000) ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { anno_fondazione: 2000 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica anno_fondazione come stringa numerica valida ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { anno_fondazione: "2000" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica anno_fondazione come stringa vuota ritorna 200 (azzera)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { anno_fondazione: "" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica comune valido ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { comune: "Sulmona" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(200);
  });

  it("modifica comune troppo lungo ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { comune: "a".repeat(101) },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).comune).toBeDefined();
  });

  it("modifica comune non stringa (numero) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { comune: 123 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).comune).toBeDefined();
  });

  it("modifica nome troppo lungo ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { nome: "a".repeat(201) },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica nome non stringa (numero) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { nome: 123 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica tipo non stringa ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { tipo: 123 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica provincia non stringa ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { provincia: 123 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica email non stringa ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { email: 123 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica telefono non stringa ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { telefono: 123 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica sito_web non stringa ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { sito_web: 123 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica descrizione non stringa ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { descrizione: 123 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica logo_chiave_r2 non stringa ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { logo_chiave_r2: 123 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica sito_web con URL non parseable (catch URL constructor) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { sito_web: "ht!tp://invalid url with spaces" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).sito_web).toBeDefined();
  });

  it("runtime non disponibile ritorna 503", async () => {
    const context = {
      request: new Request("https://test.local/api/gruppi/1/modifica", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ nome: "test" }),
      }),
      cookies: { get: () => null, getAll: () => [], set: () => {}, delete: () => {}, has: () => false },
      url: new URL("https://test.local/api/gruppi/1/modifica"),
      params: { id: "1" },
      locals: { runtime: undefined as unknown, account: creaAccountMock({ id: 1, ruolo: "super_admin" }) },
      site: new URL("https://test.local"),
      generator: "vitest",
      props: {},
      redirect: (p: string, s?: number) => new Response(null, { status: s ?? 302, headers: { Location: p } }),
      response: new Response(),
    } as unknown as APIContext;
    const risposta = await POST(context);
    expect(risposta.status).toBe(503);
  });

  it("ID non valido (undefined) ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/undefined/modifica",
      params: { id: undefined },
      body: { nome: "test" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("ID_NON_VALIDO");
  });

  it("ID non valido (stringa vuota) ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi//modifica",
      params: { id: "" },
      body: { nome: "test" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(400);
  });

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { nome: "test" },
      account: null,
      env: creaEnvMock(),
    });
    expect(risposta.status).toBe(401);
  });

  it("body non oggetto (array) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: ["array"],
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CORPO_NON_VALIDO");
  });

  it("body non oggetto (stringa) ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: "stringa",
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("body JSON non valido ritorna 400", async () => {
    const context = {
      request: new Request("https://test.local/api/gruppi/1/modifica", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{ invalid json",
      }),
      cookies: { get: () => null, getAll: () => [], set: () => {}, delete: () => {}, has: () => false },
      url: new URL("https://test.local/api/gruppi/1/modifica"),
      params: { id: "1" },
      locals: { runtime: { env: creaEnvMock() }, account: creaAccountMock({ id: 1, ruolo: "super_admin" }) },
      site: new URL("https://test.local"),
      generator: "vitest",
      props: {},
      redirect: (p: string, s?: number) => new Response(null, { status: s ?? 302, headers: { Location: p } }),
      response: new Response(),
    } as unknown as APIContext;
    const risposta = await POST(context);
    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("JSON_NON_VALIDO");
  });

  it("modifica email troppo lunga (> 254) ritorna 400 (early return in validaEmail)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { email: `${"a".repeat(250)}@x.it` },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica telefono troppo lungo (> 30) ritorna 400 (early return in validaTelefono)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { telefono: "1".repeat(31) },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica logo_chiave_r2 troppo lungo (> 300) ritorna 400 (early return in validaChiaveR2)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { logo_chiave_r2: `loghi/2026/01/${"a".repeat(290)}.webp` },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("modifica sito_web troppo lungo (> 500) ritorna 400 (early return in validaUrlHttps)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
    });
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { sito_web: `https://${"a".repeat(500)}.it` },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });
    expect(risposta.status).toBe(400);
  });

  it("super_admin modifica stato a 'rifiutato' ritorna 200 (azione 'gruppo_rifiutato')", async () => {
    // Cover branch: stato === "rifiutato" (line 446-447)
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { stato: "rifiutato" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const insertLog = queryLog.find(
      (q) => q.sql.toLowerCase().includes("insert into log_moderazione")
    );
    expect(insertLog?.params).toContain("gruppo_rifiutato");
  });

  it("super_admin modifica stato a 'in_attesa' ritorna 200 (azione 'gruppo_riaperto')", async () => {
    // Cover branch: stato === "in_attesa" (lines 448-450)
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [{ ...GRUPPO_BASE, stato: "sospeso" }] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { stato: "in_attesa" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const insertLog = queryLog.find(
      (q) => q.sql.toLowerCase().includes("insert into log_moderazione")
    );
    expect(insertLog?.params).toContain("gruppo_riaperto");
  });

  it("modifica logo_chiave_r2 non posseduto dall'utente ritorna 403 OWNERSHIP_LOGO", async () => {
    // Cover branch: !possiede → 403 OWNERSHIP_LOGO (lines 384-390)
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
        // verificaOwnershipChiave: SELECT FROM media_uploads WHERE chiave_r2 = ? AND id_uploader = ?
        // → ritorna [] (nessuna riga, l'utente non possiede il logo)
        { pattern: "from media_uploads", risultato: [] },
      ],
      defaultFirst: null,
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { logo_chiave_r2: "loghi/2026/01/altro.webp" },
      account: creaAccountMock({ id: 5, ruolo: "referente_principale", id_gruppo: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.errore).toBe("Non sei il proprietario del logo fornito");
    expect(corpo.codice).toBe("OWNERSHIP_LOGO");
    const errori = corpo.errori_campi as Record<string, unknown>;
    expect(errori.logo_chiave_r2).toContain("Carica nuovamente");
  });

  it("modifica logo_chiave_r2 già usato da altro gruppo ritorna 409 LOGO_GIA_IN_USO (pre-check)", async () => {
    // Cover branch: giaUsato truthy → 409 LOGO_GIA_IN_USO (lines 401-407)
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
        // verificaOwnershipChiave: l'utente possiede il logo
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
        // Pre-check giaUsato: SELECT 1 FROM gruppi WHERE logo_chiave_r2 = ? AND id != ?
        // → ritorna riga (logo già usato da altro gruppo)
        { pattern: "from gruppi where logo_chiave_r2", risultato: [{ "1": 1 }] },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { logo_chiave_r2: "loghi/2026/01/abc-def.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 409, {
      codice: "LOGO_GIA_IN_USO",
    });
  });

  it("race condition su UNIQUE constraint in aggiornaGruppo ritorna 409 LOGO_GIA_IN_USO", async () => {
    // Cover branch: catch con codice 2067 + messaggio UNIQUE → 409 (lines 418-426)
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
        // Pre-check giaUsato: ritorna null (nessun altro gruppo usa il logo)
        { pattern: "from gruppi where logo_chiave_r2", risultato: [] },
      ],
      erroriPerPattern: [
        {
          pattern: "update gruppi",
          errore: Object.assign(new Error("UNIQUE constraint failed: gruppi.logo_chiave_r2"), { code: 2067 }),
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { logo_chiave_r2: "loghi/2026/01/abc-def.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 409, {
      codice: "LOGO_GIA_IN_USO",
    });
  });

  it("errore non-Error con UNIQUE in String in aggiornaGruppo ritorna 409 LOGO_GIA_IN_USO", async () => {
    // Cover branch: errore non-Error → String(errore) include "UNIQUE" (line 419)
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
        { pattern: "from gruppi where logo_chiave_r2", risultato: [] },
      ],
      erroriPerPattern: [
        {
          pattern: "update gruppi",
          errore: "UNIQUE constraint failed: gruppi.logo_chiave_r2",
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/gruppi/1/modifica",
      params: { id: "1" },
      body: { logo_chiave_r2: "loghi/2026/01/abc-def.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 409, {
      codice: "LOGO_GIA_IN_USO",
    });
  });
});
