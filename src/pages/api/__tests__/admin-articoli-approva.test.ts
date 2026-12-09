/*
  Test di integrazione per POST /api/admin/articoli/[id]/approva
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { APIContext } from "astro";
import { POST } from "@/pages/api/admin/articoli/[id]/approva";
import * as emailMod from "@/lib/email";
import {
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
} from "@/__tests__/helpers";

const ARTICOLO_BASE = {
  id: 1,
  titolo: "Articolo test",
  corpo: "Corpo test",
  id_gruppo: 1,
  id_autore: 5,
  stato_moderazione: "in_attesa",
  pubblicato_il: null,
  creato_il: "2026-01-01T00:00:00Z",
  aggiornato_il: "2026-01-01T00:00:00Z",
};

describe("POST /api/admin/articoli/[id]/approva", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "email-id" }), { status: 200 })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("approvazione articolo in_attesa ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [ARTICOLO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Autore", cognome: "Test", email: "autore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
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

  it("articolo non trovato ritorna 404", async () => {
    const db = creaD1Mock({}); // defaultFirst null

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/999/approva",
      params: { id: "999" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 404, {
      errore: "Articolo non trovato",
      codice: "NON_TROVATO",
    });
  });

  it("articolo già approvato ritorna 409", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [{ ...ARTICOLO_BASE, stato_moderazione: "approvato" }],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(409);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("STATO_NON_VALIDO");
  });

  it("moderatore_gruppo di altro gruppo ritorna 403", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [{ ...ARTICOLO_BASE, id_gruppo: 1 }],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: 99 }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Non puoi moderare articoli di altri gruppi",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("moderatore_gruppo del gruppo giusto ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [{ ...ARTICOLO_BASE, id_gruppo: 1 }],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Autore", cognome: "Test", email: "autore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("super_admin ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [ARTICOLO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Autore", cognome: "Test", email: "autore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("referente_principale del gruppo giusto ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [{ ...ARTICOLO_BASE, id_gruppo: 1 }],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Autore", cognome: "Test", email: "autore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 2, ruolo: "referente_principale", id_gruppo: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("referente_principale di altro gruppo ritorna 403", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [{ ...ARTICOLO_BASE, id_gruppo: 1 }],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 2, ruolo: "referente_principale", id_gruppo: 99 }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Non puoi moderare articoli di altri gruppi",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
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
      url: "https://test.local/api/admin/articoli/abc/approva",
      params: { id: "abc" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "ID articolo non valido",
      codice: "ID_NON_VALIDO",
    });
  });

  it("verifica invio email all'autore", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "email-id-123" }), { status: 200 })
    );

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [ARTICOLO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Autore", cognome: "Test", email: "autore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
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
          pattern: "from articoli where id",
          risultato: [ARTICOLO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Autore", cognome: "Test", email: "autore@example.it" },
          ],
        },
      ],
      // defaultRun con changes=0: l'UPDATE atomico ritorna false
      defaultRun: { success: true, meta: { changes: 0 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(409);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("STATO_NON_VALIDO");
    expect(corpo.errore).toContain("già moderato");
  });

  it("runtime non disponibile ritorna 503 RUNTIME_NON_DISPONIBILE", async () => {
    // Cover branch: !env (lines 39-40)
    const ctx = creaAPIContext({
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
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
    // Cover branch: nota = corpo["nota"].trim(); (line 52)
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [ARTICOLO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Autore", cognome: "Test", email: "autore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: { nota: "  Ottimo articolo  " }, // nota con spazi da trimmare
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    // Verifica che la nota trimmata sia passata alla INSERT INTO log_moderazione
    const insertLog = queryLog.find(
      (q) => q.sql.toLowerCase().includes("insert into log_moderazione")
    );
    expect(insertLog).toBeDefined();
    expect(insertLog?.params).toContain("Ottimo articolo");
  });

  it("body JSON invalido: nota opzionale, ritorna 200", async () => {
    // Cover branch: catch in request.json() (line 54)
    const env = creaEnvMock({
      DB: creaD1Mock({
        rispostePerPattern: [
          {
            pattern: "from articoli where id",
            risultato: [ARTICOLO_BASE],
          },
          {
            pattern: "from account where id",
            risultato: [
              { id: 5, nome: "Autore", cognome: "Test", email: "autore@example.it" },
            ],
          },
        ],
        defaultRun: { success: true, meta: { changes: 1 } },
      }),
    });
    const request = new Request("https://test.local/api/admin/articoli/1/approva", {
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

  it("nota vuota (stringa vuota) non viene registrata", async () => {
    // Cover branch: false branch di if (typeof corpo["nota"] === "string" && corpo["nota"].trim())
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [ARTICOLO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Autore", cognome: "Test", email: "autore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: { nota: "   " }, // solo spazi → trim restituisce ""
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("errore in approvaArticoloAtomico ritorna 500 ERRORE_DATABASE", async () => {
    // Cover branch: catch on atomico (lines 94-96)
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [ARTICOLO_BASE],
        },
      ],
      erroriPerPattern: [
        { pattern: "update articoli", errore: new Error("DB locked") },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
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
      "Errore aggiornamento articolo:",
      expect.any(Error)
    );
  });

  it("errore in inserisciLogModerazione è best-effort (200)", async () => {
    // Cover branch: catch on inserisciLogModerazione fire-and-forget (line 104)
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [ARTICOLO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Autore", cognome: "Test", email: "autore@example.it" },
          ],
        },
      ],
      erroriPerPattern: [
        { pattern: "insert into log_moderazione", errore: new Error("DB write error") },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 200, { ok: true });
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore log moderazione:",
      expect.any(Error)
    );
  });

  it("errore in inviaEmail è fire-and-forget (200)", async () => {
    // Cover branch: catch on inviaEmail fire-and-forget (line 114)
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(emailMod, "inviaEmail").mockRejectedValue(new Error("Errore fetch verso Resend"));

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [ARTICOLO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Autore", cognome: "Test", email: "autore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 200, { ok: true });

    await vi.waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        "Errore email approvazione articolo:",
        expect.any(Error)
      );
    });
  });

  it("autore non trovato: nessuna email inviata (200)", async () => {
    // Cover branch: !autore (line 107 false branch)
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [ARTICOLO_BASE],
        },
        // from account where id non matcha → defaultFirst null → autore = null
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("ID non valido (NaN) ritorna 400 - branch idRaw falsy", async () => {
    // Cover branch: idRaw falsy (line 43)
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli//approva",
      params: { id: undefined },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "ID articolo non valido",
      codice: "ID_NON_VALIDO",
    });
  });

  it("ruolo non valido ritorna 403 PERMESSI_INSUFFICIENTI", async () => {
    const accountMock = creaAccountMock({ id: 1 });
    (accountMock as { ruolo: string }).ruolo = "ruolo_inesistente";

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: {},
      account: accountMock,
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Permessi insufficienti",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("nota oltre 1000 caratteri ritorna 400 NOTA_TROPPO_LUNGA", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: { nota: "a".repeat(1001) },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      codice: "NOTA_TROPPO_LUNGA",
    });
  });

  it("auto-approvazione (moderatore autore) ritorna 403 AUTO_APPROVAZIONE_NON_PERMESSA", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [{ ...ARTICOLO_BASE, id_gruppo: 1, id_autore: 7 }],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/articoli/1/approva",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 7, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 403, {
      codice: "AUTO_APPROVAZIONE_NON_PERMESSA",
    });
  });
});
