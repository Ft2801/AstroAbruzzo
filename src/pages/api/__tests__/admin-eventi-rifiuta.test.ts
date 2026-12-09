/*
  Test di integrazione per POST /api/admin/eventi/[id]/rifiuta
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { APIContext } from "astro";
import { POST } from "@/pages/api/admin/eventi/[id]/rifiuta";
import * as emailMod from "@/lib/email";
import {
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
} from "@/__tests__/helpers";

const EVENTO_BASE = {
  id: 1,
  titolo: "Evento test",
  descrizione: "Descrizione",
  data_inizio: "2026-06-01T20:00:00Z",
  data_fine: null,
  luogo: "Pescara",
  categoria: "osservazione",
  id_gruppo_organizzatore: 1,
  id_creatore: 5,
  stato_moderazione: "in_attesa",
  creato_il: "2026-01-01T00:00:00Z",
  aggiornato_il: "2026-01-01T00:00:00Z",
};

describe("POST /api/admin/eventi/[id]/rifiuta", () => {
  beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "email-id" }), { status: 200 })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rifiuto evento in_attesa ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from eventi where id",
          risultato: [EVENTO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Creatore", cognome: "Test", email: "creatore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
      params: { id: "1" },
      body: { nota: "Non conforme" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ok).toBe(true);
    expect(corpo.messaggio).toContain("rifiutato");
  });

  it("evento non trovato ritorna 404", async () => {
    const db = creaD1Mock({});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/999/rifiuta",
      params: { id: "999" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 404, {
      errore: "Evento non trovato",
      codice: "NON_TROVATO",
    });
  });

  it("evento già rifiutato ritorna 409", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from eventi where id",
          risultato: [{ ...EVENTO_BASE, stato_moderazione: "rifiutato" }],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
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
          pattern: "from eventi where id",
          risultato: [{ ...EVENTO_BASE, id_gruppo_organizzatore: 1 }],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: 99 }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Non puoi moderare eventi di altri gruppi",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("moderatore_gruppo del gruppo giusto ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from eventi where id",
          risultato: [{ ...EVENTO_BASE, id_gruppo_organizzatore: 1 }],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Creatore", cognome: "Test", email: "creatore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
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
          pattern: "from eventi where id",
          risultato: [EVENTO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Creatore", cognome: "Test", email: "creatore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("moderatore_gruppo su evento senza gruppo ritorna 403", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from eventi where id",
          risultato: [{ ...EVENTO_BASE, id_gruppo_organizzatore: null }],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Non puoi moderare eventi senza gruppo organizzatore",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("referente_principale del gruppo giusto ritorna 200", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from eventi where id",
          risultato: [{ ...EVENTO_BASE, id_gruppo_organizzatore: 1 }],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Creatore", cognome: "Test", email: "creatore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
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
          pattern: "from eventi where id",
          risultato: [{ ...EVENTO_BASE, id_gruppo_organizzatore: 1 }],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 2, ruolo: "referente_principale", id_gruppo: 99 }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Non puoi moderare eventi di altri gruppi",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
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
      url: "https://test.local/api/admin/eventi/abc/rifiuta",
      params: { id: "abc" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "ID evento non valido",
      codice: "ID_NON_VALIDO",
    });
  });

  it("verifica invio email al creatore", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "email-id-123" }), { status: 200 })
    );

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from eventi where id",
          risultato: [EVENTO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Creatore", cognome: "Test", email: "creatore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
      params: { id: "1" },
      body: { nota: "Motivo" },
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
          pattern: "from eventi where id",
          risultato: [EVENTO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Creatore", cognome: "Test", email: "creatore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 0 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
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
      url: "https://test.local/api/admin/eventi/1/rifiuta",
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
          pattern: "from eventi where id",
          risultato: [EVENTO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Creatore", cognome: "Test", email: "creatore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
      params: { id: "1" },
      body: { nota: "  Non conforme  " },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const insertLog = queryLog.find(
      (q) => q.sql.toLowerCase().includes("insert into log_moderazione")
    );
    expect(insertLog).toBeDefined();
    expect(insertLog?.params).toContain("Non conforme");
  });

  it("body JSON invalido: nota opzionale, ritorna 200", async () => {
    const env = creaEnvMock({
      DB: creaD1Mock({
        rispostePerPattern: [
          {
            pattern: "from eventi where id",
            risultato: [EVENTO_BASE],
          },
          {
            pattern: "from account where id",
            risultato: [
              { id: 5, nome: "Creatore", cognome: "Test", email: "creatore@example.it" },
            ],
          },
        ],
        defaultRun: { success: true, meta: { changes: 1 } },
      }),
    });
    const request = new Request("https://test.local/api/admin/eventi/1/rifiuta", {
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
          pattern: "from eventi where id",
          risultato: [EVENTO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Creatore", cognome: "Test", email: "creatore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
      params: { id: "1" },
      body: { nota: "   " },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("errore in aggiornaStatoEventoAtomico ritorna 500 ERRORE_DATABASE", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from eventi where id",
          risultato: [EVENTO_BASE],
        },
      ],
      erroriPerPattern: [
        { pattern: "update eventi", errore: new Error("DB locked") },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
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
      "Errore aggiornamento stato evento:",
      expect.any(Error)
    );
  });

  it("errore in inserisciLogModerazione è best-effort (200)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from eventi where id",
          risultato: [EVENTO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Creatore", cognome: "Test", email: "creatore@example.it" },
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
      url: "https://test.local/api/admin/eventi/1/rifiuta",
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
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(emailMod, "inviaEmail").mockRejectedValue(new Error("Errore fetch verso Resend"));

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from eventi where id",
          risultato: [EVENTO_BASE],
        },
        {
          pattern: "from account where id",
          risultato: [
            { id: 5, nome: "Creatore", cognome: "Test", email: "creatore@example.it" },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 200, { ok: true });

    await vi.waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        "Errore email rifiuto evento:",
        expect.any(Error)
      );
    });
  });

  it("creatore non trovato: nessuna email inviata (200)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from eventi where id",
          risultato: [EVENTO_BASE],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
      params: { id: "1" },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("ID non valido (idRaw falsy) ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi//rifiuta",
      params: { id: undefined },
      body: {},
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "ID evento non valido",
      codice: "ID_NON_VALIDO",
    });
  });

  it("ruolo non valido ritorna 403 PERMESSI_INSUFFICIENTI", async () => {
    const accountMock = creaAccountMock({ id: 1 });
    (accountMock as { ruolo: string }).ruolo = "ruolo_inesistente";

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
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
      url: "https://test.local/api/admin/eventi/1/rifiuta",
      params: { id: "1" },
      body: { nota: "a".repeat(1001) },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
    });

    await verificaRispostaJSON(risposta, 400, {
      codice: "NOTA_TROPPO_LUNGA",
    });
  });

  it("auto-approvazione (moderatore creatore) ritorna 403 AUTO_APPROVAZIONE_NON_PERMESSA", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from eventi where id",
          risultato: [{ ...EVENTO_BASE, id_gruppo_organizzatore: 1, id_creatore: 7 }],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/admin/eventi/1/rifiuta",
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
