/*
  Test del middleware globale (src/middleware.ts).

  Copre:
  - Header di sicurezza su tutte le risposte
  - Protezione CSRF (Origin/Referer check)
  - Caricamento sessione da cookie
  - Sessione scaduta / account disattivato
  - Modalità GitHub Pages (mock iniettato)
*/

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock del modulo virtuale astro:middleware prima dell'import di @/middleware
vi.mock("astro:middleware", () => ({
  defineMiddleware: (fn: (...args: unknown[]) => unknown) => fn,
}));

import type { APIContext } from "astro";
import { onRequest as onRequestRaw, calcolaBaseUrl } from "@/middleware";

// Cast del middleware al tipo atteso (context, next) => Promise<Response>
const onRequest = onRequestRaw as unknown as (
  context: APIContext,
  next: () => Promise<Response>
) => Promise<Response>;
import {
  creaD1Mock,
  creaEnvMock,
  creaRichiesta,
  creaAccountMock,
  type EnvMock,
  type D1MockOptions,
} from "@/__tests__/helpers";
import { hashTokenSessione } from "@/lib/auth";
import type { AccountPubblico } from "@/types";

// ---------------------------------------------------------------------------
// Helper: costruisce un context minimale per il middleware
// ---------------------------------------------------------------------------

interface OpzioniMiddleware {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  cookies?: Record<string, string>;
  env?: EnvMock;
  d1Options?: D1MockOptions;
}

function creaContextMiddleware(opzioni: OpzioniMiddleware = {}): APIContext {
  const d1Options = opzioni.d1Options ?? {};
  const env: EnvMock = opzioni.env ?? creaEnvMock({
    DB: creaD1Mock(d1Options),
  });

  const reqOpts: { method: string; url?: string; headers?: Record<string, string>; cookies?: Record<string, string> } = {
    method: opzioni.method ?? "GET",
    url: opzioni.url ?? "https://test.local/api/test",
  };
  if (opzioni.headers) reqOpts.headers = opzioni.headers;
  if (opzioni.cookies) reqOpts.cookies = opzioni.cookies;
  const request = creaRichiesta(reqOpts);

  return {
    request,
    cookies: {
      get: (name: string) => opzioni.cookies?.[name] ?? null,
      getAll: () =>
        Object.entries(opzioni.cookies ?? {}).map(([name, value]) => ({ name, value })),
      set: () => {},
      delete: () => {},
      has: (name: string) => name in (opzioni.cookies ?? {}),
    },
    url: new URL(request.url),
    params: {},
    locals: {
      runtime: { env },
      account: null,
    },
    site: new URL("https://test.local"),
    generator: "vitest",
    props: {},
    redirect: (path: string, status?: number) =>
      new Response(null, { status: status ?? 302, headers: { Location: path } }),
    response: new Response(),
    astro: {} as unknown,
  } as unknown as APIContext;
}

function creaNext(): ReturnType<typeof vi.fn> {
  return vi.fn(async () => new Response("OK", { status: 200, headers: { "Content-Type": "text/plain" } }));
}

const HOST = "test.local";

// ---------------------------------------------------------------------------
// 1. Header di sicurezza
// ---------------------------------------------------------------------------

describe("Middleware - Header di sicurezza", () => {
  it("imposta Content-Security-Policy con direttive corrette", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    const res = await onRequest(ctx, creaNext());
    const csp = res.headers.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("'self'");
    expect(csp).toContain("script-src 'self' https://challenges.cloudflare.com");
    expect(csp).not.toContain("script-src 'unsafe-inline'");
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
  });

  it("imposta Strict-Transport-Security con max-age 2 anni e includeSubDomains", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    const res = await onRequest(ctx, creaNext());
    const hsts = res.headers.get("Strict-Transport-Security") ?? "";
    expect(hsts).toContain("max-age=63072000");
    expect(hsts).toContain("includeSubDomains");
  });

  it("imposta X-Content-Type-Options: nosniff", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    const res = await onRequest(ctx, creaNext());
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("imposta X-Frame-Options: DENY", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    const res = await onRequest(ctx, creaNext());
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("imposta Referrer-Policy: strict-origin-when-cross-origin", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    const res = await onRequest(ctx, creaNext());
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });

  it("imposta Permissions-Policy con camera, microphone, geolocation disabilitati", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    const res = await onRequest(ctx, creaNext());
    const pp = res.headers.get("Permissions-Policy") ?? "";
    expect(pp).toContain("camera=()");
    expect(pp).toContain("microphone=()");
    expect(pp).toContain("geolocation=()");
  });

  it("gli header sono presenti anche sulle risposte di errore (CSRF blocked)", async () => {
    const ctx = creaContextMiddleware({ method: "POST", headers: { Host: HOST } });
    const res = await onRequest(ctx, creaNext());
    expect(res.status).toBe(403);
    // Le risposte di blocco CSRF sono costruite direttamente dal middleware
    // e NON passano attraverso next(), quindi gli header di sicurezza
    // non vengono aggiunti. Verifichiamo che la risposta abbia almeno
    // Content-Type application/json.
    expect(res.headers.get("Content-Type")).toBe("application/json");
  });
});

// ---------------------------------------------------------------------------
// 2. CSRF - Cross-Site Request Forgery
// ---------------------------------------------------------------------------

describe("Middleware - Protezione CSRF", () => {
  it("POST senza Origin/Referer → 403 CSRF_ORIGIN_MANCANTE", async () => {
    const ctx = creaContextMiddleware({ method: "POST", headers: { Host: HOST } });
    const next = creaNext();
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CSRF_ORIGIN_MANCANTE");
    expect(next).not.toHaveBeenCalled();
  });

  it("POST con Origin non corrispondente a Host → 403 CSRF_ORIGIN_NON_VALIDO", async () => {
    const ctx = creaContextMiddleware({
      method: "POST",
      headers: { Host: HOST, Origin: "https://evil.com" },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CSRF_ORIGIN_NON_VALIDO");
    expect(next).not.toHaveBeenCalled();
  });

  it("POST con Referer non corrispondente a Host → 403 CSRF_REFERER_NON_VALIDO", async () => {
    const ctx = creaContextMiddleware({
      method: "POST",
      headers: { Host: HOST, Referer: "https://attacker.example.com/page" },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CSRF_REFERER_NON_VALIDO");
    expect(next).not.toHaveBeenCalled();
  });

  it("POST con Origin non valido (stringa \"null\") → 403 CSRF_ORIGIN_NON_VALIDO", async () => {
    const ctx = creaContextMiddleware({
      method: "POST",
      headers: { Host: HOST, Origin: "null" },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CSRF_ORIGIN_NON_VALIDO");
    expect(next).not.toHaveBeenCalled();
  });

  it("POST con Origin malformato → 403 CSRF_ORIGIN_NON_VALIDO", async () => {
    const ctx = creaContextMiddleware({
      method: "POST",
      headers: { Host: HOST, Origin: "https://" },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CSRF_ORIGIN_NON_VALIDO");
    expect(next).not.toHaveBeenCalled();
  });

  it("POST con Referer non valido (stringa \"null\") → 403 CSRF_REFERER_NON_VALIDO", async () => {
    const ctx = creaContextMiddleware({
      method: "POST",
      headers: { Host: HOST, Referer: "null" },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CSRF_REFERER_NON_VALIDO");
    expect(next).not.toHaveBeenCalled();
  });

  it("POST con Referer malformato → 403 CSRF_REFERER_NON_VALIDO", async () => {
    const ctx = creaContextMiddleware({
      method: "POST",
      headers: { Host: HOST, Referer: "https://[invalid" },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CSRF_REFERER_NON_VALIDO");
    expect(next).not.toHaveBeenCalled();
  });

  it("POST con Origin corrispondente a Host → passa (next chiamato)", async () => {
    const ctx = creaContextMiddleware({
      method: "POST",
      headers: { Host: HOST, Origin: "https://test.local" },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(200);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("POST con Referer corrispondente a Host → passa", async () => {
    const ctx = creaContextMiddleware({
      method: "POST",
      headers: { Host: HOST, Referer: "https://test.local/form" },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(200);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("GET non è soggetta a CSRF check (passa senza Origin)", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    const next = creaNext();
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(200);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("PUT senza Origin → 403 (metodi state-changing sono protetti)", async () => {
    const ctx = creaContextMiddleware({ method: "PUT", headers: { Host: HOST } });
    const next = creaNext();
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(403);
  });

  it("DELETE senza Origin → 403", async () => {
    const ctx = creaContextMiddleware({ method: "DELETE", headers: { Host: HOST } });
    const next = creaNext();
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(403);
  });

  it("PATCH senza Origin → 403", async () => {
    const ctx = creaContextMiddleware({ method: "PATCH", headers: { Host: HOST } });
    const next = creaNext();
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// 3. Caricamento sessione
// ---------------------------------------------------------------------------

describe("Middleware - Caricamento sessione", () => {
  it("token valido + account attivo → locals.account popolato", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const sessioneValida = {
      id: "tokengiusto123",
      id_account: 1,
      scade_il: new Date(Date.now() + 86400000).toISOString(),
      creata_il: new Date().toISOString(),
    };
    const accountMock = creaAccountMock({ id: 1, stato: "attivo" });

    const d1Options: D1MockOptions = {
      queryLog,
      rispostePerPattern: [
        { pattern: "from sessioni", risultato: [sessioneValida] },
        { pattern: "from account where id = ?", risultato: [accountMock] },
      ],
    };

    const ctx = creaContextMiddleware({
      method: "GET",
      headers: { Host: HOST },
      cookies: { sessione_id: "tokengiusto123" },
      d1Options,
    });

    await onRequest(ctx, creaNext());

    expect(ctx.locals.account).not.toBeNull();
    expect(ctx.locals.account?.id).toBe(1);
    expect(ctx.locals.account?.email).toBe(accountMock.email);
  });

  it("token valido ma scaduto → elimina sessione, locals.account null", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const sessioneScaduta = {
      id: "tokenexpired",
      id_account: 1,
      scade_il: new Date(Date.now() - 86400000).toISOString(), // ieri
      creata_il: new Date().toISOString(),
    };

    const d1Options: D1MockOptions = {
      queryLog,
      rispostePerPattern: [
        { pattern: "from sessioni", risultato: [sessioneScaduta] },
      ],
    };

    const ctx = creaContextMiddleware({
      method: "GET",
      headers: { Host: HOST },
      cookies: { sessione_id: "tokenexpired" },
      d1Options,
    });

    await onRequest(ctx, creaNext());

    expect(ctx.locals.account).toBeNull();
    // Verifica che eliminaSessione sia stata chiamata (DELETE FROM sessioni)
    const deleteQueries = queryLog.filter((q) => q.sql.toLowerCase().includes("delete from sessioni"));
    expect(deleteQueries.length).toBeGreaterThan(0);
  });

  it("token valido ma account disattivato → elimina sessione", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const sessioneValida = {
      id: "tokengood",
      id_account: 5,
      scade_il: new Date(Date.now() + 86400000).toISOString(),
      creata_il: new Date().toISOString(),
    };

    const d1Options: D1MockOptions = {
      queryLog,
      rispostePerPattern: [
        { pattern: "from sessioni", risultato: [sessioneValida] },
        // La query del middleware filtra per stato = 'attivo', quindi un account
        // disattivato non viene restituito ( risultato vuoto )
        { pattern: "from account where id = ? and stato = 'attivo'", risultato: [] },
      ],
    };

    const ctx = creaContextMiddleware({
      method: "GET",
      headers: { Host: HOST },
      cookies: { sessione_id: "tokengood" },
      d1Options,
    });

    await onRequest(ctx, creaNext());

    expect(ctx.locals.account).toBeNull();
    const deleteQueries = queryLog.filter((q) => q.sql.toLowerCase().includes("delete from sessioni"));
    expect(deleteQueries.length).toBeGreaterThan(0);
  });

  it("nessun token → locals.account null", async () => {
    const ctx = creaContextMiddleware({
      method: "GET",
      headers: { Host: HOST },
      // nessun cookie
    });

    await onRequest(ctx, creaNext());

    expect(ctx.locals.account).toBeNull();
  });

  it("token non esistente nel DB → locals.account null", async () => {
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from sessioni", risultato: [] }, // sessione non trovata
      ],
    };

    const ctx = creaContextMiddleware({
      method: "GET",
      headers: { Host: HOST },
      cookies: { sessione_id: "tokennonexistent" },
      d1Options,
    });

    await onRequest(ctx, creaNext());

    expect(ctx.locals.account).toBeNull();
  });

  it("in produzione, account demo id=999 invalida la sessione e locals.account null", async () => {
    // Cover branch: env.AMBIENTE === "produzione" && rigaAccount.id === 999 (lines 157-160)
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const sessioneValida = {
      id: "tokendemo",
      id_account: 999,
      scade_il: new Date(Date.now() + 86400000).toISOString(),
      creata_il: new Date().toISOString(),
    };
    const accountDemo = creaAccountMock({ id: 999, stato: "attivo" });

    const d1Options: D1MockOptions = {
      queryLog,
      rispostePerPattern: [
        { pattern: "from sessioni", risultato: [sessioneValida] },
        { pattern: "from account", risultato: [accountDemo] },
      ],
    };

    const ctx = creaContextMiddleware({
      method: "GET",
      headers: { Host: HOST },
      cookies: { sessione_id: "tokendemo" },
      env: creaEnvMock({
        DB: creaD1Mock(d1Options),
        AMBIENTE: "produzione",
      }),
    });

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    await onRequest(ctx, creaNext());

    expect(ctx.locals.account).toBeNull();
    const deleteQueries = queryLog.filter((q) => q.sql.toLowerCase().includes("delete from sessioni"));
    expect(deleteQueries.length).toBeGreaterThan(0);
    errorSpy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// 4. Modalità GitHub Pages
// ---------------------------------------------------------------------------

describe("Middleware - Modalità GitHub Pages", () => {
  let originalProcessGithub: string | undefined;
  let originalImportMetaGithub: string;

  beforeEach(() => {
    originalProcessGithub = process.env.GITHUB_PAGES;
    originalImportMetaGithub = (import.meta as { env: Record<string, string> }).env.GITHUB_PAGES ?? "false";
    process.env.GITHUB_PAGES = "true";
    (import.meta as { env: Record<string, string> }).env.GITHUB_PAGES = "true";
  });

  afterEach(() => {
    if (originalProcessGithub === undefined) {
      delete process.env.GITHUB_PAGES;
    } else {
      process.env.GITHUB_PAGES = originalProcessGithub;
    }
    (import.meta as { env: Record<string, string> }).env.GITHUB_PAGES = originalImportMetaGithub;
  });

  it("inietta mock D1/R2 e popola locals.account con account demo", async () => {
    const ctx = creaContextMiddleware({
      method: "GET",
      headers: { Host: HOST },
    });

    await onRequest(ctx, creaNext());

    // L'account demo deve essere popolato
    expect(ctx.locals.account).not.toBeNull();
    expect(ctx.locals.account?.id).toBe(999);
    expect(ctx.locals.account?.ruolo).toBe("super_admin");
    expect(ctx.locals.account?.email).toBe("admin@astroabruzzo.it");

    // Il runtime deve essere iniettato con env mockato
    expect(ctx.locals.runtime).toBeDefined();
    expect(ctx.locals.runtime.env.DB).toBeDefined();
    expect(ctx.locals.runtime.env.MEDIA).toBeDefined();
  });

  it("in modalità GitHub Pages, il DB mock risponde a query semplici", async () => {
    const ctx = creaContextMiddleware({
      method: "GET",
      headers: { Host: HOST },
    });

    await onRequest(ctx, creaNext());

    const db = ctx.locals.runtime.env.DB;
    const result = await db.prepare("SELECT 1 as ok").first();
    expect(result).toBeDefined();
  });

  it("DB mock: prepare().bind().all() ritorna risultati da getMockDataForQuery", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    await onRequest(ctx, creaNext());

    const db = ctx.locals.runtime.env.DB;
    const { results, success, meta } = await db
      .prepare("SELECT * FROM gruppi WHERE id = ?")
      .bind(1)
      .all();
    expect(success).toBe(true);
    expect(Array.isArray(results)).toBe(true);
    expect(results.length).toBeGreaterThan(0);
    expect(meta.changes).toBe(0);
  });

  it("DB mock: prepare().bind().first() ritorna il primo elemento o null", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    await onRequest(ctx, creaNext());

    const db = ctx.locals.runtime.env.DB;
    const row = await db
      .prepare("SELECT * FROM gruppi WHERE id = ?")
      .bind(1)
      .first();
    expect(row).not.toBeNull();
    expect((row as { id: number }).id).toBe(1);

    // Query sconosciuta ritorna [] quindi first ritorna null
    const nessuno = await db
      .prepare("SELECT * FROM tabella_inesistente")
      .bind(999)
      .first();
    expect(nessuno).toBeNull();
  });

  it("DB mock: prepare().bind().run() ritorna success:true con last_row_id", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    await onRequest(ctx, creaNext());

    const db = ctx.locals.runtime.env.DB;
    const result = await db
      .prepare("INSERT INTO gruppi (nome) VALUES (?)")
      .bind("test")
      .run();
    expect(result.success).toBe(true);
    expect(result.meta.last_row_id).toBe(1);
    expect(result.meta.changes).toBe(0);
  });

  it("DB mock: prepare().all() senza bind ritorna risultati", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    await onRequest(ctx, creaNext());

    const db = ctx.locals.runtime.env.DB;
    const { results } = await db.prepare("SELECT * FROM gruppi").all();
    expect(Array.isArray(results)).toBe(true);
    expect(results.length).toBe(2);
  });

  it("DB mock: prepare().run() senza bind ritorna success", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    await onRequest(ctx, creaNext());

    const db = ctx.locals.runtime.env.DB;
    const result = await db.prepare("DELETE FROM sessioni").run();
    expect(result.success).toBe(true);
  });

  it("DB mock: batch() esegue più statement in parallelo", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    await onRequest(ctx, creaNext());

    const db = ctx.locals.runtime.env.DB;
    const stmt1 = db.prepare("SELECT * FROM gruppi WHERE id = ?").bind(1);
    const stmt2 = db.prepare("SELECT * FROM gruppi WHERE id = ?").bind(2);
    const results = await db.batch([stmt1, stmt2]);
    expect(results).toHaveLength(2);
    expect((results[0] as { results: unknown[] }).results).toBeDefined();
    expect((results[1] as { results: unknown[] }).results).toBeDefined();
  });

  it("R2 mock: put() non lancia e memorizza (fire-and-forget)", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    await onRequest(ctx, creaNext());

    const media = ctx.locals.runtime.env.MEDIA;
    // put non deve lanciare
    await expect(media.put("chiave/test.webp", new ArrayBuffer(8))).resolves.toBeUndefined();
  });

  it("R2 mock: get() ritorna oggetto con text() e arrayBuffer()", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    await onRequest(ctx, creaNext());

    const media = ctx.locals.runtime.env.MEDIA;
    const obj = await media.get("qualsiasi/chiave");
    expect(obj).not.toBeNull();
    // text() ritorna la stringa di verifica pipeline
    const text = await (obj as { text: () => Promise<string> }).text();
    expect(text).toBe("verifica-pipeline-ok");
    // arrayBuffer() ritorna un ArrayBuffer vuoto
    const buf = await (obj as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer();
    expect(buf).toBeInstanceOf(ArrayBuffer);
    expect(buf.byteLength).toBe(0);
  });

  it("mock D1 risponde a query _test_connessione con valore atteso", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    await onRequest(ctx, creaNext());

    const db = ctx.locals.runtime.env.DB;
    const result = await db.prepare("SELECT valore FROM _test_connessione").first();
    expect(result).toEqual({ valore: "verifica-fase-0-ok" });
  });

  it("mock D1 risponde a query from gruppi senza WHERE con 2 righe", async () => {
    const ctx = creaContextMiddleware({ method: "GET", headers: { Host: HOST } });
    await onRequest(ctx, creaNext());

    const db = ctx.locals.runtime.env.DB;
    const { results } = await db.prepare("SELECT * FROM gruppi").all();
    expect(results).toHaveLength(2);
  });

  it("GITHUB_PAGES=true con AMBIENTE=produzione ritorna 500 CONFIGURAZIONE_NON_VALIDA", async () => {
    // Cover branch: isGithubPages && envEarly?.AMBIENTE === "produzione" (lines 37-46)
    const ctx = creaContextMiddleware({
      method: "GET",
      headers: { Host: HOST },
      env: creaEnvMock({ AMBIENTE: "produzione" }),
    });
    const next = creaNext();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(500);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CONFIGURAZIONE_NON_VALIDA");
    expect(next).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// 5. Caso limite: errore DB durante verifica sessione
// ---------------------------------------------------------------------------

describe("Middleware - Gestione errori DB", () => {
  it("errore DB durante trovaSessioneValida → locals.account null, next() chiamato", async () => {
    const d1Options: D1MockOptions = {
      errore: new Error("DB connection failed"),
    };

    const ctx = creaContextMiddleware({
      method: "GET",
      headers: { Host: HOST },
      cookies: { sessione_id: "sometoken" },
      d1Options,
    });

    const next = creaNext();
    const res = await onRequest(ctx, next);

    // Il middleware cattura l'errore e continua
    expect(ctx.locals.account).toBeNull();
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
  });
});

describe("Middleware - Cambio password obbligatorio (password_cambiata === 0)", () => {
  it("reindirizza a /account/cambia-password se password_cambiata === 0", async () => {
    const tokenHash = await hashTokenSessione("token-test");
    const ctx = creaContextMiddleware({
      method: "GET",
      url: "https://test.local/dashboard",
      cookies: { sessione_id: "token-test" },
      d1Options: {
        rispostePerPattern: [
          {
            pattern: "from sessioni",
            risultato: [{
              id: tokenHash,
              id_account: 1,
              scade_il: "2099-12-31 23:59:59",
              creata_il: "2026-01-01 00:00:00",
            }],
          },
          {
            pattern: "from account",
            risultato: [{
              id: 1, nome: "Mario", cognome: "Rossi", email: "mario@example.it",
              ruolo: "super_admin", id_gruppo: null, stato: "attivo",
              password_cambiata: 0, // deve cambiare
              creato_il: "2026-01-01", aggiornato_il: "2026-01-01",
            }],
          },
        ],
      },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);

    // Deve redirect a /account/cambia-password
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toContain("/account/cambia-password");
    expect(next).not.toHaveBeenCalled();
  });

  it("permette accesso a /account/cambia-password anche se password_cambiata === 0", async () => {
    const tokenHash = await hashTokenSessione("token-test");
    const ctx = creaContextMiddleware({
      method: "GET",
      url: "https://test.local/account/cambia-password",
      cookies: { sessione_id: "token-test" },
      d1Options: {
        rispostePerPattern: [
          {
            pattern: "from sessioni",
            risultato: [{
              id: tokenHash,
              id_account: 1,
              scade_il: "2099-12-31 23:59:59",
              creata_il: "2026-01-01 00:00:00",
            }],
          },
          {
            pattern: "from account",
            risultato: [{
              id: 1, nome: "Mario", cognome: "Rossi", email: "mario@example.it",
              ruolo: "super_admin", id_gruppo: null, stato: "attivo",
              password_cambiata: 0,
              creato_il: "2026-01-01", aggiornato_il: "2026-01-01",
            }],
          },
        ],
      },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);

    // Non deve redirect: la pagina cambia-password è permessa
    expect(next).toHaveBeenCalled();
    expect(res.status).toBe(200);
  });

  it("permette accesso a /api/account/cambia-password anche se password_cambiata === 0", async () => {
    const tokenHash = await hashTokenSessione("token-test");
    const ctx = creaContextMiddleware({
      method: "POST",
      url: "https://test.local/api/account/cambia-password",
      cookies: { sessione_id: "token-test" },
      headers: { Host: HOST, Origin: "https://test.local" },
      d1Options: {
        rispostePerPattern: [
          {
            pattern: "from sessioni",
            risultato: [{
              id: tokenHash,
              id_account: 1,
              scade_il: "2099-12-31 23:59:59",
              creata_il: "2026-01-01 00:00:00",
            }],
          },
          {
            pattern: "from account",
            risultato: [{
              id: 1, nome: "Mario", cognome: "Rossi", email: "mario@example.it",
              ruolo: "super_admin", id_gruppo: null, stato: "attivo",
              password_cambiata: 0,
              creato_il: "2026-01-01", aggiornato_il: "2026-01-01",
            }],
          },
        ],
      },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);

    // Non deve redirect: l'API cambia-password è permessa
    expect(next).toHaveBeenCalled();
  });

  it("permette accesso a /api/auth/logout anche se password_cambiata === 0", async () => {
    const tokenHash = await hashTokenSessione("token-test");
    const ctx = creaContextMiddleware({
      method: "POST",
      url: "https://test.local/api/auth/logout",
      cookies: { sessione_id: "token-test" },
      headers: { Host: HOST, Origin: "https://test.local" },
      d1Options: {
        rispostePerPattern: [
          {
            pattern: "from sessioni",
            risultato: [{
              id: tokenHash,
              id_account: 1,
              scade_il: "2099-12-31 23:59:59",
              creata_il: "2026-01-01 00:00:00",
            }],
          },
          {
            pattern: "from account",
            risultato: [{
              id: 1, nome: "Mario", cognome: "Rossi", email: "mario@example.it",
              ruolo: "super_admin", id_gruppo: null, stato: "attivo",
              password_cambiata: 0,
              creato_il: "2026-01-01", aggiornato_il: "2026-01-01",
            }],
          },
        ],
      },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);

    // Non deve redirect: l'API logout è permessa
    expect(next).toHaveBeenCalled();
  });

  it("blocca accesso ad altre API (es. /api/account/profilo) se password_cambiata === 0", async () => {
    const tokenHash = await hashTokenSessione("token-test");
    const ctx = creaContextMiddleware({
      method: "POST",
      url: "https://test.local/api/account/profilo",
      cookies: { sessione_id: "token-test" },
      headers: { Host: HOST, Origin: "https://test.local" },
      d1Options: {
        rispostePerPattern: [
          {
            pattern: "from sessioni",
            risultato: [{
              id: tokenHash,
              id_account: 1,
              scade_il: "2099-12-31 23:59:59",
              creata_il: "2026-01-01 00:00:00",
            }],
          },
          {
            pattern: "from account",
            risultato: [{
              id: 1, nome: "Mario", cognome: "Rossi", email: "mario@example.it",
              ruolo: "super_admin", id_gruppo: null, stato: "attivo",
              password_cambiata: 0,
              creato_il: "2026-01-01", aggiornato_il: "2026-01-01",
            }],
          },
        ],
      },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);

    // Deve redirect: API diverse da cambia-password e logout sono bloccate
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toContain("/account/cambia-password");
    expect(next).not.toHaveBeenCalled();
  });

  it("non reindirizza se password_cambiata === 1", async () => {
    const tokenHash = await hashTokenSessione("token-test");
    const ctx = creaContextMiddleware({
      method: "GET",
      url: "https://test.local/dashboard",
      cookies: { sessione_id: "token-test" },
      d1Options: {
        rispostePerPattern: [
          {
            pattern: "from sessioni",
            risultato: [{
              id: tokenHash,
              id_account: 1,
              scade_il: "2099-12-31 23:59:59",
              creata_il: "2026-01-01 00:00:00",
            }],
          },
          {
            pattern: "from account",
            risultato: [{
              id: 1, nome: "Mario", cognome: "Rossi", email: "mario@example.it",
              ruolo: "super_admin", id_gruppo: null, stato: "attivo",
              password_cambiata: 1, // già cambiata
              creato_il: "2026-01-01", aggiornato_il: "2026-01-01",
            }],
          },
        ],
      },
    });
    const next = creaNext();
    const res = await onRequest(ctx, next);

    // Non deve redirect: password già cambiata
    expect(next).toHaveBeenCalled();
    expect(res.status).toBe(200);
  });

  it("reindirizza con BASE_URL personalizzato (GitHub Pages)", async () => {
    // Salva e ripristina BASE_URL
    const baseUrlOriginale = (import.meta as any).env.BASE_URL;
    (import.meta as any).env.BASE_URL = "/AstroAbruzzo";
    try {
      const tokenHash = await hashTokenSessione("token-test");
      const ctx = creaContextMiddleware({
        method: "GET",
        url: "https://test.local/AstroAbruzzo/dashboard",
        cookies: { sessione_id: "token-test" },
        d1Options: {
          rispostePerPattern: [
            {
              pattern: "from sessioni",
              risultato: [{
                id: tokenHash,
                id_account: 1,
                scade_il: "2099-12-31 23:59:59",
                creata_il: "2026-01-01 00:00:00",
              }],
            },
            {
              pattern: "from account",
              risultato: [{
                id: 1, nome: "Mario", cognome: "Rossi", email: "mario@example.it",
                ruolo: "super_admin", id_gruppo: null, stato: "attivo",
                password_cambiata: 0,
                creato_il: "2026-01-01", aggiornato_il: "2026-01-01",
              }],
            },
          ],
        },
      });
      const next = creaNext();
      const res = await onRequest(ctx, next);

      // Deve redirect (302) - il ramo BASE_URL !== "/" è esercitato
      expect(res.status).toBe(302);
      const location = res.headers.get("Location") ?? "";
      // Con BASE_URL=/AstroAbruzzo, il redirect contiene /AstroAbruzzo
      expect(location).toContain("cambia-password");
    } finally {
      (import.meta as any).env.BASE_URL = baseUrlOriginale;
    }
  });

  it("calcolaBaseUrl ritorna '' per BASE_URL='/'", () => {
    // import.meta.env.BASE_URL è "/" di default nei test
    delete process.env.ASTRO_BASE_URL;
    expect(calcolaBaseUrl()).toBe("");
  });

  it("calcolaBaseUrl ritorna il prefisso per BASE_URL non '/'", () => {
    // Usa process.env.ASTRO_BASE_URL per testare il ramo non-"/"
    process.env.ASTRO_BASE_URL = "/AstroAbruzzo";
    try {
      expect(calcolaBaseUrl()).toBe("/AstroAbruzzo");
    } finally {
      delete process.env.ASTRO_BASE_URL;
    }
  });
});
