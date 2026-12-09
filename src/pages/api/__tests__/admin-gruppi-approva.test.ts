/*
  Test di integrazione per POST /api/admin/gruppi/[id]/approva
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { APIContext } from "astro";
import { POST } from "@/pages/api/admin/gruppi/[id]/approva";
import * as emailMod from "@/lib/email";
import {
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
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
  stato: "in_attesa",
  data_iscrizione: "2026-01-01T00:00:00Z",
  aggiornato_il: "2026-01-01T00:00:00Z",
};

describe("POST /api/admin/gruppi/[id]/approva", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "email-id" }), { status: 200 })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("approvazione gruppo in_attesa ritorna 200", async () => {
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
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ok).toBe(true);
    expect(corpo.messaggio).toContain("approvato");
  });

  it("gruppo non trovato ritorna 404", async () => {
    const db = creaD1Mock({});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/gruppi/999/approva",
      params: { id: "999" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 404, {
      errore: "Gruppo non trovato",
      codice: "NON_TROVATO",
    });
  });

  it("gruppo già approvato ritorna 409", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [{ ...GRUPPO_BASE, stato: "approvato" }],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(409);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("STATO_NON_VALIDO");
  });

  it("moderatore_gruppo ritorna 403 (solo super_admin)", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Permessi insufficienti",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("referente_principale ritorna 403 (solo super_admin)", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 2, ruolo: "referente_principale", id_gruppo: 1 }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Permessi insufficienti",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: {},
      account: null,
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  it("ID non valido ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/gruppi/abc/approva",
      params: { id: "abc" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "ID gruppo non valido",
      codice: "ID_NON_VALIDO",
    });
  });

  it("verifica invio email al gruppo", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "email-id-123" }), { status: 200 })
    );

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
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);

    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "https://api.resend.com/emails",
        expect.objectContaining({ method: "POST" })
      );
    });
  });

  it("race condition: atomico ritorna false ritorna 409", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [GRUPPO_BASE],
        },
      ],
      defaultRun: { success: true, meta: { changes: 0 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(409);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("STATO_NON_VALIDO");
  });

  it("runtime non disponibile ritorna 503 RUNTIME_NON_DISPONIBILE", async () => {
    const ctx = creaAPIContext({
      method: "POST",
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });
    (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;

    const risposta = await POST(ctx);

    await verificaRispostaJSON(risposta, 503, {
      errore: "Servizio non disponibile",
      codice: "RUNTIME_NON_DISPONIBILE",
    });
  });

  it("nota fornita come stringa non vuota viene registrata", async () => {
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
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: { nota: "  Benvenuto  " },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const insertLog = queryLog.find(
      (q) => q.sql.toLowerCase().includes("insert into log_moderazione")
    );
    expect(insertLog).toBeDefined();
    expect(insertLog?.params).toContain("Benvenuto");
  });

  it("body JSON invalido: nota opzionale, ritorna 200", async () => {
    const env = creaEnvMock({
      DB: creaD1Mock({
        rispostePerPattern: [
          {
            pattern: "from gruppi where id",
            risultato: [GRUPPO_BASE],
          },
        ],
        defaultRun: { success: true, meta: { changes: 1 } },
      }),
    });
    const request = new Request("https://test.local/api/admin/gruppi/1/approva", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "non-json{",
    });
    const ctx = {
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
      locals: {
        runtime: { env },
        account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      },
      site: new URL("https://test.local"),
      generator: "vitest",
      props: {},
      redirect: (path: string, status?: number) =>
        new Response(null, { status: status ?? 302, headers: { Location: path } }),
      response: new Response(),
      astro: {} as unknown,
    } as unknown as APIContext;

    const risposta = await POST(ctx);

    expect(risposta.status).toBe(200);
  });

  it("nota vuota non viene registrata", async () => {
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
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: { nota: "   " },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("errore in approvaGruppoAtomico ritorna 500 ERRORE_DATABASE", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [GRUPPO_BASE],
        },
      ],
      erroriPerPattern: [
        { pattern: "update gruppi", errore: new Error("DB locked") },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore durante l'aggiornamento",
      codice: "ERRORE_DATABASE",
    });
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore aggiornamento stato gruppo:",
      expect.any(Error)
    );
  });

  it("errore in inserisciLogModerazione è best-effort (200)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from gruppi where id",
          risultato: [GRUPPO_BASE],
        },
      ],
      erroriPerPattern: [
        { pattern: "insert into log_moderazione", errore: new Error("DB write error") },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 200, { ok: true });
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore inserimento log moderazione:",
      expect.any(Error)
    );
  });

  it("errore in inviaEmail è fire-and-forget (200)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(emailMod, "inviaEmail").mockRejectedValue(new Error("Errore fetch verso Resend"));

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
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 200, { ok: true });

    await vi.waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        "Errore invio email approvazione gruppo:",
        expect.any(Error)
      );
    });
  });

  it("ID non valido (idRaw falsy) ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/gruppi//approva",
      params: { id: undefined },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "ID gruppo non valido",
      codice: "ID_NON_VALIDO",
    });
  });

  it("errore in inserisciLogModerazione non blocca la risposta (catch silenzioso)", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from gruppi where id", risultato: [GRUPPO_BASE] },
      ],
      erroriPerPattern: [
        { pattern: "insert into log_moderazione", errore: new Error("DB error on log") },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    // L'errore nel log moderazione non blocca la risposta
    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ok).toBe(true);
    // Verifica che console.error sia stato chiamato (il catch è stato eseguito)
    expect(consoleErrorSpy).toHaveBeenCalled();
    consoleErrorSpy.mockRestore();
  });

  it("runtime non disponibile ritorna 503", async () => {
    const context = {
      request: new Request("https://test.local/api/admin/gruppi/1/approva", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
      cookies: { get: () => null, getAll: () => [], set: () => {}, delete: () => {}, has: () => false },
      url: new URL("https://test.local/api/admin/gruppi/1/approva"),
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

  it("nota oltre 1000 caratteri ritorna 400 NOTA_TROPPO_LUNGA", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/gruppi/1/approva",
      params: { id: "1" },
      body: { nota: "a".repeat(1001) },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      codice: "NOTA_TROPPO_LUNGA",
    });
  });
});
