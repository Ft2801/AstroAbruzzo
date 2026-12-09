/*
  Test di integrazione per POST /api/account/cambia-password
*/

import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import type { APIContext, APIRoute } from "astro";
import { POST } from "@/pages/api/account/cambia-password";
import {
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
  type EnvMock,
} from "@/__tests__/helpers";
import { hashPassword, azzeraContatoreTentativi, registraTentativoFallito } from "@/lib/auth";

const PASSWORD_ATTUALE = "VecchiaPassword123!";
const PASSWORD_NUOVA_VALIDA = "NuovaPassword456!";

let hashAttuale: string;

beforeAll(async () => {
  hashAttuale = await hashPassword(PASSWORD_ATTUALE);
});

/*
  Costruisce un APIContext con un corpo raw non JSON.
*/
function creaContextConBodyRaw(
  route: APIRoute,
  corpoRaw: string,
  opzioni: { env?: EnvMock; autenticato?: boolean } = {}
): APIContext {
  const env = opzioni.env ?? creaEnvMock();
  const account = opzioni.autenticato === false ? null : creaAccountMock();
  const request = new Request("https://test.local/api/account/cambia-password", {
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

describe("POST /api/account/cambia-password", () => {
  afterEach(() => {
    // Pulizia
    vi.restoreAllMocks();
    // Reset del rate limiter in memoria per isolamento tra test
    azzeraContatoreTentativi("sconosciuto");
  });

  it("cambio password con dati corretti ritorna 200", async () => {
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
              hash_password: hashAttuale,
              ruolo: "super_admin",
              id_gruppo: null,
              stato: "attivo",
              creato_il: "2026-01-01T00:00:00Z",
              aggiornato_il: "2026-01-01T00:00:00Z",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: creaAccountMock(),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 200, { ok: true });
  });

  it("dopo cambio password invalida le sessioni esistenti (DELETE su tabella sessioni)", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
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
              hash_password: hashAttuale,
              ruolo: "super_admin",
              id_gruppo: null,
              stato: "attivo",
              creato_il: "2026-01-01T00:00:00Z",
              aggiornato_il: "2026-01-01T00:00:00Z",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      headers: { cookie: "sessione_id=token-corrente-abc" },
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: creaAccountMock(),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);

    // Verifica che sia stata eseguita una DELETE sulla tabella sessioni
    // per invalidare le sessioni dell'account dopo il cambio password.
    const deleteSessioni = queryLog.filter(
      (q) => q.sql.toLowerCase().includes("delete from sessioni")
    );
    expect(deleteSessioni.length).toBeGreaterThanOrEqual(1);

    // Verifica che la DELETE sia filtrata per id_account dell'utente corrente
    const deletePerAccount = deleteSessioni.find((q) =>
      q.params.includes(1) // account.id = 1 nel mock
    );
    expect(deletePerAccount).toBeDefined();

    // Verifica che la sessione corrente sia stata re-inserita (INSERT su sessioni)
    const insertSessioni = queryLog.filter((q) =>
      q.sql.toLowerCase().includes("insert into sessioni")
    );
    expect(insertSessioni.length).toBeGreaterThanOrEqual(1);
    // Il token corrente (hashato con SHA-256) deve essere tra i parametri della INSERT.
    // Non salviamo mai il token grezzo nel DB, solo il suo hash.
    const { hashTokenSessione } = await import("@/lib/auth");
    const tokenHashAtteso = await hashTokenSessione("token-corrente-abc");
    const insertConToken = insertSessioni.find((q) =>
      q.params.includes(tokenHashAtteso)
    );
    expect(insertConToken).toBeDefined();
    // Verifica che il token grezzo NON sia tra i parametri (deve essere hashato)
    const insertConTokenGrezzo = insertSessioni.find((q) =>
      q.params.includes("token-corrente-abc")
    );
    expect(insertConTokenGrezzo).toBeUndefined();
  });

  it("dopo cambio password senza cookie di sessione: invalida comunque le sessioni", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 1,
              hash_password: hashAttuale,
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: creaAccountMock(),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    // DELETE sessioni sempre eseguita, anche senza cookie
    const deleteSessioni = queryLog.filter((q) =>
      q.sql.toLowerCase().includes("delete from sessioni")
    );
    expect(deleteSessioni.length).toBeGreaterThanOrEqual(1);
    // Nessuna INSERT sessioni perché manca il token corrente
    const insertSessioni = queryLog.filter((q) =>
      q.sql.toLowerCase().includes("insert into sessioni")
    );
    expect(insertSessioni.length).toBe(0);
  });

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: null,
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  it("password attuale errata ritorna 401", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 1,
              hash_password: hashAttuale,
              stato: "attivo",
            },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: "PasswordSbagliata999!",
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: creaAccountMock(),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Password attuale non corretta",
      codice: "PASSWORD_ATTUALE_ERRATA",
    });
  });

  it("password nuova troppo corta (< 8) ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: "Aa1!bbb",
      },
      account: creaAccountMock(),
    });

    await verificaRispostaJSON(risposta, 400, { codice: "PASSWORD_TROPPO_CORTA" });
  });

  it("password nuova troppo lunga (> 128) ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: "Aa1!" + "b".repeat(130),
      },
      account: creaAccountMock(),
    });

    await verificaRispostaJSON(risposta, 400, { codice: "PASSWORD_TROPPO_LUNGA" });
  });

  it("password senza maiuscola ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: "password123!",
      },
      account: creaAccountMock(),
    });

    await verificaRispostaJSON(risposta, 400, { codice: "PASSWORD_SENZA_MAIUSCOLA" });
  });

  it("password senza minuscola ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: "PASSWORD123!",
      },
      account: creaAccountMock(),
    });

    await verificaRispostaJSON(risposta, 400, { codice: "PASSWORD_SENZA_MINUSCOLA" });
  });

  it("password senza cifra ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: "PasswordSicura!",
      },
      account: creaAccountMock(),
    });

    await verificaRispostaJSON(risposta, 400, { codice: "PASSWORD_SENZA_CIFRA" });
  });

  it("password senza carattere speciale ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: "Password123",
      },
      account: creaAccountMock(),
    });

    await verificaRispostaJSON(risposta, 400, { codice: "PASSWORD_SENZA_SPECIALE" });
  });

  it("password identica a quella attuale ritorna 400", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: PASSWORD_ATTUALE,
      },
      account: creaAccountMock(),
    });

    await verificaRispostaJSON(risposta, 400, { codice: "PASSWORD_IDENTICA" });
  });

  it("account non trovato ritorna 401", async () => {
    const db = creaD1Mock({}); // defaultFirst null

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: creaAccountMock(),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Account non trovato",
      codice: "ACCOUNT_NON_TROVATO",
    });
  });

  it("JSON invalido ritorna 400", async () => {
    const ctx = creaContextConBodyRaw(POST, "non json {");

    const risposta = await POST(ctx);

    await verificaRispostaJSON(risposta, 400, {
      errore: "Corpo della richiesta non valido",
      codice: "JSON_NON_VALIDO",
    });
  });

  it("body JSON non oggetto (stringa) ritorna 400 CORPO_NON_VALIDO", async () => {
    const env = creaEnvMock();
    const account = creaAccountMock();
    const request = new Request("https://test.local/api/account/cambia-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify("non-oggetto"),
    });
    const ctx: APIContext = {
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
      locals: { runtime: { env }, account },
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

  it("password_attuale mancante ritorna 400 PASSWORD_ATTUALE_MANCANTE", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        // password_attuale mancante
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: creaAccountMock(),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Password attuale mancante",
      codice: "PASSWORD_ATTUALE_MANCANTE",
    });
  });

  it("password_attuale vuota ritorna 400 PASSWORD_ATTUALE_MANCANTE", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: "",
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: creaAccountMock(),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Password attuale mancante",
      codice: "PASSWORD_ATTUALE_MANCANTE",
    });
  });

  it("password_nuova mancante ritorna 400 PASSWORD_NUOVA_MANCANTE", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        // password_nuova mancante
      },
      account: creaAccountMock(),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Nuova password mancante",
      codice: "PASSWORD_NUOVA_MANCANTE",
    });
  });

  it("password_nuova vuota ritorna 400 PASSWORD_NUOVA_MANCANTE", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: "",
      },
      account: creaAccountMock(),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Nuova password mancante",
      codice: "PASSWORD_NUOVA_MANCANTE",
    });
  });

  it("runtime non disponibile ritorna 503 RUNTIME_NON_DISPONIBILE", async () => {
    const ctx = creaAPIContext({
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: creaAccountMock(),
    });
    // Sovrascrive locals.runtime per simulare l'assenza di runtime
    (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;

    const risposta = await POST(ctx);

    await verificaRispostaJSON(risposta, 503, {
      errore: "Servizio non disponibile",
      codice: "RUNTIME_NON_DISPONIBILE",
    });
  });

  it("errore DB in aggiornaPassword ritorna 500 ERRORE_AGGIORNAMENTO", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 1,
              hash_password: hashAttuale,
              stato: "attivo",
            },
          ],
        },
      ],
      // Fai fallire solo l'UPDATE account (aggiornaPassword)
      erroriPerPattern: [
        { pattern: "update account set hash_password", errore: new Error("DB write error") },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: creaAccountMock(),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore durante l'aggiornamento della password",
      codice: "ERRORE_AGGIORNAMENTO",
    });
  });

  it("errore DB in eliminaSessioniAccount è best-effort (ritorna 200)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 1,
              hash_password: hashAttuale,
              stato: "attivo",
            },
          ],
        },
      ],
      // Fai fallire solo la DELETE FROM sessioni (eliminaSessioniAccount)
      erroriPerPattern: [
        { pattern: "delete from sessioni", errore: new Error("DB locked") },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      // Nessun cookie: evita anche la INSERT sessioni che proveremmo a fallire
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: creaAccountMock(),
      env: creaEnvMock({ DB: db }),
    });

    // L'errore è gestito best-effort: ritorna 200 comunque
    await verificaRispostaJSON(risposta, 200, { ok: true });
    // Verifica che il catch sia stato eseguito (console.error chiamato con il messaggio atteso)
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore eliminazione sessioni dopo cambio password:",
      expect.any(Error)
    );
  });

  it("errore DB in inserisciSessione (re-login dopo cambio password) è best-effort (200)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where id",
          risultato: [
            {
              id: 1,
              hash_password: hashAttuale,
              stato: "attivo",
            },
          ],
        },
      ],
      // Fai fallire solo la INSERT INTO sessioni (re-inserimento sessione corrente)
      erroriPerPattern: [
        { pattern: "insert into sessioni", errore: new Error("DB write error") },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      // Cookie presente: richiede re-inserimento della sessione corrente
      headers: { cookie: "sessione_id=token-corrente-xyz" },
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: creaAccountMock(),
      env: creaEnvMock({ DB: db }),
    });

    // L'errore è gestito best-effort: ritorna 200 comunque
    await verificaRispostaJSON(risposta, 200, { ok: true });
    // Verifica che il catch sia stato eseguito (console.error chiamato con il messaggio atteso)
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore re-inserimento sessione corrente:",
      expect.any(Error)
    );
  });

  it("rate limit superato ritorna 429 RATE_LIMIT_SUPERATO", async () => {
    // Registra 5 tentativi falliti per attivare il blocco
    for (let i = 0; i < 5; i++) {
      registraTentativoFallito("sconosciuto");
    }

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: creaAccountMock(),
    });

    expect(risposta.status).toBe(429);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("RATE_LIMIT_SUPERATO");
    expect(String(corpo.errore)).toContain("Riprova tra");
  });

  it("password_attuale troppo lunga (> 128) ritorna 400 PASSWORD_ATTUALE_TROPPO_LUNGA", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: "a".repeat(129),
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      account: creaAccountMock(),
    });

    await verificaRispostaJSON(risposta, 400, {
      codice: "PASSWORD_ATTUALE_TROPPO_LUNGA",
    });
  });

  it("estrazione IP da X-Forwarded-For (no CF-Connecting-IP) copre rami optional chaining", async () => {
    // Cover branch: request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim()
    // Passando solo X-Forwarded-For (senza CF-Connecting-IP), il ramo ?._ e ?.trim()
    // dell'optional chaining viene esercitato.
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
              hash_password: hashAttuale,
              ruolo: "super_admin",
              id_gruppo: null,
              stato: "attivo",
              creato_il: "2026-01-01T00:00:00Z",
              aggiornato_il: "2026-01-01T00:00:00Z",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      body: {
        password_attuale: PASSWORD_ATTUALE,
        password_nuova: PASSWORD_NUOVA_VALIDA,
      },
      headers: { "X-Forwarded-For": "203.0.113.42, 10.0.0.1" },
      account: creaAccountMock(),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    // Cleanup del rate limiter per l'IP "203.0.113.42"
    azzeraContatoreTentativi("203.0.113.42");
  });
});
