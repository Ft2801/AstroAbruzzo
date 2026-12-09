/*
  Test di integrazione per PATCH /api/admin/account/[id]
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { APIContext } from "astro";
import { PATCH } from "@/pages/api/admin/account/[id]";
import * as emailMod from "@/lib/email";
import {
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
} from "@/__tests__/helpers";

describe("PATCH /api/admin/account/[id]", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "email-id" }), { status: 200 })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("aggiornamento ruolo ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "moderatore_gruppo",
              id_gruppo: 1,
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "referente_principale" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ok).toBe(true);
  });

  it("aggiornamento stato a disattivato ritorna 200 + elimina sessioni + log moderazione", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "moderatore_gruppo",
              id_gruppo: 1,
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { stato: "disattivato" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);

    // Verifica che sia stata eseguita DELETE FROM sessioni WHERE id_account = ?
    const deleteSessioni = queryLog.find(
      (q) => q.sql.toLowerCase().includes("delete from sessioni") &&
              q.sql.toLowerCase().includes("id_account")
    );
    expect(deleteSessioni).toBeDefined();
    expect(deleteSessioni?.params[0]).toBe(2);

    // Verifica che sia stato inserito il log di moderazione (account_disattivato)
    const insertLog = queryLog.find(
      (q) => q.sql.toLowerCase().includes("insert into log_moderazione")
    );
    expect(insertLog).toBeDefined();
    expect(insertLog?.params).toContain("account_disattivato");
  });

  it("super_admin cerca di disattivare sé stesso ritorna 400 AUTOMODIFICA_NON_PERMESSA", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 1,
              nome: "Mario",
              cognome: "Rossi",
              email: "mario@example.it",
              ruolo: "super_admin",
              id_gruppo: null,
              stato: "attivo",
            },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/1",
      params: { id: "1" },
      body: { stato: "disattivato" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Non puoi disattivare o declassare il tuo stesso account super_admin",
      codice: "AUTOMODIFICA_NON_PERMESSA",
    });
  });

  it("super_admin cerca di declassare sé stesso a moderatore_gruppo ritorna 400 AUTOMODIFICA_NON_PERMESSA", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 1,
              nome: "Mario",
              cognome: "Rossi",
              email: "mario@example.it",
              ruolo: "super_admin",
              id_gruppo: null,
              stato: "attivo",
            },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/1",
      params: { id: "1" },
      body: { ruolo: "moderatore_gruppo", id_gruppo: 2 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Non puoi disattivare o declassare il tuo stesso account super_admin",
      codice: "AUTOMODIFICA_NON_PERMESSA",
    });
  });

  it("account target non trovato ritorna 404", async () => {
    const db = creaD1Mock({}); // defaultFirst null

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/999",
      params: { id: "999" },
      body: { ruolo: "moderatore_gruppo" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 404, {
      errore: "Account non trovato",
      codice: "NON_TROVATO",
    });
  });

  it("ID non valido ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/abc",
      params: { id: "abc" },
      body: { ruolo: "moderatore_gruppo" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "ID account non valido",
      codice: "ID_NON_VALIDO",
    });
  });

  it("ID mancante (params.id undefined) ritorna 400 ID_NON_VALIDO", async () => {
    // Cover branch: idRaw falsy → NaN (line 69 false branch)
    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/",
      params: { id: undefined },
      body: { ruolo: "moderatore_gruppo" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "ID account non valido",
      codice: "ID_NON_VALIDO",
    });
  });

  it("stato non valido ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { stato: "stato_inventato" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Stato non valido",
      codice: "STATO_NON_VALIDO",
    });
  });

  it("ruolo non valido ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "ruolo_inventato" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Ruolo non valido",
      codice: "RUOLO_NON_VALIDO",
    });
  });

  it("id_gruppo non valido ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { id_gruppo: -5 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "ID gruppo non valido",
      codice: "ID_GRUPPO_NON_VALIDO",
    });
  });

  it("gruppo non trovato ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              stato: "attivo",
            },
          ],
        },
        // Gruppo non trovato (defaultFirst null)
      ],
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { id_gruppo: 999 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Gruppo non trovato",
      codice: "GRUPPO_NON_TROVATO",
    });
  });

  it("gruppo non approvato ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [{ id: 2, stato: "attivo" }],
        },
        {
          pattern: "from gruppi where id",
          risultato: [{ id: 1, stato: "in_attesa" }],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { id_gruppo: 1 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Non è possibile assegnare un account a un gruppo non approvato",
      codice: "GRUPPO_NON_APPROVATO",
    });
  });

  it("nessun campo da aggiornare ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Nessun campo da aggiornare",
      codice: "NESSUN_CAMPO",
    });
  });

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "moderatore_gruppo" },
      account: null,
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  it("non super_admin ritorna 403", async () => {
    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "moderatore_gruppo" },
      account: creaAccountMock({ id: 1, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Permessi insufficienti",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("riattivazione account ritorna 200 + log moderazione riattivato", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "moderatore_gruppo",
              id_gruppo: 1,
              stato: "disattivato",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { stato: "attivo" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);

    // Verifica che sia stato inserito il log account_riattivato
    const insertLog = queryLog.find(
      (q) => q.sql.toLowerCase().includes("insert into log_moderazione")
    );
    expect(insertLog).toBeDefined();
    expect(insertLog?.params).toContain("account_riattivato");
  });

  it("verifica invio email notifica all'utente modificato", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "email-id-123" }), { status: 200 })
    );

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "moderatore_gruppo",
              id_gruppo: 1,
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "referente_principale" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);

    // Attendi che la fetch venga chiamata
    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "https://api.resend.com/emails",
        expect.objectContaining({ method: "POST" })
      );
    });
  });

  it("runtime non disponibile ritorna 503 RUNTIME_NON_DISPONIBILE", async () => {
    // Cover branch: !env (line 65)
    const ctx = creaAPIContext({
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "moderatore_gruppo" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });
    (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;

    const risposta = await PATCH(ctx);

    await verificaRispostaJSON(risposta, 503, {
      errore: "Servizio non disponibile",
      codice: "RUNTIME_NON_DISPONIBILE",
    });
  });

  it("JSON invalido ritorna 400 JSON_NON_VALIDO", async () => {
    // Cover branch: catch in request.json()
    const env = creaEnvMock();
    const request = new Request("https://test.local/api/admin/account/2", {
      method: "PATCH",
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
      params: { id: "2" },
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

    const risposta = await PATCH(ctx);

    await verificaRispostaJSON(risposta, 400, {
      errore: "Corpo della richiesta non valido",
      codice: "JSON_NON_VALIDO",
    });
  });

  it("body JSON non oggetto ritorna 400 CORPO_NON_VALIDO", async () => {
    // Cover branch: corpo non oggetto (dopo JSON parse)
    const env = creaEnvMock();
    const request = new Request("https://test.local/api/admin/account/2", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify("non-oggetto"),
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
      params: { id: "2" },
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

    const risposta = await PATCH(ctx);

    await verificaRispostaJSON(risposta, 400, {
      errore: "Corpo della richiesta non valido",
      codice: "CORPO_NON_VALIDO",
    });
  });

  it("errore DB in aggiornaAccount ritorna 500 ERRORE_DATABASE", async () => {
    // Cover branch: catch su aggiornaAccount (line 170-172)
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "moderatore_gruppo",
              id_gruppo: 1,
              stato: "attivo",
            },
          ],
        },
      ],
      erroriPerPattern: [
        { pattern: "update account set", errore: new Error("DB locked") },
      ],
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "referente_principale" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore durante l'aggiornamento",
      codice: "ERRORE_DATABASE",
    });
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore aggiornamento account:",
      expect.any(Error)
    );
  });

  it("disattivazione con errore in eliminaSessioniAccount è best-effort (200)", async () => {
    // Cover branch: catch su eliminaSessioniAccount quando disattivato (line 177)
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "moderatore_gruppo",
              id_gruppo: 1,
              stato: "attivo",
            },
          ],
        },
      ],
      erroriPerPattern: [
        { pattern: "delete from sessioni", errore: new Error("DB locked") },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { stato: "disattivato" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 200, { ok: true });
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore eliminazione sessioni account disattivato:",
      expect.any(Error)
    );
  });

  it("disattivazione con errore in inserisciLogModerazione è best-effort (200)", async () => {
    // Cover branch: catch su inserisciLogModerazione quando disattivato (line 187)
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "moderatore_gruppo",
              id_gruppo: 1,
              stato: "attivo",
            },
          ],
        },
      ],
      erroriPerPattern: [
        { pattern: "insert into log_moderazione", errore: new Error("DB write error") },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { stato: "disattivato" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 200, { ok: true });
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore inserimento log moderazione:",
      expect.any(Error)
    );
  });

  it("riattivazione con errore in inserisciLogModerazione è best-effort (200)", async () => {
    // Cover branch: catch su inserisciLogModerazione quando riattivato (line 198)
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "moderatore_gruppo",
              id_gruppo: 1,
              stato: "disattivato",
            },
          ],
        },
      ],
      erroriPerPattern: [
        { pattern: "insert into log_moderazione", errore: new Error("DB write error") },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { stato: "attivo" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 200, { ok: true });
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore inserimento log moderazione:",
      expect.any(Error)
    );
  });

  it("errore in trovaAccountPubblicoPerId dopo update è best-effort (200, no email)", async () => {
    // Cover branch: catch su trovaAccountPubblicoPerId dopo update (line 204)
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "moderatore_gruppo",
              id_gruppo: 1,
              stato: "attivo",
            },
          ],
        },
      ],
      // Fai fallire SELECT account (anche se la prima andrà a buon fine per il pattern match)
      // In realtà, poiché il pattern matcha, la prima SELECT restituisce l'account;
      // per far fallire la seconda SELECT (dopo update), dobbiamo usare un mock custom.
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    // Spy su trovaAccountPubblicoPerId per far fallire la SECONDA chiamata
    // (non la prima, che serve per verificare l'esistenza dell'account)
    const accountDb = await import("@/lib/db/account");
    const originalTrovaAccountPubblicoPerId = accountDb.trovaAccountPubblicoPerId;
    let callCount = 0;
    vi.spyOn(accountDb, "trovaAccountPubblicoPerId").mockImplementation(async (db, id) => {
      callCount++;
      if (callCount === 1) {
        return originalTrovaAccountPubblicoPerId(db, id);
      }
      // Seconda chiamata: lancia errore per testare il catch (line 204)
      throw new Error("DB connection lost");
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "referente_principale" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    // L'errore è best-effort: ritorna 200 comunque, ma l'email non viene inviata
    await verificaRispostaJSON(risposta, 200, { ok: true });
  });

  it("errore invio email notifica è fire-and-forget (200)", async () => {
    // Cover branch: catch su inviaEmail (line 217)
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(emailMod, "inviaEmail").mockRejectedValue(new Error("Errore fetch verso Resend"));

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "moderatore_gruppo",
              id_gruppo: 1,
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "referente_principale" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    // L'email è fire-and-forget: ritorna 200
    await verificaRispostaJSON(risposta, 200, { ok: true });

    // Attendi che il catch venga eseguito
    await vi.waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        "Errore invio email modifica account:",
        expect.any(Error)
      );
    });
  });

  it("id_gruppo null ritorna 200 (rimuove il gruppo da un super_admin)", async () => {
    // Cover branch: id_gruppo === null (line 108)
    // Per un super_admin, id_gruppo = null è ammissibile.
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "super_admin",
              id_gruppo: null,
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { id_gruppo: null },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 200, { ok: true });
  });

  it("id_gruppo undefined (preservato) ritorna 200 (su super_admin)", async () => {
    // Cover branch: id_gruppo === undefined (line 107)
    // Nota: JSON.stringify rimuove undefined, quindi usiamo una request custom
    // che ritorna un oggetto con id_gruppo === undefined dal .json()
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "super_admin",
              id_gruppo: null,
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const env = creaEnvMock({ DB: db });
    const request = new Request("https://test.local/api/admin/account/2", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id_gruppo: null }), // body fittizio, verrà ignorato
    });
    // Sovrascrivi .json() per restituire un oggetto con id_gruppo === undefined
    Object.defineProperty(request, "json", {
      value: async () => ({ id_gruppo: undefined }),
      configurable: true,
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
      params: { id: "2" },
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

    const risposta = await PATCH(ctx);

    await verificaRispostaJSON(risposta, 200, { ok: true });
  });

  it("id_gruppo null su moderatore_gruppo ritorna 400 GRUPPO_RICHIESTO", async () => {
    // Coerenza ruolo-gruppo: un moderatore_gruppo non può restare senza gruppo.
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "moderatore_gruppo",
              id_gruppo: 1,
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { id_gruppo: null },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 400, { codice: "GRUPPO_RICHIESTO" });
  });

  it("cambio ruolo a super_admin con id_gruppo specificato ritorna 400 GRUPPO_NON_COMPATIBILE", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "moderatore_gruppo",
              id_gruppo: 1,
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "super_admin", id_gruppo: 1 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 400, { codice: "GRUPPO_NON_COMPATIBILE" });
  });

  it("cambio ruolo a moderatore_gruppo senza id_gruppo ritorna 400 GRUPPO_RICHIESTO", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "super_admin",
              id_gruppo: null,
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "moderatore_gruppo" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 400, { codice: "GRUPPO_RICHIESTO" });
  });

  it("cambio ruolo a super_admin forza id_gruppo a null", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "moderatore_gruppo",
              id_gruppo: 1,
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "super_admin" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const updateQueries = queryLog.filter((q) => q.sql.toLowerCase().includes("update account"));
    expect(updateQueries.length).toBeGreaterThan(0);
    // L'UPDATE deve includere id_gruppo = NULL tra i parametri
    expect(updateQueries[0]?.params).toContain(null);
  });

  it("cambio ruolo a moderatore_gruppo con id_gruppo specificato ritorna 200", async () => {
    // Cover branch: true branch di `aggiornamento.id_gruppo !== undefined` (line 161)
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "super_admin",
              id_gruppo: null,
              stato: "attivo",
            },
          ],
        },
        {
          pattern: "count(*)",
          risultato: [{ n: 1 }],
        },
        {
          pattern: "from gruppi where id",
          risultato: [
            { id: 1, nome: "Gruppo", stato: "approvato" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "moderatore_gruppo", id_gruppo: 1 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("cambio ruolo a moderatore_gruppo senza id_gruppo, account ha già gruppo → 200", async () => {
    // Cover branch: false branch di `aggiornamento.id_gruppo !== undefined`
    // con accountTarget.id_gruppo non null (line 163 - false branch con valore non null)
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "referente_principale",
              id_gruppo: 1,
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { ruolo: "moderatore_gruppo" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("id_gruppo non null su super_admin (senza cambio ruolo) ritorna 400 GRUPPO_NON_COMPATIBILE", async () => {
    // Cover branch: else if (accountTarget.ruolo === "super_admin" && aggiornamento.id_gruppo !== null)
    // (lines 186-192)
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 2,
              nome: "Luigi",
              cognome: "Verdi",
              email: "luigi@example.it",
              ruolo: "super_admin",
              id_gruppo: null,
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(PATCH, {
      method: "PATCH",
      url: "https://test.local/api/admin/account/2",
      params: { id: "2" },
      body: { id_gruppo: 5 },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 400, { codice: "GRUPPO_NON_COMPATIBILE" });
  });
});
