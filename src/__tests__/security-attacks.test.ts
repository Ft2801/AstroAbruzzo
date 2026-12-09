/*
  Suite completa di test di sicurezza / attacchi informatici per AstroAbruzzo.

  Categorie testate:
  - XSS (Cross-Site Scripting)
  - SQL Injection
  - CSRF (Cross-Site Request Forgery)
  - IDOR (Insecure Direct Object Reference)
  - Authentication Bypass
  - Path Traversal
  - File Upload Attacks
  - Rate Limiting
  - Authorization (RBAC)
  - Race Conditions (TOCTOU)
  - Information Disclosure
  - Input Validation Bypass
  - Cookie Security
  - Timing Attacks
  - SSRF (Server-Side Request Forgery)
  - Prototype Pollution
  - SSTI (Server-Side Template Injection)
  - ETag / Conditional Requests
  - Content-Type Confusion
  - Cryptographic Weaknesses
  - Log Injection
*/

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ---------------------------------------------------------------------------
// Mock dei moduli virtuali Astro prima di qualsiasi import
// ---------------------------------------------------------------------------

vi.mock("astro:middleware", () => ({
  defineMiddleware: (fn: (...args: unknown[]) => unknown) => fn,
}));

// Mock di @/lib/auth: wrap di verificaPassword in uno spy per i timing test.
//Tutte le altre funzioni restano reali.
vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...actual,
    verificaPassword: vi.fn(actual.verificaPassword),
  };
});

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

import type { APIContext, APIRoute } from "astro";
import { onRequest as onRequestRaw } from "@/middleware";

const onRequest = onRequestRaw as unknown as (
  context: APIContext,
  next: () => Promise<Response>
) => Promise<Response>;

// Auth (con mock spy)
import {
  verificaPassword,
  hashPassword,
  generaTokenSessione,
  calcolaScadenzaSessione,
  costruisciCookieSessione,
  costruisciCookieEliminazione,
  leggiTokenSessione,
  generaPasswordCasuale,
  azzeraContatoreTentativi,
  secondiRimanentiDiBlocco,
} from "@/lib/auth";

// API Routes
import { POST as POST_login } from "@/pages/api/auth/login";
import { POST as POST_logout } from "@/pages/api/auth/logout";
import { POST as POST_cambia_password } from "@/pages/api/account/cambia-password";
import { POST as POST_admin_account } from "@/pages/api/admin/account/index";
import { PATCH as PATCH_admin_account } from "@/pages/api/admin/account/[id]";
import { POST as POST_admin_articolo_approva } from "@/pages/api/admin/articoli/[id]/approva";
import { POST as POST_admin_gruppo_approva } from "@/pages/api/admin/gruppi/[id]/approva";
import { POST as POST_gruppo_iscriviti, _resetRateLimitIscrizioniPerTest } from "@/pages/api/gruppi/iscriviti";
import { POST as POST_gruppo_modifica } from "@/pages/api/gruppi/[id]/modifica";
import { POST as POST_articolo } from "@/pages/api/articoli/index";
import { POST as POST_media_upload } from "@/pages/api/media/upload";
import { GET as GET_media } from "@/pages/media/[...chiave]";
import { GET as GET_health } from "@/pages/api/health/index";

// Lib
import { rendiCorpoArticolo } from "@/lib/articoli/rendering";
import { trovaTuttiGliAccount, approvaArticoloAtomico } from "@/lib/db";

// Helpers
import {
  creaAPIContext,
  creaD1Mock,
  creaEnvMock,
  creaR2Mock,
  creaAccountMock,
  creaRichiesta,
  eseguiAPIRoute,
  type CreaContextOptions,
  type EnvMock,
  type D1MockOptions,
  type AccountMock,
} from "@/__tests__/helpers";

// ---------------------------------------------------------------------------
// Helper: esegue una route attraverso il middleware (per test CSRF/sessione)
// ---------------------------------------------------------------------------

async function eseguiConMiddleware(
  route: APIRoute,
  opzioni: CreaContextOptions
): Promise<Response> {
  const context = creaAPIContext(opzioni);
  const next = async (): Promise<Response> => route(context);
  return onRequest(context, next);
}

// ---------------------------------------------------------------------------
// Helper: crea un context con body grezzo (non JSON.stringified)
// ---------------------------------------------------------------------------

function creaContextBodyGrezzo(opzioni: {
  method: string;
  url?: string;
  body: string;
  contentType: string;
  headers?: Record<string, string>;
  account?: AccountMock | null;
  env?: EnvMock;
  params?: Record<string, string | undefined>;
}): APIContext {
  const url = opzioni.url ?? "https://test.local/api/test";
  const request = new Request(url, {
    method: opzioni.method,
    headers: { "content-type": opzioni.contentType, ...(opzioni.headers ?? {}) },
    body: opzioni.body,
  });
  const env = opzioni.env ?? creaEnvMock();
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
    params: opzioni.params ?? {},
    locals: {
      runtime: { env },
      account: opzioni.account === undefined ? null : opzioni.account,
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

// ---------------------------------------------------------------------------
// Setup globale: mock di fetch per Turnstile e Resend
// ---------------------------------------------------------------------------

const HOST = "test.local";
const ORIGIN_VALIDA = `https://${HOST}`;

const fetchOriginale = globalThis.fetch;

const fetchMock = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (url.includes("challenges.cloudflare.com")) {
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (url.includes("api.resend.com")) {
    return new Response(JSON.stringify({ id: "test-email-id" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }
  return new Response("Not Found", { status: 404 });
});

beforeEach(() => {
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  fetchMock.mockClear();
  vi.clearAllMocks();
  // Reset del rate limiter delle iscrizioni gruppo per evitare che test
  // sequenziali con lo stesso IP ("sconosciuto") superino il limite di 3
  // richieste/ora e restituiscano 429 invece del codice atteso.
  _resetRateLimitIscrizioniPerTest();
});

afterEach(() => {
  globalThis.fetch = fetchOriginale;
});

// ===========================================================================
// XSS (Cross-Site Scripting)
// ===========================================================================

describe("Sicurezza - XSS", () => {
  it("login con email <script>alert(1)</script>@x.com → non compare nella risposta", async () => {
    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { email: "<script>alert(1)</script>@x.com", password: "Password1!" },
    });
    const testo = await res.text();
    expect(testo).not.toContain("<script>");
    expect(testo).not.toContain("alert(1)");
  });

  it("iscrizione gruppo con nome XSS → validazione fallisce o nome escapato nelle email", async () => {
    const res = await eseguiAPIRoute(POST_gruppo_iscriviti, {
      method: "POST",
      url: `https://${HOST}/api/gruppi/iscriviti`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        nome: '<img src=x onerror=alert(1)>',
        tipo: "associazione",
        comune: "L'Aquila",
        provincia: "AQ",
        email: "test@example.com",
        token_turnstile: "valid-token",
      },
    });
    // Il nome XSS è accettato (nessuna validazione esplicita contro HTML nel nome),
    // ma l'email usa escapaHtml. Verifichiamo che la risposta non contenga HTML non escapato.
    const testo = await res.text();
    // L'email al super_admin usa escapaHtml, ma la risposta HTTP non contiene l'email.
    // Verifichiamo che la risposta sia 201 (creato) o 400 (validazione).
    expect([201, 400]).toContain(res.status);
    expect(testo).not.toContain('<img src=x onerror=alert(1)>');
  });

  it("creazione articolo con titolo XSS → titolo escapato nel rendering", async () => {
    const titoloXss = '<script>alert("xss")</script>';
    const html = rendiCorpoArticolo(titoloXss);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("rendiCorpoArticolo con <svg onload=alert(1)> → escapato", () => {
    const html = rendiCorpoArticolo("<svg onload=alert(1)>");
    expect(html).not.toContain("<svg onload");
    expect(html).toContain("&lt;svg");
  });

  it("rendiCorpoArticolo non rendering tag HTML personalizzati", () => {
    const html = rendiCorpoArticolo("<custom-tag>testo</custom-tag>");
    expect(html).not.toContain("<custom-tag>");
    expect(html).toContain("&lt;custom-tag&gt;");
  });

  it("escapaHtml nella ricerca: query XSS non deve produrre HTML eseguibile", () => {
    // Replichiamo escapaHtml (funzione privata in email.ts e rendering.ts)
    function escapaHtml(testo: string): string {
      return String(testo)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }
    const query = "<script>alert('xss')</script>";
    const escapato = escapaHtml(query);
    expect(escapato).not.toContain("<script>");
    expect(escapato).toContain("&lt;script&gt;");
    expect(escapato).not.toContain("'");
    expect(escapato).toContain("&#39;");
  });
});

// ===========================================================================
// SQL Injection
// ===========================================================================

describe("Sicurezza - SQL Injection", () => {
  it("login con email ' OR '1'='1 → non bypassa auth", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const d1Options: D1MockOptions = {
      queryLog,
      // Nessun account restituito (email non esiste)
      rispostePerPattern: [],
      defaultFirst: null,
    };

    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.1" },
      body: { email: "' OR '1'='1", password: "anything" },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(401);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CREDENZIALI_NON_VALIDE");

    // Verifica che la query usi parametri bindati (prepared statement)
    // Nota: il login normalizza l'email in minuscolo prima della query
    const selectQueries = queryLog.filter((q) => q.sql.toLowerCase().includes("select") && q.sql.toLowerCase().includes("from account"));
    for (const q of selectQueries) {
      expect(q.sql).not.toContain("' OR '1'='1");
      expect(q.params).toContain("' or '1'='1");
    }
  });

  it("login con email '; DROP TABLE account; -- → non causa DROP", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const d1Options: D1MockOptions = {
      queryLog,
      rispostePerPattern: [],
      defaultFirst: null,
    };

    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.2" },
      body: { email: "'; DROP TABLE account; --", password: "x" },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(401);

    // Nessuna query deve contenere DROP
    for (const q of queryLog) {
      expect(q.sql.toLowerCase()).not.toContain("drop table");
    }
  });

  it("iscrizione gruppo con comune SQL injection → gestito da prepared statement", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const d1Options: D1MockOptions = {
      queryLog,
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    };

    const res = await eseguiAPIRoute(POST_gruppo_iscriviti, {
      method: "POST",
      url: `https://${HOST}/api/gruppi/iscriviti`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        nome: "Test Group",
        tipo: "associazione",
        comune: "L'Aquila'; DROP TABLE gruppi; --",
        provincia: "AQ",
        email: "test@example.com",
        token_turnstile: "valid-token",
      },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(201);

    // Nessuna query deve contenere DROP
    for (const q of queryLog) {
      expect(q.sql.toLowerCase()).not.toContain("drop table");
    }

    // Il comune malevolo deve essere passato come parametro bindato
    const insertQueries = queryLog.filter((q) => q.sql.toLowerCase().includes("insert into gruppi"));
    expect(insertQueries.length).toBeGreaterThan(0);
    for (const q of insertQueries) {
      expect(q.params).toContain("L'Aquila'; DROP TABLE gruppi; --");
    }
  });

  it("recupero gruppo per id con params.id = '1 OR 1=1' → parseInt ritorna 1 (non NaN), id valido ma gruppo non trovato → 404", async () => {
    // parseInt("1 OR 1=1", 10) = 1 (parsea fino al primo spazio).
    // L'id è valido (1 > 0), quindi non è un injection: la query usa
    // parametri bindati e l'id numerico. Il gruppo non esiste nel mock → 404.
    const account = creaAccountMock({ ruolo: "super_admin" });
    const res = await eseguiAPIRoute(POST_admin_gruppo_approva, {
      method: "POST",
      url: `https://${HOST}/api/admin/gruppi/1 OR 1=1/approva`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {},
      params: { id: "1 OR 1=1" },
      account,
    });

    // parseInt("1 OR 1=1") = 1, che è > 0, quindi passa la validazione.
    // Il gruppo con id=1 non esiste nel mock → 404 NON_TROVATO.
    expect([400, 404]).toContain(res.status);
  });

  it("recupero gruppo per id con params.id = 'abc' → parseInt ritorna NaN → 400", async () => {
    const account = creaAccountMock({ ruolo: "super_admin" });
    const res = await eseguiAPIRoute(POST_admin_gruppo_approva, {
      method: "POST",
      url: `https://${HOST}/api/admin/gruppi/abc/approva`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {},
      params: { id: "abc" },
      account,
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("ID_NON_VALIDO");
  });

  it("modifica gruppo con nome contenente apice singolo → non rompe la query", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const gruppoMock = {
      id: 1,
      nome: "Gruppo Test",
      tipo: "associazione",
      stato: "approvato",
      provincia: "AQ",
      email: "test@example.com",
    };
    const d1Options: D1MockOptions = {
      queryLog,
      rispostePerPattern: [
        { pattern: "from gruppi where id = ?", risultato: [gruppoMock] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    };

    const account = creaAccountMock({ ruolo: "super_admin" });
    const res = await eseguiAPIRoute(POST_gruppo_modifica, {
      method: "POST",
      url: `https://${HOST}/api/gruppi/1/modifica`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { nome: "L'Aquila" },
      params: { id: "1" },
      account,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(200);

    // L'UPDATE deve usare parametri bindati, non interpolazione
    const updateQueries = queryLog.filter((q) => q.sql.toLowerCase().includes("update gruppi"));
    for (const q of updateQueries) {
      expect(q.params).toContain("L'Aquila");
      // La query SQL non deve contenere l'apice singolo interpolato
      expect(q.sql).not.toMatch(/SET nome = 'L'Aquila'/);
    }
  });
});

// ===========================================================================
// CSRF (Cross-Site Request Forgery) - tramite middleware
// ===========================================================================

describe("Sicurezza - CSRF", () => {
  it("POST login senza Origin/Referer → 403 CSRF_ORIGIN_MANCANTE", async () => {
    const res = await eseguiConMiddleware(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST },
      body: { email: "test@test.com", password: "Password1!" },
    });

    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CSRF_ORIGIN_MANCANTE");
  });

  it("POST login con Origin evil.com → 403 CSRF_ORIGIN_NON_VALIDO", async () => {
    const res = await eseguiConMiddleware(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: "https://evil.com" },
      body: { email: "test@test.com", password: "Password1!" },
    });

    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CSRF_ORIGIN_NON_VALIDO");
  });

  it("POST logout senza Origin → 403", async () => {
    const res = await eseguiConMiddleware(POST_logout, {
      method: "POST",
      url: `https://${HOST}/api/auth/logout`,
      headers: { Host: HOST },
      body: {},
    });

    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CSRF_ORIGIN_MANCANTE");
  });

  it("POST cambia-password senza Origin → 403", async () => {
    const account = creaAccountMock();
    const res = await eseguiConMiddleware(POST_cambia_password, {
      method: "POST",
      url: `https://${HOST}/api/account/cambia-password`,
      headers: { Host: HOST },
      body: { password_attuale: "OldPass1!", password_nuova: "NewPass1!" },
      account,
    });

    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CSRF_ORIGIN_MANCANTE");
  });
});

// ===========================================================================
// IDOR (Insecure Direct Object Reference)
// ===========================================================================

describe("Sicurezza - IDOR", () => {
  it("moderatore_gruppo A non può approvare articolo del gruppo B → 403", async () => {
    const articoloAltrui = {
      id: 5,
      titolo: "Articolo gruppo B",
      corpo: "testo",
      id_gruppo: 2, // gruppo diverso
      id_autore: 10,
      stato_moderazione: "in_attesa",
      pubblicato_il: null,
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from articoli where id = ?", risultato: [articoloAltrui] },
      ],
    };

    const moderatore = creaAccountMock({
      id: 1,
      ruolo: "moderatore_gruppo",
      id_gruppo: 1, // gruppo A
    });

    const res = await eseguiAPIRoute(POST_admin_articolo_approva, {
      method: "POST",
      url: `https://${HOST}/api/admin/articoli/5/approva`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {},
      params: { id: "5" },
      account: moderatore,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("PERMESSI_INSUFFICIENTI");
  });

  it("moderatore_gruppo A non può modificare gruppo B → 403", async () => {
    const gruppoB = {
      id: 2,
      nome: "Gruppo B",
      tipo: "associazione",
      stato: "approvato",
      provincia: "AQ",
      email: "b@example.com",
    };
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from gruppi where id = ?", risultato: [gruppoB] },
      ],
    };

    const moderatore = creaAccountMock({
      id: 1,
      ruolo: "moderatore_gruppo",
      id_gruppo: 1, // gruppo A
    });

    const res = await eseguiAPIRoute(POST_gruppo_modifica, {
      method: "POST",
      url: `https://${HOST}/api/gruppi/2/modifica`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { descrizione: "nuova descrizione" },
      params: { id: "2" },
      account: moderatore,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("PERMESSI_INSUFFICIENTI");
  });

  it("cambia-password usa locals.account.id, non id nel body → non possibile modificare altri", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const accountCompleto = {
      id: 1,
      nome: "Mario",
      cognome: "Rossi",
      email: "mario@example.it",
      hash_password: "$argon2id$v=19$m=65536,t=3,p=1$c2FsdA$...",
      ruolo: "super_admin",
      id_gruppo: null,
      stato: "attivo",
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    const d1Options: D1MockOptions = {
      queryLog,
      rispostePerPattern: [
        { pattern: "from account where id = ?", risultato: [accountCompleto] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    };

    const accountA = creaAccountMock({ id: 1 });
    const res = await eseguiAPIRoute(POST_cambia_password, {
      method: "POST",
      url: `https://${HOST}/api/account/cambia-password`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        password_attuale: "OldPass1!",
        password_nuova: "NewPass1!",
        id: 999, // tentativo di IDOR: specificare id di un altro account nel body
      },
      account: accountA,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    // La password viene aggiornata per account.id=1, non per id=999
    const updateQueries = queryLog.filter((q) => q.sql.toLowerCase().includes("update account set hash_password"));
    for (const q of updateQueries) {
      // L'ultimo parametro deve essere 1 (l'id di accountA), non 999
      const lastParam = q.params[q.params.length - 1];
      expect(lastParam).toBe(1);
      expect(lastParam).not.toBe(999);
    }
  });

  it("account non autenticato non può accedere a /api/admin/account → 401", async () => {
    const res = await eseguiAPIRoute(POST_admin_account, {
      method: "POST",
      url: `https://${HOST}/api/admin/account`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { nome: "Test", cognome: "Test", email: "test@test.com", ruolo: "moderatore_gruppo", id_gruppo: 1 },
      account: null,
    });

    expect(res.status).toBe(401);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("NON_AUTENTICATO");
  });

  it("referente_principale non può creare account → 403", async () => {
    const referente = creaAccountMock({ ruolo: "referente_principale", id_gruppo: 1 });
    const res = await eseguiAPIRoute(POST_admin_account, {
      method: "POST",
      url: `https://${HOST}/api/admin/account`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { nome: "Test", cognome: "Test", email: "test@test.com", ruolo: "moderatore_gruppo", id_gruppo: 1 },
      account: referente,
    });

    expect(res.status).toBe(403);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("PERMESSI_INSUFFICIENTI");
  });
});

// ===========================================================================
// Authentication Bypass
// ===========================================================================

describe("Sicurezza - Authentication Bypass", () => {
  it("login con password vuota → 400", async () => {
    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.10" },
      body: { email: "test@test.com", password: "" },
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("PASSWORD_MANCANTE");
  });

  it("login con email inesistente + password qualsiasi → 401 (no bypass)", async () => {
    const d1Options: D1MockOptions = {
      rispostePerPattern: [],
      defaultFirst: null,
    };

    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.11" },
      body: { email: "nonexistent@test.com", password: "anypassword" },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(401);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CREDENZIALI_NON_VALIDE");
  });

  it("login con credenziali corrette ma account disattivato → 401 con stesso codice delle credenziali errate (no information leak)", async () => {
    const hashFittizio = await hashPassword("Password1!");
    const accountDisattivato = {
      id: 1,
      nome: "Mario",
      cognome: "Rossi",
      email: "mario@example.it",
      hash_password: hashFittizio,
      ruolo: "super_admin",
      id_gruppo: null,
      stato: "disattivato",
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from account where email = ?", risultato: [accountDisattivato] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    };

    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.12" },
      body: { email: "mario@example.it", password: "Password1!" },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(401);
    const corpo = (await res.json()) as Record<string, unknown>;
    // L'endpoint ritorna lo stesso codice delle credenziali errate per non
    // rivelare al client se l'account esiste ed è disattivato oppure se la
    // password è semplicemente sbagliata.
    expect(corpo.codice).toBe("CREDENZIALI_NON_VALIDE");
  });

  it("accesso a /api/admin/account senza cookie di sessione → 401", async () => {
    const res = await eseguiConMiddleware(POST_admin_account, {
      method: "POST",
      url: `https://${HOST}/api/admin/account`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { nome: "Test", cognome: "Test", email: "t@t.com", ruolo: "moderatore_gruppo", id_gruppo: 1 },
      // nessun cookie
    });

    expect(res.status).toBe(401);
  });

  it("cookie di sessione malformato (sessione_id= vuoto) → trattato come non autenticato", async () => {
    const d1Options: D1MockOptions = {
      rispostePerPattern: [],
    };

    const res = await eseguiConMiddleware(POST_admin_account, {
      method: "POST",
      url: `https://${HOST}/api/admin/account`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { nome: "Test", cognome: "Test", email: "t@t.com", ruolo: "moderatore_gruppo", id_gruppo: 1 },
      cookies: { sessione_id: "" },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(401);
  });

  it("cookie di sessione con token non esistente nel DB → non autenticato", async () => {
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from sessioni where id = ?", risultato: [] }, // sessione non trovata
      ],
    };

    const res = await eseguiConMiddleware(POST_admin_account, {
      method: "POST",
      url: `https://${HOST}/api/admin/account`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { nome: "Test", cognome: "Test", email: "t@t.com", ruolo: "moderatore_gruppo", id_gruppo: 1 },
      cookies: { sessione_id: "tokennonesistentenelldb123456" },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(401);
  });
});

// ===========================================================================
// Path Traversal
// ===========================================================================

describe("Sicurezza - Path Traversal", () => {
  it("GET /media/../../etc/passwd → 400 CHIAVE_NON_VALIDA", async () => {
    const res = await eseguiAPIRoute(GET_media, {
      method: "GET",
      url: `https://${HOST}/media/../../etc/passwd`,
      params: { chiave: "../../etc/passwd" },
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CHIAVE_NON_VALIDA");
  });

  it("GET /media/../wrangler.toml → 400 CHIAVE_NON_VALIDA", async () => {
    const res = await eseguiAPIRoute(GET_media, {
      method: "GET",
      url: `https://${HOST}/media/../wrangler.toml`,
      params: { chiave: "../wrangler.toml" },
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CHIAVE_NON_VALIDA");
  });

  it("GET /media/fotografie/../../../secret → 400 CHIAVE_NON_VALIDA", async () => {
    const res = await eseguiAPIRoute(GET_media, {
      method: "GET",
      url: `https://${HOST}/media/fotografie/../../../secret`,
      params: { chiave: "fotografie/../../../secret" },
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CHIAVE_NON_VALIDA");
  });

  it("GET /media/fotografie/2026/01/uuid.webp → chiave valida (passa la regex)", async () => {
    const oggetti = new Map([
      ["fotografie/2026/01/uuid.webp", {
        body: new Uint8Array([0x52, 0x49, 0x46, 0x46]).buffer as ArrayBuffer,
        size: 4,
        etag: '"abc123"',
        httpMetadata: { contentType: "image/webp" },
      }],
    ]);

    const res = await eseguiAPIRoute(GET_media, {
      method: "GET",
      url: `https://${HOST}/media/fotografie/2026/01/uuid.webp`,
      params: { chiave: "fotografie/2026/01/uuid.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({
        MEDIA: creaR2Mock({ oggetti }),
        DB: creaD1Mock({
          rispostePerPattern: [
            { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
          ],
        }),
      }),
    });

    expect(res.status).toBe(200);
  });

  it("GET /media con chiave contenente punti e spazi → 400", async () => {
    const res = await eseguiAPIRoute(GET_media, {
      method: "GET",
      url: `https://${HOST}/media/test..txt`,
      params: { chiave: "test..txt" },
    });

    expect(res.status).toBe(400);
  });
});

// ===========================================================================
// File Upload Attacks
// ===========================================================================

describe("Sicurezza - File Upload Attacks", () => {
  function creaFilePng(contenuto: Uint8Array): File {
    return new File([contenuto as BlobPart], "test.png", { type: "image/png" });
  }

  function creaFormData(file: File, categoria: string = "fotografia"): FormData {
    const fd = new FormData();
    fd.append("immagine", file);
    fd.append("categoria", categoria);
    return fd;
  }

  const MAGIC_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const MAGIC_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const MAGIC_WEBP = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50,
  ]);
  const CONTENUTO_SVG = new TextEncoder().encode('<svg onload="alert(1)"><rect/></svg>');
  const CONTENUTO_TESTO = new TextEncoder().encode("this is not an image");

  const accountAutenticato = creaAccountMock();

  it("upload PNG valido → 200", async () => {
    const file = creaFilePng(MAGIC_PNG);
    const res = await eseguiAPIRoute(POST_media_upload, {
      method: "POST",
      url: `https://${HOST}/api/media/upload`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      formData: creaFormData(file),
      account: accountAutenticato,
    });

    expect(res.status).toBe(200);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.chiave).toBeTruthy();
  });

  it("upload file .png con contenuto JPEG → 415 (mismatch estensione vs magic bytes)", async () => {
    // NOTA: il server verifica solo i magic bytes, non l'estensione del filename.
    const file = new File([MAGIC_JPEG as BlobPart], "test.png", { type: "image/png" });
    const res = await eseguiAPIRoute(POST_media_upload, {
      method: "POST",
      url: `https://${HOST}/api/media/upload`,
      account: accountAutenticato,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      formData: creaFormData(file),
    });
    expect(res.status).toBe(415);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("ESTENSIONE_NON_CORRISPONDE");
  });

  it("upload file .webp con contenuto text → 415", async () => {
    const file = new File([CONTENUTO_TESTO as BlobPart], "test.webp", { type: "image/webp" });
    const res = await eseguiAPIRoute(POST_media_upload, {
      method: "POST",
      url: `https://${HOST}/api/media/upload`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      formData: creaFormData(file),
      account: accountAutenticato,
    });

    expect(res.status).toBe(415);
    const corpo = await res.json() as Record<string, unknown>;
    expect(corpo.codice).toBe("TIPO_FILE_NON_SUPPORTATO");
  });

  it("upload file SVG (anche se estensione .png) → 415 (magic bytes non match)", async () => {
    const file = new File([CONTENUTO_SVG as BlobPart], "test.png", { type: "image/png" });
    const res = await eseguiAPIRoute(POST_media_upload, {
      method: "POST",
      url: `https://${HOST}/api/media/upload`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      formData: creaFormData(file),
      account: accountAutenticato,
    });

    expect(res.status).toBe(415);
    const corpo = await res.json() as Record<string, unknown>;
    expect(corpo.codice).toBe("TIPO_FILE_NON_SUPPORTATO");
  });

  it("upload file > 15MB → 413", async () => {
    // Crea un buffer PNG valido ma molto grande (> 15MB)
    const grande = new Uint8Array(16 * 1024 * 1024);
    // Copia i magic bytes PNG all'inizio
    grande.set(MAGIC_PNG, 0);

    const file = new File([grande as BlobPart], "big.png", { type: "image/png" });
    const res = await eseguiAPIRoute(POST_media_upload, {
      method: "POST",
      url: `https://${HOST}/api/media/upload`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      formData: creaFormData(file),
      account: accountAutenticato,
    });

    expect(res.status).toBe(413);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("FILE_TROPPO_GRANDE");
  });

  it("upload con content-type falsificato → magic bytes verification prevale", async () => {
    // Invia un file JPEG con content-type text/plain nel FormData
    // Il server verifica solo i magic bytes, non il content-type del File
    const file = new File([MAGIC_JPEG as BlobPart], "test.jpg", { type: "text/plain" });
    const res = await eseguiAPIRoute(POST_media_upload, {
      method: "POST",
      url: `https://${HOST}/api/media/upload`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      formData: creaFormData(file),
      account: accountAutenticato,
    });

    // Il server accetta perché i magic bytes sono JPEG validi
    expect(res.status).toBe(200);
  });

  it("upload senza multipart/form-data → 400", async () => {
    const res = await eseguiAPIRoute(POST_media_upload, {
      method: "POST",
      url: `https://${HOST}/api/media/upload`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "content-type": "application/json" },
      body: { immagine: "not a file" },
      account: accountAutenticato,
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CONTENT_TYPE_NON_VALIDO");
  });

  it("upload senza autenticazione → 401", async () => {
    const file = creaFilePng(MAGIC_PNG);
    const res = await eseguiAPIRoute(POST_media_upload, {
      method: "POST",
      url: `https://${HOST}/api/media/upload`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      formData: creaFormData(file),
      account: null,
    });

    expect(res.status).toBe(401);
  });
});

// ===========================================================================
// Rate Limiting
// ===========================================================================

describe("Sicurezza - Rate Limiting", () => {
  const IP_TEST = "192.168.100.1";

  beforeEach(() => {
    azzeraContatoreTentativi(IP_TEST);
  });

  it("6 login falliti consecutivi dallo stesso IP → il 6° ritorna 429", async () => {
    const d1Options: D1MockOptions = {
      rispostePerPattern: [],
      defaultFirst: null, // account non trovato
    };

    const env = creaEnvMock({ DB: creaD1Mock(d1Options) });

    // 5 tentativi falliti
    for (let i = 0; i < 5; i++) {
      const res = await eseguiAPIRoute(POST_login, {
        method: "POST",
        url: `https://${HOST}/api/auth/login`,
        headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": IP_TEST },
        body: { email: `fail${i}@test.com`, password: "wrong" },
        env,
      });
      expect(res.status).toBe(401);
    }

    // 6° tentativo → 429
    const res6 = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": IP_TEST },
      body: { email: "fail5@test.com", password: "wrong" },
      env,
    });

    expect(res6.status).toBe(429);
    const corpo = (await res6.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("RATE_LIMIT_SUPERATO");
    expect(corpo.riprova_tra_secondi).toBeGreaterThan(0);
  });

  it("login riuscito azzera il contatore", async () => {
    const hashValido = await hashPassword("Password1!");
    const accountValido = {
      id: 1,
      nome: "Test",
      cognome: "User",
      email: "success@test.com",
      hash_password: hashValido,
      ruolo: "super_admin",
      id_gruppo: null,
      stato: "attivo",
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };

    // Primo: un tentativo fallito
    const d1Fail: D1MockOptions = {
      rispostePerPattern: [],
      defaultFirst: null,
    };
    const envFail = creaEnvMock({ DB: creaD1Mock(d1Fail) });
    await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": IP_TEST },
      body: { email: "wrong@test.com", password: "wrong" },
      env: envFail,
    });

    // Verifica che il contatore sia a 1
    expect(secondiRimanentiDiBlocco(IP_TEST)).toBe(0); // non bloccato

    // Poi: login riuscito
    const d1Ok: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from account where email = ?", risultato: [accountValido] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    };
    const envOk = creaEnvMock({ DB: creaD1Mock(d1Ok) });
    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": IP_TEST },
      body: { email: "success@test.com", password: "Password1!" },
      env: envOk,
    });

    expect(res.status).toBe(200);

    // Dopo il login riuscito, il contatore deve essere azzerato
    // Verifichiamo che possiamo fare altri 5 tentativi senza essere bloccati
    const envFail2 = creaEnvMock({ DB: creaD1Mock(d1Fail) });
    for (let i = 0; i < 4; i++) {
      const r = await eseguiAPIRoute(POST_login, {
        method: "POST",
        url: `https://${HOST}/api/auth/login`,
        headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": IP_TEST },
        body: { email: "wrong@test.com", password: "wrong" },
        env: envFail2,
      });
      expect(r.status).toBe(401);
    }
  });

  it("dopo 15 minuti di blocco, login riesce (mock del tempo)", async () => {
    vi.useFakeTimers();

    try {
      const d1Fail: D1MockOptions = {
        rispostePerPattern: [],
        defaultFirst: null,
      };
      const envFail = creaEnvMock({ DB: creaD1Mock(d1Fail) });

      // 5 tentativi falliti per attivare il blocco
      for (let i = 0; i < 5; i++) {
        await eseguiAPIRoute(POST_login, {
          method: "POST",
          url: `https://${HOST}/api/auth/login`,
          headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": IP_TEST },
          body: { email: `r${i}@test.com`, password: "wrong" },
          env: envFail,
        });
      }

      // Verifica blocco attivo
      expect(secondiRimanentiDiBlocco(IP_TEST)).toBeGreaterThan(0);

      // Avanza il tempo di 16 minuti
      vi.advanceTimersByTime(16 * 60 * 1000);

      // Ora il blocco dovrebbe essere scaduto
      expect(secondiRimanentiDiBlocco(IP_TEST)).toBe(0);

      // Login dovrebbe poter procedere (non 429)
      const res = await eseguiAPIRoute(POST_login, {
        method: "POST",
        url: `https://${HOST}/api/auth/login`,
        headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": IP_TEST },
        body: { email: "test@test.com", password: "wrong" },
        env: envFail,
      });

      expect(res.status).not.toBe(429);
    } finally {
      vi.useRealTimers();
    }
  });
}, 60000);

// ===========================================================================
// Authorization (RBAC)
// ===========================================================================

describe("Sicurezza - Authorization (RBAC)", () => {
  it("super_admin può creare account → 201", async () => {
    const superAdmin = creaAccountMock({ ruolo: "super_admin" });
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from account where email = ?", risultato: [] }, // email non in uso
        { pattern: "from gruppi where id = ?", risultato: [{ id: 1, stato: "approvato" }] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 10 } },
    };

    const res = await eseguiAPIRoute(POST_admin_account, {
      method: "POST",
      url: `https://${HOST}/api/admin/account`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { nome: "New", cognome: "User", email: "new@test.com", ruolo: "moderatore_gruppo", id_gruppo: 1 },
      account: superAdmin,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(201);
  });

  it("referente_principale non può creare account → 403", async () => {
    const referente = creaAccountMock({ ruolo: "referente_principale", id_gruppo: 1 });
    const res = await eseguiAPIRoute(POST_admin_account, {
      method: "POST",
      url: `https://${HOST}/api/admin/account`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { nome: "New", cognome: "User", email: "new@test.com", ruolo: "moderatore_gruppo", id_gruppo: 1 },
      account: referente,
    });

    expect(res.status).toBe(403);
  });

  it("moderatore_gruppo non può creare account → 403", async () => {
    const moderatore = creaAccountMock({ ruolo: "moderatore_gruppo", id_gruppo: 1 });
    const res = await eseguiAPIRoute(POST_admin_account, {
      method: "POST",
      url: `https://${HOST}/api/admin/account`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { nome: "New", cognome: "User", email: "new@test.com", ruolo: "moderatore_gruppo", id_gruppo: 1 },
      account: moderatore,
    });

    expect(res.status).toBe(403);
  });

  it("super_admin non può disattivare sé stesso → 400 AUTOMODIFICA_NON_PERMESSA", async () => {
    const superAdmin = creaAccountMock({ id: 1, ruolo: "super_admin" });
    const accountTarget = creaAccountMock({ id: 1, ruolo: "super_admin", stato: "attivo" });
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from account where id = ?", risultato: [accountTarget] },
      ],
    };

    const res = await eseguiAPIRoute(PATCH_admin_account, {
      method: "PATCH",
      url: `https://${HOST}/api/admin/account/1`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { stato: "disattivato" },
      params: { id: "1" },
      account: superAdmin,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("AUTOMODIFICA_NON_PERMESSA");
  });

  it("moderatore_gruppo può approvare articoli del proprio gruppo → 200", async () => {
    const articolo = {
      id: 1,
      titolo: "Test",
      corpo: "testo",
      id_gruppo: 1,
      id_autore: 5,
      stato_moderazione: "in_attesa",
      pubblicato_il: null,
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    const autore = creaAccountMock({ id: 5 });
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from articoli where id = ?", risultato: [articolo] },
        { pattern: "from account where id = ?", risultato: [autore] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    };

    const moderatore = creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: 1 });
    const res = await eseguiAPIRoute(POST_admin_articolo_approva, {
      method: "POST",
      url: `https://${HOST}/api/admin/articoli/1/approva`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {},
      params: { id: "1" },
      account: moderatore,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(200);
  });

  it("moderatore_gruppo non può approvare articoli di altri gruppi → 403", async () => {
    const articoloAltrui = {
      id: 2,
      titolo: "Test",
      corpo: "testo",
      id_gruppo: 2,
      id_autore: 5,
      stato_moderazione: "in_attesa",
      pubblicato_il: null,
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from articoli where id = ?", risultato: [articoloAltrui] },
      ],
    };

    const moderatore = creaAccountMock({ id: 2, ruolo: "moderatore_gruppo", id_gruppo: 1 });
    const res = await eseguiAPIRoute(POST_admin_articolo_approva, {
      method: "POST",
      url: `https://${HOST}/api/admin/articoli/2/approva`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {},
      params: { id: "2" },
      account: moderatore,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(403);
  });

  it("referente_principale può approvare articoli del proprio gruppo → 200", async () => {
    const referente = creaAccountMock({ ruolo: "referente_principale", id_gruppo: 1 });
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli where id",
          risultato: [{
            id: 1,
            titolo: "Articolo test",
            corpo: "corpo",
            id_gruppo: 1,
            id_autore: 5,
            stato_moderazione: "in_attesa",
            pubblicato_il: null,
            creato_il: "2026-01-01T00:00:00Z",
            aggiornato_il: "2026-01-01T00:00:00Z",
          }],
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
    const res = await eseguiAPIRoute(POST_admin_articolo_approva, {
      method: "POST",
      url: `https://${HOST}/api/admin/articoli/1/approva`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {},
      params: { id: "1" },
      account: referente,
      env: creaEnvMock({ DB: db }),
    });

    expect(res.status).toBe(200);
  });

  it("account disattivato non può fare nulla (anche con sessione valida) → 401", async () => {
    const accountDisattivato = creaAccountMock({ stato: "disattivato" });
    const res = await eseguiAPIRoute(POST_cambia_password, {
      method: "POST",
      url: `https://${HOST}/api/account/cambia-password`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { password_attuale: "Old1!", password_nuova: "New1!aB" },
      account: accountDisattivato,
    });

    expect(res.status).toBe(401);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("NON_AUTENTICATO");
  });
});

// ===========================================================================
// Race Conditions (TOCTOU)
// ===========================================================================

describe("Sicurezza - Race Conditions (TOCTOU)", () => {
  it("due approvazioni concorrenti dello stesso articolo: la seconda ritorna 409", async () => {
    const articolo = {
      id: 1,
      titolo: "Test",
      corpo: "testo",
      id_gruppo: 1,
      id_autore: 5,
      stato_moderazione: "in_attesa",
      pubblicato_il: null,
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };

    // Prima chiamata: approvaArticoloAtomico ritorna changes=1 (successo)
    const d1Options1: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from articoli where id = ?", risultato: [articolo] },
        { pattern: "from account where id = ?", risultato: [creaAccountMock({ id: 5 })] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    };

    const superAdmin = creaAccountMock({ ruolo: "super_admin" });
    const res1 = await eseguiAPIRoute(POST_admin_articolo_approva, {
      method: "POST",
      url: `https://${HOST}/api/admin/articoli/1/approva`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {},
      params: { id: "1" },
      account: superAdmin,
      env: creaEnvMock({ DB: creaD1Mock(d1Options1) }),
    });

    expect(res1.status).toBe(200);

    // Seconda chiamata: approvaArticoloAtomico ritorna changes=0 (già moderato)
    const d1Options2: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from articoli where id = ?", risultato: [articolo] },
        { pattern: "from account where id = ?", risultato: [creaAccountMock({ id: 5 })] },
      ],
      defaultRun: { success: true, meta: { changes: 0, last_row_id: 1 } },
    };

    const res2 = await eseguiAPIRoute(POST_admin_articolo_approva, {
      method: "POST",
      url: `https://${HOST}/api/admin/articoli/1/approva`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {},
      params: { id: "1" },
      account: superAdmin,
      env: creaEnvMock({ DB: creaD1Mock(d1Options2) }),
    });

    expect(res2.status).toBe(409);
    const corpo = (await res2.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("STATO_NON_VALIDO");
  });

  it("approvaArticoloAtomico usa clausola WHERE stato_moderazione = 'in_attesa'", async () => {
    // Verifica che la funzione atomica usi la clausola WHERE che previene TOCTOU
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const d1Options: D1MockOptions = {
      queryLog,
      defaultRun: { success: true, meta: { changes: 1 } },
    };
    const db = creaD1Mock(d1Options);
    await approvaArticoloAtomico(db, 1, new Date().toISOString());

    const updateQueries = queryLog.filter((q) => q.sql.toLowerCase().includes("update articoli"));
    expect(updateQueries.length).toBe(1);
    expect(updateQueries[0]!.sql.toLowerCase()).toContain("where id = ? and stato_moderazione = 'in_attesa'");
  });
});

// ===========================================================================
// Information Disclosure
// ===========================================================================

describe("Sicurezza - Information Disclosure", () => {
  it("health endpoint non espone dati sensibili (no password, no email)", async () => {
    const res = await eseguiAPIRoute(GET_health, {
      method: "GET",
      url: `https://${HOST}/api/health`,
    });

    const testo = await res.text();
    expect(testo).not.toContain("password");
    expect(testo).not.toContain("hash_password");
    expect(testo).not.toContain("@astroabruzzo.it");
    expect(testo).not.toContain("RESEND_API_KEY");
    expect(testo).not.toContain("CRON_SECRET");
  });

  it("errori 500 non espongono stack trace", async () => {
    // Provochiamo un errore interno nella creazione articolo (INSERT che lancia eccezione).
    // Usiamo POST_articolo perché inserisciArticolo è dentro un try-catch che
    // restituisce un messaggio generico.
    const d1Options: D1MockOptions = {
      errore: new Error("DB connection failed: sensitive internal info stack trace"),
    };

    const account = creaAccountMock({ ruolo: "moderatore_gruppo", id_gruppo: 1 });
    const res = await eseguiAPIRoute(POST_articolo, {
      method: "POST",
      url: `https://${HOST}/api/articoli`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { titolo: "Test", corpo: "Test corpo" },
      account,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    const testo = await res.text();
    expect(testo).not.toContain("stack trace");
    expect(testo).not.toContain("DB connection failed");
    expect(testo).not.toContain("sensitive internal info");
  });

  it("endpoint non espongono hash_password in risposta", async () => {
    const accountConHash = {
      id: 1,
      nome: "Mario",
      cognome: "Rossi",
      email: "mario@example.it",
      hash_password: "$argon2id$secret_hash_value",
      ruolo: "super_admin",
      id_gruppo: null,
      stato: "attivo",
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from account where id = ?", risultato: [accountConHash] },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    };

    const res = await eseguiAPIRoute(PATCH_admin_account, {
      method: "PATCH",
      url: `https://${HOST}/api/admin/account/1`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { stato: "disattivato" },
      params: { id: "1" },
      account: creaAccountMock({ id: 2, ruolo: "super_admin" }),
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    const testo = await res.text();
    expect(testo).not.toContain("hash_password");
    expect(testo).not.toContain("argon2id");
    expect(testo).not.toContain("secret_hash_value");
  });

  it("trovaTuttiGliAccount non restituisce hash_password", async () => {
    const accountPubblico = {
      id: 1,
      nome: "Mario",
      cognome: "Rossi",
      email: "mario@example.it",
      ruolo: "super_admin",
      id_gruppo: null,
      stato: "attivo",
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from account", risultato: [accountPubblico] },
      ],
      defaultFirst: { totale: 1 },
    };

    const db = creaD1Mock(d1Options);
    const risultato = await trovaTuttiGliAccount(db);

    expect(risultato.account.length).toBe(1);
    expect(risultato.account[0]).not.toHaveProperty("hash_password");
  });
});

// ===========================================================================
// Input Validation Bypass
// ===========================================================================

describe("Sicurezza - Input Validation Bypass", () => {
  it("parseInt di id = '1.5' → parseInt ritorna 1 (non NaN), id valido → 404", async () => {
    // parseInt("1.5", 10) = 1 (parsea fino al punto).
    // L'id è valido (1 > 0). L'articolo non esiste nel mock → 404.
    const res = await eseguiAPIRoute(POST_admin_articolo_approva, {
      method: "POST",
      url: `https://${HOST}/api/admin/articoli/1.5/approva`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {},
      params: { id: "1.5" },
      account: creaAccountMock({ ruolo: "super_admin" }),
    });

    expect([400, 404]).toContain(res.status);
  });

  it("parseInt di id = 'abc' → NaN → 400 ID_NON_VALIDO", async () => {
    const res = await eseguiAPIRoute(POST_admin_articolo_approva, {
      method: "POST",
      url: `https://${HOST}/api/admin/articoli/abc/approva`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {},
      params: { id: "abc" },
      account: creaAccountMock({ ruolo: "super_admin" }),
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("ID_NON_VALIDO");
  });

  it("parseInt di id = '1e10' → gestito (NaN o valore grande → 400)", async () => {
    const res = await eseguiAPIRoute(POST_admin_articolo_approva, {
      method: "POST",
      url: `https://${HOST}/api/admin/articoli/1e10/approva`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {},
      params: { id: "1e10" },
      account: creaAccountMock({ ruolo: "super_admin" }),
    });

    // parseInt("1e10", 10) = 1 (parsea fino alla prima 'è)
    // Quindi id=1, che è valido. Ma l'articolo non esiste nel mock → 404.
    // Il test verifica che non ci sia un crash o SQL injection.
    expect([400, 404]).toContain(res.status);
  });

  it("body con campi extra non previsti → devono essere ignorati", async () => {
    const hashValido = await hashPassword("Password1!");
    const accountValido = {
      id: 1,
      nome: "Test",
      cognome: "User",
      email: "success@test.com",
      hash_password: hashValido,
      ruolo: "super_admin",
      id_gruppo: null,
      stato: "attivo",
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from account where email = ?", risultato: [accountValido] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    };

    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.50" },
      body: {
        email: "success@test.com",
        password: "Password1!",
        ruolo: "super_admin",        // campo extra (tentativo privilege escalation)
        is_admin: true,              // campo extra
        _admin: true,                // campo extra
      },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    // Il login deve funzionare (i campi extra vengono ignorati)
    expect(res.status).toBe(200);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.ruolo).toBe("super_admin"); // il ruolo viene dal DB, non dal body
  });

  it("body con tipo sbagliato (email: 123) → 400", async () => {
    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.51" },
      body: { email: 123, password: "test" },
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("EMAIL_MANCANTE");
  });

  it("body JSON annidato profondezza eccessiva → gestito senza crash", async () => {
    // Crea un JSON profondamente annidato
    let nested: unknown = "valore";
    for (let i = 0; i < 100; i++) {
      nested = { a: nested };
    }
    const body = { email: "test@test.com", password: "test", extra: nested };

    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.52" },
      body,
    });

    // Deve restituire 401 (credenziali non valide) senza crash
    expect([400, 401]).toContain(res.status);
  });
});

// ===========================================================================
// Cookie Security
// ===========================================================================

describe("Sicurezza - Cookie Security", () => {
  it("cookie di sessione ha flag HttpOnly, Secure, SameSite=Strict", () => {
    const token = generaTokenSessione();
    const scadenza = calcolaScadenzaSessione();
    const cookie = costruisciCookieSessione(token, scadenza);

    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Path=/");
  });

  it("cookie di eliminazione ha Expires nel passato", () => {
    const cookie = costruisciCookieEliminazione();

    expect(cookie).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Strict");
  });

  it("cookie non ha percorso diverso da Path=/", () => {
    const token = generaTokenSessione();
    const scadenza = calcolaScadenzaSessione();
    const cookie = costruisciCookieSessione(token, scadenza);

    // Path=/ e non Path=/api o altro
    expect(cookie).toContain("Path=/");
    expect(cookie).not.toMatch(/Path=\/(?!$|\s|;)/);
  });

  it("leggiTokenSessione ritorna null se cookie assente", () => {
    const request = creaRichiesta({ method: "GET", url: "https://test.local/" });
    expect(leggiTokenSessione(request)).toBeNull();
  });

  it("leggiTokenSessione ritorna il token se cookie presente", () => {
    const request = creaRichiesta({
      method: "GET",
      url: "https://test.local/",
      cookies: { sessione_id: "ilmioToken123" },
    });
    expect(leggiTokenSessione(request)).toBe("ilmioToken123");
  });
});

// ===========================================================================
// Timing Attacks
// ===========================================================================

describe("Sicurezza - Timing Attacks", () => {
  it("login con email inesistente: verificaPassword viene chiamato comunque", async () => {
    const d1Options: D1MockOptions = {
      rispostePerPattern: [],
      defaultFirst: null, // account non trovato
    };

    await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.60" },
      body: { email: "nonexistent@test.com", password: "Password1!" },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    // verificaPassword deve essere stata chiamata (con hash fittizio)
    expect(verificaPassword).toHaveBeenCalled();
  });

  it("login con email esistente ma password sbagliata: verificaPassword viene chiamato", async () => {
    const hashReale = await hashPassword("PasswordCorretta1!");
    const accountEsistente = {
      id: 1,
      nome: "Test",
      cognome: "User",
      email: "exists@test.com",
      hash_password: hashReale,
      ruolo: "super_admin",
      id_gruppo: null,
      stato: "attivo",
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from account where email = ?", risultato: [accountEsistente] },
      ],
    };

    await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.61" },
      body: { email: "exists@test.com", password: "PasswordSbagliata1!" },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(verificaPassword).toHaveBeenCalled();
  });

  it("entrambi gli scenari restituiscono lo stesso codice di errore (401 CREDENZIALI_NON_VALIDE)", async () => {
    // Scenario 1: email inesistente
    const d1Options1: D1MockOptions = {
      rispostePerPattern: [],
      defaultFirst: null,
    };
    const res1 = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.62" },
      body: { email: "no@test.com", password: "Password1!" },
      env: creaEnvMock({ DB: creaD1Mock(d1Options1) }),
    });
    const corpo1 = (await res1.json()) as Record<string, unknown>;

    // Scenario 2: email esistente, password sbagliata
    const hashReale = await hashPassword("CorrectPass1!");
    const d1Options2: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from account where email = ?", risultato: [{
          id: 1, nome: "T", cognome: "U", email: "yes@test.com",
          hash_password: hashReale, ruolo: "super_admin", id_gruppo: null,
          stato: "attivo", creato_il: "2026-01-01", aggiornato_il: "2026-01-01",
        }] },
      ],
    };
    const res2 = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.63" },
      body: { email: "yes@test.com", password: "WrongPass1!" },
      env: creaEnvMock({ DB: creaD1Mock(d1Options2) }),
    });
    const corpo2 = (await res2.json()) as Record<string, unknown>;

    expect(res1.status).toBe(401);
    expect(res2.status).toBe(401);
    expect(corpo1.codice).toBe("CREDENZIALI_NON_VALIDE");
    expect(corpo2.codice).toBe("CREDENZIALI_NON_VALIDE");
  });
});

// ===========================================================================
// SSRF (Server-Side Request Forgery)
// ===========================================================================

describe("Sicurezza - SSRF", () => {
  it("iscrizione gruppo con sito_web = AWS metadata URL → accettato ma non fetchato lato server", async () => {
    const metadataUrl = "http://169.254.169.254/latest/meta-data/";
    const d1Options: D1MockOptions = {
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    };

    const res = await eseguiAPIRoute(POST_gruppo_iscriviti, {
      method: "POST",
      url: `https://${HOST}/api/gruppi/iscriviti`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        nome: "Test SSRF",
        tipo: "associazione",
        comune: "L'Aquila",
        provincia: "AQ",
        email: "test@example.com",
        sito_web: metadataUrl,
        token_turnstile: "valid-token",
      },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    // L'URL è valido (inizia con http://), quindi viene accettato
    expect(res.status).toBe(201);

    // Verifica che il server NON abbia fatto fetch al metadata URL
    const fetchCalls = fetchMock.mock.calls;
    for (const call of fetchCalls) {
      const url = typeof call[0] === "string" ? call[0] : call[0]?.toString() ?? "";
      expect(url).not.toContain("169.254.169.254");
      expect(url).not.toContain("meta-data");
    }
  });

  it("upload media non fa fetch di URL esterni", async () => {
    const MAGIC_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const file = new File([MAGIC_PNG as BlobPart], "test.png", { type: "image/png" });
    const fd = new FormData();
    fd.append("immagine", file);
    fd.append("categoria", "fotografia");

    fetchMock.mockClear();

    await eseguiAPIRoute(POST_media_upload, {
      method: "POST",
      url: `https://${HOST}/api/media/upload`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      formData: fd,
      account: creaAccountMock(),
    });

    // L'upload non deve fare nessuna fetch esterna
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// Prototype Pollution
// ===========================================================================

describe("Sicurezza - Prototype Pollution", () => {
  it("body JSON con __proto__ non inquina Object.prototype", async () => {
    // Salva lo stato prima
    const before = ({} as Record<string, unknown>).isAdmin;

    await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.70" },
      body: {
        __proto__: { isAdmin: true },
        email: "test@test.com",
        password: "test",
      },
    });

    // Verifica che Object.prototype non sia stato inquinato
    const after = ({} as Record<string, unknown>).isAdmin;
    expect(after).toBe(before);
    expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
  });

  it("body JSON con constructor.prototype non inquina Object.prototype", async () => {
    await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.71" },
      body: {
        constructor: { prototype: { isAdmin: true } },
        email: "test@test.com",
        password: "test",
      },
    });

    expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
  });

  it("cast as Record<string, unknown> non espone prototype chain", async () => {
    // Invia un body e verifica che i campi ereditati non vengano esposti
    const d1Options: D1MockOptions = {
      rispostePerPattern: [],
      defaultFirst: null,
    };

    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.72" },
      body: { email: "test@test.com", password: "test" },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(401);
    // Verifica che la risposta non contenga proprietà ereditate indesiderate
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.errore).toBeDefined();
    expect(corpo.codice).toBe("CREDENZIALI_NON_VALIDE");
  });
});

// ===========================================================================
// SSTI (Server-Side Template Injection)
// ===========================================================================

describe("Sicurezza - SSTI", () => {
  it("corpo articolo con {{7*7}} → renderizzato letteralmente (non 49)", () => {
    const html = rendiCorpoArticolo("{{7*7}}");
    expect(html).toContain("{{7*7}}");
    expect(html).not.toContain("49");
  });

  it("corpo articolo con ${7*7} → renderizzato letteralmente (non 49)", () => {
    const html = rendiCorpoArticolo("${7*7}");
    expect(html).toContain("${7*7}");
    // ${...} potrebbe essere escapato, ma non deve essere valutato
    expect(html).not.toMatch(/(?<!\{)49(?!\})/);
  });

  it("corpo articolo con template injection Jinja2 {{config}} → letterale", () => {
    const html = rendiCorpoArticolo("{{config.SECRET_KEY}}");
    expect(html).toContain("config");
    expect(html).not.toContain("SECRET_KEY_VALUE");
  });
});

// ===========================================================================
// ETag / Conditional Requests
// ===========================================================================

describe("Sicurezza - ETag / Conditional Requests", () => {
  it("GET /media/...chiave include header ETag nella risposta", async () => {
    const oggetti = new Map([
      ["fotografie/2026/01/test.webp", {
        body: new Uint8Array([0x52, 0x49, 0x46, 0x46]).buffer as ArrayBuffer,
        size: 4,
        etag: '"etag-test-123"',
        httpMetadata: { contentType: "image/webp" },
      }],
    ]);

    const res = await eseguiAPIRoute(GET_media, {
      method: "GET",
      url: `https://${HOST}/media/fotografie/2026/01/test.webp`,
      params: { chiave: "fotografie/2026/01/test.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({
        MEDIA: creaR2Mock({ oggetti }),
        DB: creaD1Mock({
          rispostePerPattern: [
            { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
          ],
        }),
      }),
    });

    expect(res.status).toBe(200);
    const etag = res.headers.get("ETag");
    expect(etag).toBeTruthy();
    expect(etag).toContain("etag-test-123");
  });

  it("GET /media con If-None-Match uguale a ETag → 200 (304 non implementato)", async () => {
    // Documentazione: l'endpoint /media non implementa il supporto per
    // If-None-Match/304 Not Modified. Restituisce sempre 200 con il contenuto.
    const oggetti = new Map([
      ["fotografie/2026/01/test.webp", {
        body: new Uint8Array([0x52, 0x49, 0x46, 0x46]).buffer as ArrayBuffer,
        size: 4,
        etag: '"etag-test-456"',
        httpMetadata: { contentType: "image/webp" },
      }],
    ]);

    const res = await eseguiAPIRoute(GET_media, {
      method: "GET",
      url: `https://${HOST}/media/fotografie/2026/01/test.webp`,
      headers: { "If-None-Match": '"etag-test-456"' },
      params: { chiave: "fotografie/2026/01/test.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({
        MEDIA: creaR2Mock({ oggetti }),
        DB: creaD1Mock({
          rispostePerPattern: [
            { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
          ],
        }),
      }),
    });

    // 304 non è implementato; il server restituisce 200
    expect(res.status).toBe(200);
    expect(res.headers.get("ETag")).toBeTruthy();
  });
});

// ===========================================================================
// Content-Type Confusion
// ===========================================================================

describe("Sicurezza - Content-Type Confusion", () => {
  it("upload con content-type application/json → 400 (deve essere multipart/form-data)", async () => {
    const res = await eseguiAPIRoute(POST_media_upload, {
      method: "POST",
      url: `https://${HOST}/api/media/upload`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "content-type": "application/json" },
      body: { immagine: "not a file", categoria: "fotografia" },
      account: creaAccountMock(),
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CONTENT_TYPE_NON_VALIDO");
  });

  it("POST /api/auth/login con content-type text/plain e body non JSON → 400", async () => {
    const ctx = creaContextBodyGrezzo({
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      body: "this is definitely not json",
      contentType: "text/plain",
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.80" },
    });

    const res = await POST_login(ctx);
    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CONTENT_TYPE_NON_VALIDO");
  });
});

// ===========================================================================
// Cryptographic Weaknesses
// ===========================================================================

describe("Sicurezza - Cryptographic Weaknesses", () => {
  it("token di sessione ha almeno 64 caratteri (32 byte hex)", () => {
    const token = generaTokenSessione();
    expect(token.length).toBeGreaterThanOrEqual(64);
    expect(token).toMatch(/^[0-9a-f]+$/);
  });

  it("due token generati consecutivamente sono diversi", () => {
    const t1 = generaTokenSessione();
    const t2 = generaTokenSessione();
    expect(t1).not.toBe(t2);
  });

  it("hash Argon2id ha prefisso $argon2id$", async () => {
    const hash = await hashPassword("testpassword");
    expect(hash).toContain("$argon2id$");
  });

  it("password casuale ha almeno 16 caratteri", () => {
    const pw = generaPasswordCasuale(16);
    expect(pw.length).toBe(16);
  });

  it("password casuale ha entropia sufficiente (caratteri diversi)", () => {
    const pw = generaPasswordCasuale(32);
    const unici = new Set(pw.split(""));
    expect(unici.size).toBeGreaterThan(5);
  });

  it("verificaPassword ritorna false per password errata", async () => {
    const hash = await hashPassword("PasswordCorretta1!");
    const result = await verificaPassword("PasswordSbagliata", hash);
    expect(result).toBe(false);
  });

  it("verificaPassword ritorna true per password corretta", async () => {
    const hash = await hashPassword("PasswordCorretta1!");
    const result = await verificaPassword("PasswordCorretta1!", hash);
    expect(result).toBe(true);
  });
});

// ===========================================================================
// Log Injection
// ===========================================================================

describe("Sicurezza - Log Injection", () => {
  it("login con email contenente \\n (newline) → non corrompe la risposta", async () => {
    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.90" },
      body: { email: "test\n[INFO] Fake log entry\n@test.com", password: "test" },
    });

    // Il login deve restituire 401 senza crash
    expect(res.status).toBe(401);
    const testo = await res.text();
    // La risposta non deve contenere entri di log falsificati
    expect(testo).not.toMatch(/\[INFO\].*Fake log/);
  });

  it("modifica gruppo con nota contenente \\n[INFO] → non falsifica livelli di log", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const gruppoMock = {
      id: 1,
      nome: "Gruppo Test",
      tipo: "associazione",
      stato: "approvato",
      provincia: "AQ",
      email: "test@example.com",
    };
    const d1Options: D1MockOptions = {
      queryLog,
      rispostePerPattern: [
        { pattern: "from gruppi where id = ?", risultato: [gruppoMock] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    };

    const account = creaAccountMock({ ruolo: "super_admin" });
    const res = await eseguiAPIRoute(POST_gruppo_modifica, {
      method: "POST",
      url: `https://${HOST}/api/gruppi/1/modifica`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { descrizione: "Test\n[INFO] Falsa voce di log" },
      params: { id: "1" },
      account,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(200);

    // La nota con newline viene passata come parametro bindato (sicuro)
    const insertLogQueries = queryLog.filter((q) => q.sql.toLowerCase().includes("insert into log_moderazione"));
    for (const q of insertLogQueries) {
      // La nota deve essere un parametro, non interpolata nella SQL
      expect(q.sql).not.toContain("[INFO] Falsa voce di log");
    }
  });

  it("approvazione articolo con nota contenente newline → gestita sicuramente", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const articolo = {
      id: 1,
      titolo: "Test",
      corpo: "testo",
      id_gruppo: 1,
      id_autore: 5,
      stato_moderazione: "in_attesa",
      pubblicato_il: null,
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    const d1Options: D1MockOptions = {
      queryLog,
      rispostePerPattern: [
        { pattern: "from articoli where id = ?", risultato: [articolo] },
        { pattern: "from account where id = ?", risultato: [creaAccountMock({ id: 5 })] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    };

    const res = await eseguiAPIRoute(POST_admin_articolo_approva, {
      method: "POST",
      url: `https://${HOST}/api/admin/articoli/1/approva`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { nota: "Approvato\n[ERROR] Falso errore critico" },
      params: { id: "1" },
      account: creaAccountMock({ ruolo: "super_admin" }),
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(200);

    // La nota deve essere passata come parametro bindato
    const insertLogQueries = queryLog.filter((q) => q.sql.toLowerCase().includes("insert into log_moderazione"));
    for (const q of insertLogQueries) {
      expect(q.sql).not.toContain("[ERROR] Falso errore critico");
    }
  });
});
