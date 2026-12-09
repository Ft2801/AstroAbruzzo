/*
  Test di integrazione per POST /api/admin/account
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { APIContext } from "astro";
import { POST } from "@/pages/api/admin/account/index";
import * as emailMod from "@/lib/email";
import {
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
} from "@/__tests__/helpers";

describe("POST /api/admin/account", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "email-id" }), { status: 200 })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creazione account con dati validi ritorna 201", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [],
        },
        {
          pattern: "from gruppi where id",
          risultato: [
            {
              id: 1,
              nome: "Gruppo Test",
              stato: "approvato",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "moderatore_gruppo",
        id_gruppo: 1,
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.id).toBe(42);
    expect(corpo.messaggio).toContain("creato");
  });

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "super_admin",
      },
      account: null,
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  it("autenticato ma non super_admin ritorna 403", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "super_admin",
      },
      account: creaAccountMock({ ruolo: "moderatore_gruppo", id_gruppo: 1 }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Permessi insufficienti",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("email già in uso ritorna 409", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [
            { id: 99, email: "luigi@example.it" },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "super_admin",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 409, {
      errore: "Email già in uso",
      codice: "EMAIL_GIA_IN_USO",
    });
  });

  it("ruolo non valido ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "ruolo_inventato",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).ruolo).toBeDefined();
  });

  it("id_gruppo mancante per moderatore_gruppo ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "moderatore_gruppo",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).id_gruppo).toBeDefined();
  });

  it("gruppo non trovato ritorna 400", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [],
        },
        // Gruppo non trovato (defaultFirst null)
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "moderatore_gruppo",
        id_gruppo: 999,
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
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
          pattern: "from account where email",
          risultato: [],
        },
        {
          pattern: "from gruppi where id",
          risultato: [
            { id: 1, nome: "Gruppo", stato: "in_attesa" },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "moderatore_gruppo",
        id_gruppo: 1,
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Non è possibile assegnare un account a un gruppo non approvato",
      codice: "GRUPPO_NON_APPROVATO",
    });
  });

  it("email non valida ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "non-una-email",
        ruolo: "super_admin",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).email).toBeDefined();
  });

  it("nome/cognome vuoti ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "",
        cognome: "",
        email: "luigi@example.it",
        ruolo: "super_admin",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).nome).toBeDefined();
    expect((corpo.errori_campi as Record<string, unknown>).cognome).toBeDefined();
  });

  it("runtime non disponibile ritorna 503", async () => {
    const ctx = creaAPIContext({
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "super_admin",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
    });
    (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;

    const risposta = await POST(ctx);

    await verificaRispostaJSON(risposta, 503, {
      errore: "Servizio non disponibile",
      codice: "RUNTIME_NON_DISPONIBILE",
    });
  });

  it("verifica che venga inviata email con credenziali (mock fetch)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "email-id-123" }), { status: 200 })
    );

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "super_admin",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);

    // L'email è fire-and-forget: attendi che la fetch venga chiamata
    await vi.waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "https://api.resend.com/emails",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            Authorization: expect.stringContaining("Bearer "),
          }),
        })
      );
    });
  });

  it("super_admin con id_gruppo viene rifiutato con 400", async () => {
    // Cover branch: ruolo = super_admin + id_gruppo fornito e valido (line 129)
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [],
        },
        {
          pattern: "from gruppi where id",
          risultato: [
            { id: 5, nome: "Gruppo Opzionale", stato: "approvato" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 99 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Carla",
        cognome: "Bianchi",
        email: "carla@example.it",
        ruolo: "super_admin",
        id_gruppo: 5, // opzionale per super_admin, ma fornito
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
  });

  it("inserisciAccount con violazione UNIQUE constraint ritorna 409 EMAIL_GIA_IN_USO", async () => {
    // Cover branch: catch con errore UNIQUE (line 176-177)
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [],
        },
      ],
      erroriPerPattern: [
        {
          pattern: "insert into account",
          errore: new Error("UNIQUE constraint failed: account.email"),
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "super_admin",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 409, {
      errore: "Email già in uso",
      codice: "EMAIL_GIA_IN_USO",
    });
  });

  it("inserisciAccount con errore DB generico ritorna 500 ERRORE_DATABASE", async () => {
    // Cover branch: catch con errore DB non UNIQUE (line 179-180)
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [],
        },
      ],
      erroriPerPattern: [
        {
          pattern: "insert into account",
          errore: new Error("Errore generico di scrittura DB"),
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "super_admin",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore durante la creazione dell'account",
      codice: "ERRORE_DATABASE",
    });
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore creazione account:",
      expect.any(Error)
    );
  });

  it("errore invio email credenziali è fire-and-forget (ritorna 201)", async () => {
    // Cover branch: catch su inviaEmail (line 198)
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    // Mocka inviaEmail per farla rejectare (così il catch del route viene eseguito)
    vi.spyOn(emailMod, "inviaEmail").mockRejectedValue(new Error("Errore fetch verso Resend"));

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "super_admin",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    // L'email è fire-and-forget: ritorna 201 anche se l'email fallisce
    expect(risposta.status).toBe(201);

    // Attendi che il catch venga eseguito
    await vi.waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        "Errore invio email credenziali:",
        expect.any(Error)
      );
    });
  });

  it("JSON invalido ritorna 400 JSON_NON_VALIDO", async () => {
    // Cover branch: catch in request.json()
    const env = creaEnvMock();
    const request = new Request("https://test.local/api/admin/account", {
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
      params: {},
      locals: {
        runtime: { env },
        account: creaAccountMock({ ruolo: "super_admin" }),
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

    await verificaRispostaJSON(risposta, 400, {
      errore: "Corpo della richiesta non valido",
      codice: "JSON_NON_VALIDO",
    });
  });

  it("body JSON non oggetto ritorna 400 CORPO_NON_VALIDO", async () => {
    // Cover branch: corpo non oggetto (dopo JSON parse)
    const env = creaEnvMock();
    const request = new Request("https://test.local/api/admin/account", {
      method: "POST",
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
      params: {},
      locals: {
        runtime: { env },
        account: creaAccountMock({ ruolo: "super_admin" }),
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

    await verificaRispostaJSON(risposta, 400, {
      errore: "Corpo della richiesta non valido",
      codice: "CORPO_NON_VALIDO",
    });
  });

  it("id_gruppo non valido per moderatore_gruppo ritorna 400 VALIDAZIONE_FALLITA", async () => {
    // Cover branch: id_gruppo fornito ma NaN o <= 0 per moderatore_gruppo (line 117-118)
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "moderatore_gruppo",
        id_gruppo: "abc", // non numerico
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).id_gruppo).toBeDefined();
  });

  it("id_gruppo <= 0 per moderatore_gruppo ritorna 400 VALIDAZIONE_FALLITA", async () => {
    // Cover branch: id_gruppo <= 0 per moderatore_gruppo
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "moderatore_gruppo",
        id_gruppo: 0,
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).id_gruppo).toBeDefined();
  });

  it("id_gruppo non valido per super_admin (NaN) viene rifiutato con 400", async () => {
    // Cover branch: super_admin con id_gruppo NaN - il ramo `else` di `!isNaN(idParsed) && idParsed > 0`
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "super_admin",
        id_gruppo: "non-numero",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(400);
  });

  it("email mancante ritorna 400 VALIDAZIONE_FALLITA con errore email", async () => {
    // Cover branch: !emailRaw (line 101)
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        // email mancante
        ruolo: "super_admin",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).email).toBeDefined();
  });

  it("campi non stringa (numero/boolean) vengono normalizzati a stringa vuota", async () => {
    // Cover branch: typeof dati["nome"] !== "string" (line 91)
    // e typeof dati["cognome"] !== "string" (line 92)
    // e typeof dati["ruolo"] !== "string" (line 94)
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: 12345, // non stringa
        cognome: true, // non stringa
        email: "luigi@example.it",
        ruolo: 42, // non stringa
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    expect((corpo.errori_campi as Record<string, unknown>).nome).toBeDefined();
    expect((corpo.errori_campi as Record<string, unknown>).cognome).toBeDefined();
    expect((corpo.errori_campi as Record<string, unknown>).ruolo).toBeDefined();
  });

  it("inserisciAccount con errore non-Error (stringa) ritorna 500 ERRORE_DATABASE", async () => {
    // Cover branch: errore non instanceof Error (line 174 false branch)
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [],
        },
      ],
      erroriPerPattern: [
        {
          pattern: "insert into account",
          errore: "errore stringa non-Error", // stringa, non Error
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "super_admin",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore durante la creazione dell'account",
      codice: "ERRORE_DATABASE",
    });
    // Verifica che il catch sia stato eseguito
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore creazione account:",
      "errore stringa non-Error"
    );
  });

  it("creazione account con inviaEmail ok:false ritorna 201 con email_inviata false", async () => {
    // Cover branch: !risultatoEmail.ok (lines 198-201) - email fallita ma non lancia
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from account where email", risultato: [] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    });

    // Mock di inviaEmail per ritornare { ok: false, errore: "..." }
    vi.spyOn(emailMod, "inviaEmail").mockResolvedValueOnce({
      ok: false,
      errore: "Resend API error 500",
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "super_admin",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.id).toBe(42);
    expect(corpo.email_inviata).toBe(false);
    expect(corpo.messaggio).toContain("invio email è fallito");
    expect(errorSpy).toHaveBeenCalledWith(
      "Invio email credenziali fallito:",
      "Resend API error 500"
    );
    errorSpy.mockRestore();
  });

  it("creazione account con inviaEmail che lancia eccezione ritorna 201 con email_inviata false", async () => {
    // Cover branch: catch (errore) nel blocco try di inviaEmail (lines 202-205)
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from account where email", risultato: [] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    });

    vi.spyOn(emailMod, "inviaEmail").mockRejectedValueOnce(new Error("Network failure"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/account",
      body: {
        nome: "Luigi",
        cognome: "Verdi",
        email: "luigi@example.it",
        ruolo: "super_admin",
      },
      account: creaAccountMock({ ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(201);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.email_inviata).toBe(false);
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore invio email credenziali:",
      expect.any(Error)
    );
    errorSpy.mockRestore();
  });
});
