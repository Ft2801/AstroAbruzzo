/*
  Test di integrazione per GET e DELETE /api/admin/sessioni
*/

import { describe, it, expect } from "vitest";
import type { APIContext } from "astro";
import { GET, DELETE } from "@/pages/api/admin/sessioni/index";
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
function creaContextSenzaRuntime(method: "GET" | "DELETE", url: string): APIContext {
  const ctx = creaAPIContext({
    method,
    url,
    account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
  });
  (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;
  return ctx;
}

/*
  D1 mock con sessioni di esempio (per GET).
*/
function dbConSessioni() {
  return creaD1Mock({
    rispostePerPattern: [
      {
        pattern: "from sessioni",
        risultato: [
          {
            id: "sessione-hash-1",
            id_account: 1,
            scade_il: "2026-12-31T23:59:59Z",
            creata_il: "2026-01-01T00:00:00Z",
            nome: "Mario",
            cognome: "Rossi",
            email: "mario@example.it",
            ruolo: "super_admin",
          },
          {
            id: "sessione-hash-2",
            id_account: 2,
            scade_il: "2026-12-31T23:59:59Z",
            creata_il: "2026-01-02T00:00:00Z",
            nome: "Luigi",
            cognome: "Verdi",
            email: "luigi@example.it",
            ruolo: "moderatore_gruppo",
          },
        ],
      },
    ],
  });
}

describe("GET /api/admin/sessioni", () => {
  it("super_admin riceve 200 + lista sessioni", async () => {
    const db = dbConSessioni();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/sessioni",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    const sessioni = corpo.sessioni as Array<Record<string, unknown>>;
    expect(sessioni.length).toBe(2);
    expect(sessioni[0]?.id).toBe("sessione-hash-1");
    expect(sessioni[0]?.nome).toBe("Mario");
  });

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/sessioni",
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
      url: "https://test.local/api/admin/sessioni",
      account: creaAccountMock({ ruolo: "moderatore_gruppo", id_gruppo: 1 }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Permessi insufficienti",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("filtro account_id funziona (aggiunge AND s.id_account = ?)", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from sessioni",
          risultato: [],
        },
      ],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/sessioni?account_id=5",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    expect(queryLog.length).toBe(1);
    const sql = queryLog[0]?.sql.toLowerCase() ?? "";
    expect(sql).toContain("and s.id_account = ?");
    expect(queryLog[0]?.params[0]).toBe(5);
  });

  it("filtro account_id non valido (NaN) viene ignorato", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from sessioni",
          risultato: [],
        },
      ],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/sessioni?account_id=abc",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const sql = queryLog[0]?.sql.toLowerCase() ?? "";
    expect(sql).not.toContain("and s.id_account = ?");
  });

  it("filtro account_id <= 0 viene ignorato", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from sessioni",
          risultato: [],
        },
      ],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/sessioni?account_id=0",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const sql = queryLog[0]?.sql.toLowerCase() ?? "";
    expect(sql).not.toContain("and s.id_account = ?");
  });

  it("limit default 50 quando non specificato", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [{ pattern: "from sessioni", risultato: [] }],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/sessioni",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    // L'ultimo parametro è il limit
    const limitParam = queryLog[0]?.params[queryLog[0].params.length - 1];
    expect(limitParam).toBe(50);
  });

  it("limit > 200 viene capped a 50", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [{ pattern: "from sessioni", risultato: [] }],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/sessioni?limit=500",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const limitParam = queryLog[0]?.params[queryLog[0].params.length - 1];
    expect(limitParam).toBe(50);
  });

  it("limit NaN ritorna default 50", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [{ pattern: "from sessioni", risultato: [] }],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/sessioni?limit=abc",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const limitParam = queryLog[0]?.params[queryLog[0].params.length - 1];
    expect(limitParam).toBe(50);
  });

  it("limit < 1 ritorna default 50", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [{ pattern: "from sessioni", risultato: [] }],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/sessioni?limit=0",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const limitParam = queryLog[0]?.params[queryLog[0].params.length - 1];
    expect(limitParam).toBe(50);
  });

  it("limit valido (es. 100) viene passato", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [{ pattern: "from sessioni", risultato: [] }],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/sessioni?limit=100",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const limitParam = queryLog[0]?.params[queryLog[0].params.length - 1];
    expect(limitParam).toBe(100);
  });

  it("runtime non disponibile ritorna 503", async () => {
    const ctx = creaContextSenzaRuntime(
      "GET",
      "https://test.local/api/admin/sessioni"
    );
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
      url: "https://test.local/api/admin/sessioni",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore durante il recupero delle sessioni",
      codice: "ERRORE_INTERNO",
    });
  });

  it("Cache-Control: no-store presente", async () => {
    const db = dbConSessioni();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/sessioni",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.headers.get("Cache-Control")).toBe("no-store");
  });

  it("account disattivato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/sessioni",
      account: creaAccountMock({ ruolo: "super_admin", stato: "disattivato" }),
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });
});

describe("DELETE /api/admin/sessioni", () => {
  it("super_admin revoca sessione ritorna 200", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const tokenHash = "a".repeat(64);
    const risposta = await eseguiAPIRoute(DELETE, {
      method: "DELETE",
      url: `https://test.local/api/admin/sessioni?token_hash=${tokenHash}`,
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ok).toBe(true);

    // Verifica che venga chiamato DELETE FROM sessioni WHERE id = ?
    // L'endpoint esegue anche un INSERT INTO log_moderazione per tracciare
    // l'azione amministrativa (audit), quindi queryLog può contenere
    // 1 o 2 entry a seconda che il log venga scritto prima o dopo.
    const deleteQuery = queryLog.find((q) =>
      q.sql.toLowerCase().includes("delete from sessioni")
    );
    expect(deleteQuery).toBeDefined();
    expect(deleteQuery?.params[0]).toBe(tokenHash);
  });

  it("token_hash mancante ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(DELETE, {
      method: "DELETE",
      url: "https://test.local/api/admin/sessioni",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Token hash mancante o non valido",
      codice: "TOKEN_HASH_MANCANTE",
    });
  });

  it("token_hash troppo corto (63 chars) ritorna 400", async () => {
    const tokenHashCorto = "a".repeat(63);
    const risposta = await eseguiAPIRoute(DELETE, {
      method: "DELETE",
      url: `https://test.local/api/admin/sessioni?token_hash=${tokenHashCorto}`,
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Token hash mancante o non valido",
      codice: "TOKEN_HASH_MANCANTE",
    });
  });

  it("token_hash vuoto ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(DELETE, {
      method: "DELETE",
      url: "https://test.local/api/admin/sessioni?token_hash=",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Token hash mancante o non valido",
      codice: "TOKEN_HASH_MANCANTE",
    });
  });

  it("non autenticato ritorna 401", async () => {
    const tokenHash = "a".repeat(64);
    const risposta = await eseguiAPIRoute(DELETE, {
      method: "DELETE",
      url: `https://test.local/api/admin/sessioni?token_hash=${tokenHash}`,
      account: null,
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  it("moderatore_gruppo ritorna 403", async () => {
    const tokenHash = "a".repeat(64);
    const risposta = await eseguiAPIRoute(DELETE, {
      method: "DELETE",
      url: `https://test.local/api/admin/sessioni?token_hash=${tokenHash}`,
      account: creaAccountMock({ ruolo: "moderatore_gruppo", id_gruppo: 1 }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Permessi insufficienti",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("runtime non disponibile ritorna 503", async () => {
    const tokenHash = "a".repeat(64);
    const ctx = creaContextSenzaRuntime(
      "DELETE",
      `https://test.local/api/admin/sessioni?token_hash=${tokenHash}`
    );
    const risposta = await DELETE(ctx);

    await verificaRispostaJSON(risposta, 503, {
      errore: "Servizio non disponibile",
      codice: "RUNTIME_NON_DISPONIBILE",
    });
  });

  it("errore DB ritorna 500", async () => {
    const db = creaD1Mock({ errore: new Error("DB down") });

    const tokenHash = "a".repeat(64);
    const risposta = await eseguiAPIRoute(DELETE, {
      method: "DELETE",
      url: `https://test.local/api/admin/sessioni?token_hash=${tokenHash}`,
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore durante la revoca della sessione",
      codice: "ERRORE_INTERNO",
    });
  });

  it("account disattivato ritorna 401", async () => {
    const tokenHash = "a".repeat(64);
    const risposta = await eseguiAPIRoute(DELETE, {
      method: "DELETE",
      url: `https://test.local/api/admin/sessioni?token_hash=${tokenHash}`,
      account: creaAccountMock({ ruolo: "super_admin", stato: "disattivato" }),
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  it("token_hash di lunghezza esattamente 64 è accettato", async () => {
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const tokenHash = "0123456789abcdef".repeat(4); // 64 caratteri
    const risposta = await eseguiAPIRoute(DELETE, {
      method: "DELETE",
      url: `https://test.local/api/admin/sessioni?token_hash=${tokenHash}`,
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("sessione inesistente (changes = 0) ritorna 404 SESSIONE_NON_TROVATA", async () => {
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 0 } },
    });

    const tokenHash = "a".repeat(64);
    const risposta = await eseguiAPIRoute(DELETE, {
      method: "DELETE",
      url: `https://test.local/api/admin/sessioni?token_hash=${tokenHash}`,
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 404, {
      errore: "Sessione non trovata",
      codice: "SESSIONE_NON_TROVATA",
    });
  });
});
