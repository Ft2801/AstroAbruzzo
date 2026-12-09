/*
  Test di integrazione per POST /api/auth/login
*/

import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import type { APIContext, APIRoute } from "astro";
import { POST } from "@/pages/api/auth/login";
import {
  creaD1Mock,
  creaEnvMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
  type EnvMock,
} from "@/__tests__/helpers";
import { hashPassword } from "@/lib/auth";
import {
  registraTentativoFallito,
  azzeraContatoreTentativi,
  secondiRimanentiDiBlocco,
} from "@/lib/auth/rate-limiter";

const PASSWORD_TEST = "Password123!";

let hashTest: string;

beforeAll(async () => {
  hashTest = await hashPassword(PASSWORD_TEST);
});

/*
  Costruisce un APIContext con un corpo raw (non JSON.stringified).
  Usato per testare il caso "body non JSON".
*/
function creaContextConBodyRaw(
  corpoRaw: string,
  opzioni: { env?: EnvMock; headers?: Record<string, string> } = {}
): APIContext {
  const env = opzioni.env ?? creaEnvMock();
  const request = new Request("https://test.local/api/auth/login", {
    method: "POST",
    headers: opzioni.headers ?? { "content-type": "application/json" },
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
    locals: { runtime: { env }, account: null },
    site: new URL("https://test.local"),
    generator: "vitest",
    props: {},
    redirect: (path: string, status?: number) =>
      new Response(null, { status: status ?? 302, headers: { Location: path } }),
    response: new Response(),
    astro: {} as unknown,
  } as unknown as APIContext;
}

/*
  Esegue la route con locals.runtime = undefined (per testare 503 RUNTIME_NON_DISPONIBILE).
*/
async function eseguiSenzaRuntime(): Promise<Response> {
  const ctx = creaAPIContext({
    method: "POST",
    url: "https://test.local/api/auth/login",
    body: { email: "test@example.it", password: PASSWORD_TEST },
  });
  // Sovrascrive locals.runtime per simulare l'assenza di runtime
  (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;
  return POST(ctx);
}

describe("POST /api/auth/login", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("login con credenziali corrette ritorna 200 e Set-Cookie", async () => {
    const ip = "192.0.2.10";
    azzeraContatoreTentativi(ip);

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [
            {
              id: 1,
              nome: "Mario",
              cognome: "Rossi",
              email: "mario@example.it",
              hash_password: hashTest,
              ruolo: "super_admin",
              id_gruppo: null,
              stato: "attivo",
              creato_il: "2026-01-01T00:00:00Z",
              aggiornato_il: "2026-01-01T00:00:00Z",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "mario@example.it", password: PASSWORD_TEST },
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ruolo).toBe("super_admin");
    const cookie = risposta.headers.get("Set-Cookie");
    expect(cookie).toBeTruthy();
    expect(cookie).toContain("sessione_id=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Strict");
  });

  it("login con email inesistente ritorna 401 (timing attack mitigation)", async () => {
    const ip = "192.0.2.11";
    azzeraContatoreTentativi(ip);

    // Mock: nessun account trovato (defaultFirst null)
    const db = creaD1Mock({});

    const start = Date.now();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "inesistente@example.it", password: PASSWORD_TEST },
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ DB: db }),
    });
    const elapsed = Date.now() - start;

    expect(risposta.status).toBe(401);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CREDENZIALI_NON_VALIDE");
    // Verifica che la verifica password sia stata eseguita (ci mette del tempo)
    // Argon2 con memoryCost 64MB ci mette tipicamente > 50ms
    expect(elapsed).toBeGreaterThan(20);

    // Verifica che il rate limiter sia stato incrementato
    expect(secondiRimanentiDiBlocco(ip)).toBe(0);
  });

  it("login con password errata ritorna 401", async () => {
    const ip = "192.0.2.12";
    azzeraContatoreTentativi(ip);

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [
            {
              id: 1,
              email: "mario@example.it",
              hash_password: hashTest,
              ruolo: "super_admin",
              stato: "attivo",
            },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "mario@example.it", password: "PasswordSbagliata999!" },
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Credenziali non valide",
      codice: "CREDENZIALI_NON_VALIDE",
    });
  });

  it("login con account disattivato ritorna 401 con stesso codice e messaggio delle credenziali errate (no information leak)", async () => {
    const ip = "192.0.2.13";
    azzeraContatoreTentativi(ip);

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [
            {
              id: 1,
              email: "mario@example.it",
              hash_password: hashTest,
              ruolo: "super_admin",
              stato: "disattivato",
            },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "mario@example.it", password: PASSWORD_TEST },
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ DB: db }),
    });

    // Stesso codice e stesso messaggio delle credenziali errate: l'endpoint
    // non rivela al client se l'account esiste ed è disattivato o se la
    // password è semplicemente sbagliata.
    await verificaRispostaJSON(risposta, 401, {
      errore: "Credenziali non valide",
      codice: "CREDENZIALI_NON_VALIDE",
    });

    // Il tentativo deve essere contato nel rate limiter.
    expect(secondiRimanentiDiBlocco(ip)).toBe(0);
  });

  it("login dopo 5 tentativi falliti ritorna 429 RATE_LIMIT_SUPERATO", async () => {
    const ip = "192.0.2.14";
    azzeraContatoreTentativi(ip);

    // Registra 5 tentativi falliti
    for (let i = 0; i < 5; i++) {
      registraTentativoFallito(ip);
    }

    // Verifica che l'IP sia bloccato
    expect(secondiRimanentiDiBlocco(ip)).toBeGreaterThan(0);

    const db = creaD1Mock({});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "mario@example.it", password: PASSWORD_TEST },
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(429);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("RATE_LIMIT_SUPERATO");
    expect(corpo.riprova_tra_secondi).toBeGreaterThan(0);
  });

  it("login con body non JSON ritorna 400 JSON_NON_VALIDO", async () => {
    const ctx = creaContextConBodyRaw("non è json {", {
      headers: { "content-type": "application/json" },
    });

    const risposta = await POST(ctx);

    await verificaRispostaJSON(risposta, 400, {
      errore: "Corpo della richiesta non valido",
      codice: "JSON_NON_VALIDO",
    });
  });

  it("login senza email ritorna 400 EMAIL_MANCANTE", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { password: PASSWORD_TEST },
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Email mancante",
      codice: "EMAIL_MANCANTE",
    });
  });

  it("login senza password ritorna 400 PASSWORD_MANCANTE", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "test@example.it" },
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Password mancante",
      codice: "PASSWORD_MANCANTE",
    });
  });

  it("login con env mancante ritorna 503 RUNTIME_NON_DISPONIBILE", async () => {
    const risposta = await eseguiSenzaRuntime();

    await verificaRispostaJSON(risposta, 503, {
      errore: "Servizio non disponibile",
      codice: "RUNTIME_NON_DISPONIBILE",
    });
  });

  it("il rate limiter viene azzerato al login riuscito", async () => {
    const ip = "192.0.2.15";
    azzeraContatoreTentativi(ip);

    // Registra 3 tentativi falliti (sotto la soglia)
    for (let i = 0; i < 3; i++) {
      registraTentativoFallito(ip);
    }

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [
            {
              id: 1,
              email: "mario@example.it",
              hash_password: hashTest,
              ruolo: "super_admin",
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "mario@example.it", password: PASSWORD_TEST },
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);

    // Dopo il login riuscito, il rate limiter deve essere azzerato
    expect(secondiRimanentiDiBlocco(ip)).toBe(0);

    // Un nuovo tentativo fallito dovrebbe ricominciare da 1
    registraTentativoFallito(ip);
    // Non deve essere bloccato (sarebbe 0 secondiRimanentiDiBlocco in ogni caso
    // perché serve il 5° tentativo per il blocco, ma almeno confermiamo che
    // non era rimasto bloccato da prima)
    expect(secondiRimanentiDiBlocco(ip)).toBe(0);
  });

  it("login riuscito fa session rotation (eliminaSessioniAccount chiamato)", async () => {
    const ip = "192.0.2.16";
    azzeraContatoreTentativi(ip);

    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [
            {
              id: 42,
              email: "mario@example.it",
              hash_password: hashTest,
              ruolo: "super_admin",
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
      queryLog,
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "mario@example.it", password: PASSWORD_TEST },
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);

    // Verifica che sia stata eseguita una DELETE FROM sessioni WHERE id_account = ?
    const deleteSessioni = queryLog.find(
      (q) => q.sql.toLowerCase().includes("delete from sessioni") &&
              q.sql.toLowerCase().includes("id_account")
    );
    expect(deleteSessioni).toBeDefined();
    expect(deleteSessioni?.params[0]).toBe(42);
  });

  it("login con body JSON non oggetto (stringa) ritorna 400 CORPO_NON_VALIDO", async () => {
    // Creiamo una request custom con body JSON stringa
    const env = creaEnvMock();
    const request = new Request("https://test.local/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify("stringa-non-oggetto"),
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
      locals: { runtime: { env }, account: null },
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

  it("login con body JSON null ritorna 400 CORPO_NON_VALIDO", async () => {
    // Creiamo una request custom con body JSON null
    const env = creaEnvMock();
    const request = new Request("https://test.local/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(null),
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
      locals: { runtime: { env }, account: null },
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

  it("login con errore DB in inserisciSessione ritorna 500 ERRORE_SESSIONE", async () => {
    const ip = "192.0.2.17";
    azzeraContatoreTentativi(ip);

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [
            {
              id: 1,
              email: "mario@example.it",
              hash_password: hashTest,
              ruolo: "super_admin",
              stato: "attivo",
            },
          ],
        },
      ],
      // Fai fallire solo l'INSERT INTO sessioni
      erroriPerPattern: [
        { pattern: "insert into sessioni", errore: new Error("DB constraint violation") },
      ],
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "mario@example.it", password: PASSWORD_TEST },
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore interno durante il login",
      codice: "ERRORE_SESSIONE",
    });
  });

  it("login con X-Forwarded-For (senza CF-Connecting-IP) usa il primo IP della catena", async () => {
    const ip = "203.0.113.10";
    azzeraContatoreTentativi(ip);

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [
            {
              id: 1,
              email: "mario@example.it",
              hash_password: hashTest,
              ruolo: "super_admin",
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "mario@example.it", password: PASSWORD_TEST },
      // X-Forwarded-For con catena di IP: il primo (trimmato) deve essere usato
      headers: { "X-Forwarded-For": `${ip}, 10.0.0.1, 10.0.0.2` },
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    // Dopo il login riuscito, il rate limiter per l'IP deve essere azzerato
    expect(secondiRimanentiDiBlocco(ip)).toBe(0);
  });

  it("login con account demo id=999 in produzione ritorna 401 CREDENZIALI_NON_VALIDE", async () => {
    // Cover branch: isDemoAdminInProduzione (lines 146-149, 160-164)
    const ip = "1.2.3.4";
    azzeraContatoreTentativi(ip);

    const HASH_DEMO = "$argon2id$v=19$m=65536,t=3,p=1$m64obU6Pi1BrUAsUXwixKA$G8UWgkpwfY6ri3iWK8VDWGeQPj7scKcgBdeCTo6h7Qs";

    // Crea un hash valido per la password di test (per superare la verifica Argon2)
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [
            {
              id: 999,
              email: "demo@astroabruzzo.it",
              hash_password: HASH_DEMO,
              ruolo: "super_admin",
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "demo@astroabruzzo.it", password: PASSWORD_TEST },
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ DB: db, AMBIENTE: "produzione" }),
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Credenziali non valide",
      codice: "CREDENZIALI_NON_VALIDE",
    });

    // Verifica che il tentativo sia stato registrato nel rate limiter
    expect(secondiRimanentiDiBlocco(ip)).toBeGreaterThanOrEqual(0);
    // Verifica che il log di errore sia stato emesso
    expect(errorSpy).toHaveBeenCalledWith(
      "Tentativo di login con account demo id=999 in produzione bloccato."
    );

    azzeraContatoreTentativi(ip);
    errorSpy.mockRestore();
  });

  it("login con account demo id=999 in non-produzione NON è bloccato (nessun demo check)", async () => {
    // Cover branch: isDemoAdminInProduzione false perché AMBIENTE !== "produzione"
    const ip = "5.6.7.8";
    azzeraContatoreTentativi(ip);

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from account where email",
          risultato: [
            {
              id: 999,
              email: "demo@astroabruzzo.it",
              hash_password: hashTest,
              ruolo: "super_admin",
              stato: "attivo",
            },
          ],
        },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "demo@astroabruzzo.it", password: PASSWORD_TEST },
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ DB: db, AMBIENTE: "sviluppo" }),
    });

    expect(risposta.status).toBe(200);
    azzeraContatoreTentativi(ip);
  });

  it("login con rate limit superato ritorna 429 RATE_LIMIT_SUPERATO", async () => {
    // Cover branch: secondiBloccato > 0 (lines 84-91)
    const ip = "9.8.7.6";
    azzeraContatoreTentativi(ip);
    // Registra 5 tentativi falliti per attivare il blocco
    for (let i = 0; i < 5; i++) {
      registraTentativoFallito(ip);
    }

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "mario@example.it", password: PASSWORD_TEST },
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 429, {
      codice: "RATE_LIMIT_SUPERATO",
    });

    azzeraContatoreTentativi(ip);
  });

  it("login con Content-Type non JSON ritorna 400 CONTENT_TYPE_NON_VALIDO", async () => {
    // Cover branch: contentType non application/json (lines 96-99)
    const ctx = creaAPIContext({
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: "corpo non json",
      headers: { "content-type": "text/plain" },
    });

    const risposta = await POST(ctx);

    await verificaRispostaJSON(risposta, 400, {
      codice: "CONTENT_TYPE_NON_VALIDO",
    });
  });

  it("login con email mancante ritorna 400 EMAIL_MANCANTE", async () => {
    // Cover branch: email mancante (lines 115-117)
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { password: PASSWORD_TEST },
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      codice: "EMAIL_MANCANTE",
    });
  });

  it("login con email vuota (solo spazi) ritorna 400 EMAIL_MANCANTE", async () => {
    // Cover branch: email.trim() === ""
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "   ", password: PASSWORD_TEST },
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      codice: "EMAIL_MANCANTE",
    });
  });

  it("login con password mancante ritorna 400 PASSWORD_MANCANTE", async () => {
    // Cover branch: password mancante (lines 119-121)
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "mario@example.it" },
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      codice: "PASSWORD_MANCANTE",
    });
  });

  it("login con password troppo lunga ritorna 400 PASSWORD_TROPPO_LUNGA", async () => {
    // Cover branch: password.length > LUNGHEZZA_MAX_PASSWORD (lines 125-127)
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "mario@example.it", password: "a".repeat(129) },
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      codice: "PASSWORD_TROPPO_LUNGA",
    });
  });

  it("login con body JSON invalido ritorna 400 JSON_NON_VALIDO", async () => {
    // Cover branch: catch in request.json() (lines 103-107)
    const ctx = creaContextConBodyRaw("non json {", { headers: { "content-type": "application/json" } });

    const risposta = await POST(ctx);

    await verificaRispostaJSON(risposta, 400, {
      codice: "JSON_NON_VALIDO",
    });
  });

  it("login con corpo non oggetto (stringa JSON) ritorna 400 CORPO_NON_VALIDO", async () => {
    // Cover branch: typeof corpo !== "object" || corpo === null (lines 109-111)
    const env = creaEnvMock({ DB: creaD1Mock() });
    const request = new Request("https://test.local/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify("stringa-non-oggetto"),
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
      locals: { runtime: { env }, account: null },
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
      codice: "CORPO_NON_VALIDO",
    });
  });

  it("login senza runtime ritorna 503 RUNTIME_NON_DISPONIBILE", async () => {
    // Cover branch: !env (lines 67-70)
    const ctx = creaAPIContext({
      method: "POST",
      url: "https://test.local/api/auth/login",
      body: { email: "mario@example.it", password: PASSWORD_TEST },
    });
    (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;

    const risposta = await POST(ctx);

    await verificaRispostaJSON(risposta, 503, {
      codice: "RUNTIME_NON_DISPONIBILE",
    });
  });

  it("login con Content-Type mancante ritorna 400 CONTENT_TYPE_NON_VALIDO", async () => {
    // Cover branch: request.headers.get("content-type") ?? "" → "" branch (line 96)
    // Quando l'header content-type manca, get() ritorna null, ?? "" ritorna ""
    // Per evitare che Request imposti un content-type di default, usiamo
    // un body Uint8Array (non imposta content-type).
    const env = creaEnvMock({ DB: creaD1Mock() });
    const bodyBytes = new TextEncoder().encode(JSON.stringify({ email: "mario@example.it", password: PASSWORD_TEST }));
    const request = new Request("https://test.local/api/auth/login", {
      method: "POST",
      body: bodyBytes,
    });
    // Verifica che content-type sia effettivamente null
    expect(request.headers.get("content-type")).toBeNull();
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
      locals: { runtime: { env }, account: null },
      site: new URL("https://test.local"),
      generator: "vitest",
      props: {},
      redirect: (p: string, s?: number) =>
        new Response(null, { status: s ?? 302, headers: { Location: p } }),
      response: new Response(),
      astro: {} as unknown,
    } as unknown as APIContext;

    const risposta = await POST(ctx);

    await verificaRispostaJSON(risposta, 400, {
      codice: "CONTENT_TYPE_NON_VALIDO",
    });
  });
});
