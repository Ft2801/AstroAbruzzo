/*
  Test di integrazione per GET /api/admin/metriche
*/

import { describe, it, expect } from "vitest";
import type { APIContext } from "astro";
import { GET } from "@/pages/api/admin/metriche/index";
import {
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
} from "@/__tests__/helpers";

/*
  Costruisce un APIContext con locals.runtime undefined (per testare 503).
*/
function creaContextSenzaRuntime(): APIContext {
  const ctx = creaAPIContext({
    method: "GET",
    url: "https://test.local/api/admin/metriche",
    account: creaAccountMock({ ruolo: "super_admin" }),
  });
  (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;
  return ctx;
}

/*
  D1 mock con risposte per tutte le 8 query delle metriche.
  Restituisce conteggi realistici per ogni aggregazione.
*/
function dbConMetriche() {
  return creaD1Mock({
    rispostePerPattern: [
      {
        pattern: "from gruppi group by stato",
        risultato: [
          { stato: "approvato", conteggio: 10 },
          { stato: "in_attesa", conteggio: 3 },
          { stato: "sospeso", conteggio: 1 },
          { stato: "rifiutato", conteggio: 2 },
        ],
      },
      {
        pattern: "from articoli group by stato_moderazione",
        risultato: [
          { stato_moderazione: "approvato", conteggio: 25 },
          { stato_moderazione: "in_attesa", conteggio: 5 },
          { stato_moderazione: "rifiutato", conteggio: 2 },
        ],
      },
      {
        pattern: "from eventi group by stato_moderazione",
        risultato: [
          { stato_moderazione: "approvato", conteggio: 12 },
          { stato_moderazione: "in_attesa", conteggio: 1 },
          { stato_moderazione: "rifiutato", conteggio: 0 },
        ],
      },
      {
        pattern: "from fotografie group by stato_moderazione",
        risultato: [
          { stato_moderazione: "approvato", conteggio: 40 },
          { stato_moderazione: "in_attesa", conteggio: 6 },
          { stato_moderazione: "rifiutato", conteggio: 3 },
        ],
      },
      {
        pattern: "from account group by ruolo",
        risultato: [
          { ruolo: "super_admin", conteggio: 1 },
          { ruolo: "referente_principale", conteggio: 5 },
          { ruolo: "moderatore_gruppo", conteggio: 10 },
        ],
      },
      {
        pattern: "from sessioni where scade_il",
        risultato: [{ conteggio: 7 }],
      },
      {
        pattern: "from log_moderazione group by tipo_entita",
        risultato: [
          { tipo_entita: "gruppo", conteggio: 8 },
          { tipo_entita: "account", conteggio: 3 },
          { tipo_entita: "evento", conteggio: 5 },
          { tipo_entita: "articolo", conteggio: 12 },
          { tipo_entita: "fotografia", conteggio: 15 },
        ],
      },
      {
        pattern: "id_moderatore",
        risultato: [
          {
            id: 1,
            id_moderatore: 1,
            tipo_entita: "articolo",
            id_entita: 5,
            azione: "approvazione",
            nota: null,
            creato_il: "2026-01-15T10:00:00Z",
          },
        ],
      },
    ],
  });
}

describe("GET /api/admin/metriche", () => {
  it("super_admin riceve 200 + metriche", async () => {
    const db = dbConMetriche();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/metriche",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.metriche).toBeDefined();
  });

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/metriche",
      account: null,
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  it("moderatore_gruppo ritorna 403", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/metriche",
      account: creaAccountMock({ ruolo: "moderatore_gruppo", id_gruppo: 1 }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Permessi insufficienti",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("referente_principale ritorna 403 (solo super_admin)", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/metriche",
      account: creaAccountMock({ ruolo: "referente_principale", id_gruppo: 1 }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Permessi insufficienti",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("runtime non disponibile ritorna 503", async () => {
    const ctx = creaContextSenzaRuntime();
    const risposta = await GET(ctx);

    await verificaRispostaJSON(risposta, 503, {
      errore: "Servizio non disponibile",
      codice: "RUNTIME_NON_DISPONIBILE",
    });
  });

  it("errore DB ritorna 500", async () => {
    const db = creaD1Mock({ errore: new Error("DB down") });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/metriche",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore durante il recupero delle metriche",
      codice: "ERRORE_INTERNO",
    });
  });

  it("verifica struttura completa della risposta metriche", async () => {
    const db = dbConMetriche();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/metriche",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    const metriche = corpo.metriche as Record<string, unknown>;

    // Sezione contenuti
    const contenuti = metriche.contenuti as Record<string, unknown>;
    expect(contenuti.gruppi).toBeDefined();
    expect(contenuti.articoli).toBeDefined();
    expect(contenuti.eventi).toBeDefined();
    expect(contenuti.fotografie).toBeDefined();

    // Verifica conteggi gruppi (tutti gli stati)
    const gruppi = contenuti.gruppi as Record<string, number>;
    expect(gruppi.approvato).toBe(10);
    expect(gruppi.in_attesa).toBe(3);
    expect(gruppi.sospeso).toBe(1);
    expect(gruppi.rifiutato).toBe(2);

    // Verifica conteggi articoli
    const articoli = contenuti.articoli as Record<string, number>;
    expect(articoli.approvato).toBe(25);
    expect(articoli.in_attesa).toBe(5);
    expect(articoli.rifiutato).toBe(2);

    // Verifica conteggi eventi
    const eventi = contenuti.eventi as Record<string, number>;
    expect(eventi.approvato).toBe(12);

    // Verifica conteggi fotografie
    const fotografie = contenuti.fotografie as Record<string, number>;
    expect(fotografie.approvato).toBe(40);

    // Sezione account
    const account = metriche.account as Record<string, unknown>;
    const perRuolo = account.per_ruolo as Record<string, number>;
    expect(perRuolo.super_admin).toBe(1);
    expect(perRuolo.referente_principale).toBe(5);
    expect(perRuolo.moderatore_gruppo).toBe(10);

    // Sezione sessioni
    const sessioni = metriche.sessioni as Record<string, unknown>;
    expect(sessioni.attive).toBe(7);

    // Sezione moderazione
    const moderazione = metriche.moderazione as Record<string, unknown>;
    const logPerTipo = moderazione.log_per_tipo_entita as Record<string, number>;
    expect(logPerTipo.gruppo).toBe(8);
    expect(logPerTipo.account).toBe(3);
    expect(logPerTipo.evento).toBe(5);
    expect(logPerTipo.articolo).toBe(12);
    expect(logPerTipo.fotografia).toBe(15);

    const ultimiLog = moderazione.ultimi_log as unknown[];
    expect(ultimiLog.length).toBe(1);

    // Timestamp ISO
    expect(typeof metriche.timestamp).toBe("string");
    const timestamp = metriche.timestamp as string;
    expect(timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });

  it("Cache-Control: no-store presente", async () => {
    const db = dbConMetriche();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/metriche",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.headers.get("Cache-Control")).toBe("no-store");
  });

  it("Content-Type application/json presente", async () => {
    const db = dbConMetriche();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/metriche",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.headers.get("Content-Type")).toBe("application/json");
  });

  it("account disattivato ritorna 401 (ottieniAccountDaLocals ritorna null)", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/metriche",
      account: creaAccountMock({ ruolo: "super_admin", stato: "disattivato" }),
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });
});
