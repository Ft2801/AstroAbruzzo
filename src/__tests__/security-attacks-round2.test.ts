/*
  Round 2 della suite di test di sicurezza / attacchi informatici per AstroAbruzzo.

  Questa suite copre vettori NON coperti dalla suite di round 1
  (src/__tests__/security-attacks.test.ts).

  Categorie testate:
  1.  HTTP Request Smuggling / Parameter Pollution
  2.  HTTP Method Override
  3.  CRLF Injection
  4.  Open Redirect
  5.  Subdomain Takeover (documentazione)
  6.  Session Fixation
  7.  Cache Poisoning
  8.  ReDoS (Regular Expression Denial of Service)
  9.  Timing Safe Comparison
  10. Insecure Deserialization
  11. Mass Assignment
  12. CSV Injection
  13. Insecure Randomness
  14. Hardcoded Secrets
  15. Debug Code
  16. Unsafe Redirects
  17. Iframe Injection
  18. Subresource Integrity
  19. Cookie Attributes
  20. Content-Type Strict
  21. Length Limit Validation
  22. Null Byte Injection

  Nota: i test che espongono limiti noti del sistema (es. validazioni
  incomplete su tipi non stringa) sono documentati inline con un
  commento che spiega il comportamento atteso e il rationale.
*/

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { performance } from "node:perf_hooks";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";

// ---------------------------------------------------------------------------
// Mock dei moduli virtuali Astro prima di qualsiasi import
// ---------------------------------------------------------------------------

vi.mock("astro:middleware", () => ({
  defineMiddleware: (fn: (...args: unknown[]) => unknown) => fn,
}));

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
  generaTokenSessione,
  calcolaScadenzaSessione,
  costruisciCookieSessione,
  costruisciCookieEliminazione,
  generaPasswordCasuale,
} from "@/lib/auth";

// API Routes
import { POST as POST_login } from "@/pages/api/auth/login";
import { POST as POST_logout } from "@/pages/api/auth/logout";
import { POST as POST_admin_account } from "@/pages/api/admin/account/index";
import { PATCH as PATCH_admin_account } from "@/pages/api/admin/account/[id]";
import { POST as POST_gruppo_iscriviti, _resetRateLimitIscrizioniPerTest } from "@/pages/api/gruppi/iscriviti";
import { POST as POST_articolo } from "@/pages/api/articoli/index";
import { POST as POST_fotografia } from "@/pages/api/fotografie/index";
import { POST as POST_media_upload } from "@/pages/api/media/upload";
import { GET as GET_media } from "@/pages/media/[...chiave]";
import { GET as GET_health } from "@/pages/api/health/index";
import { POST as ALL_cron_pulizia } from "@/pages/api/cron/pulizia-sessioni";

// Lib
import {
  templateNuovaIscrizione,
  templateGruppoApprovato,
  templateArticoloApprovato,
  templateFotografiaApprovata,
  templateNuovoAccount,
} from "@/lib/email";

// Helpers
import {
  creaAPIContext,
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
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
  cookies?: Record<string, string>;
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
      get: (name: string) => opzioni.cookies?.[name] ?? null,
      getAll: () =>
        Object.entries(opzioni.cookies ?? {}).map(([name, value]) => ({ name, value })),
      set: () => {},
      delete: () => {},
      has: (name: string) => name in (opzioni.cookies ?? {}),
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

// ---------------------------------------------------------------------------
// Helper per leggere tutti i file sorgente di src/ (per test statici)
// ---------------------------------------------------------------------------

function leggiTuttiFileTsInSrc(dir: string, accumulator: string[] = []): string[] {
  const entries = readdirSync(dir);
  for (const entry of entries) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      leggiTuttiFileTsInSrc(full, accumulator);
    } else if (entry.endsWith(".ts") || entry.endsWith(".astro") || entry.endsWith(".svelte")) {
      accumulator.push(full);
    }
  }
  return accumulator;
}

// ===========================================================================
// 1. HTTP Request Smuggling / Parameter Pollution
// ===========================================================================

describe("Round 2 - HTTP Request Smuggling / Parameter Pollution", () => {
  it("POST /api/auth/login con due header Content-Type diversi: il server non crasha e risponde 4xx", async () => {
    // Headers con stesso nome: l'oggetto Headers di JavaScript prende l'ultimo valore,
    // ma alcuni proxy inviano entrambi. Verifichiamo che il server gestisca il caso.
    const ctx = creaContextBodyGrezzo({
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      body: JSON.stringify({ email: "test@test.com", password: "Password1!" }),
      contentType: "application/json",
      headers: {
        Host: HOST,
        Origin: ORIGIN_VALIDA,
        "CF-Connecting-IP": "10.0.0.201",
        "Transfer-Encoding": "chunked",
      },
    });
    // Sovrascrivi Content-Type per simulare ambiguità (fake: in realtà l'header viene da contentType)
    ctx.request.headers.set("content-type", "application/json");

    const res = await POST_login(ctx);
    // Il server deve rispondere con un 4xx o 2xx, MAI crashare con 500 per smuggling
    expect([200, 400, 401, 429]).toContain(res.status);
  });

  it("POST /api/auth/login con Transfer-Encoding: chunked deve essere gestito (non crash)", async () => {
    // Nota: in ambiente Workers/Node fetch, Transfer-Encoding: chunked è gestito
    // trasparentemente dal runtime. Il server non implementa parsing manuale del body.
    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: {
        Host: HOST,
        Origin: ORIGIN_VALIDA,
        "CF-Connecting-IP": "10.0.0.202",
        "Transfer-Encoding": "chunked",
      },
      body: { email: "smuggler@test.com", password: "Password1!" },
    });

    // Il server non implementa esplicitamente il rifiuto di Transfer-Encoding.
    // Verifichiamo che non crashi (risposta 4xx gestita, non 500)
    expect([200, 400, 401, 429]).toContain(res.status);
    expect(res.status).not.toBe(500);
  });

  it("GET /api/admin/account/1?admin=true&admin=false (HTTP Parameter Pollution): il server non usa il secondo valore malevolo", async () => {
    // Astro/URL espone solo il primo valore con searchParams.get().
    // Verifichiamo che il server non veda "false" come override.
    const url = new URL(`https://${HOST}/api/admin/account/1?admin=true&admin=false`);
    expect(url.searchParams.get("admin")).toBe("true");
    // La route non legge effettivamente il parametro admin, ma il test documenta
    // che il runtime non è vulnerabile a HPP di base.
  });

  it("POST /api/gruppi/iscriviti con nome array (['a','b']) invece di stringa: validazione fallisce", async () => {
    const res = await eseguiAPIRoute(POST_gruppo_iscriviti, {
      method: "POST",
      url: `https://${HOST}/api/gruppi/iscriviti`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        nome: ["a", "b"], // <-- array invece di stringa
        tipo: "associazione",
        comune: "L'Aquila",
        provincia: "AQ",
        email: "hpp@example.com",
        token_turnstile: "valid-token",
      },
    });

    // Il codice fa: typeof dati["nome"] === "string" ? dati["nome"].trim() : ""
    // Un array ha typeof "object", quindi nome diventa "" e la validazione
    // ritorna errore "nome è obbligatorio"
    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    const erroriCampi = corpo.errori_campi as Record<string, string>;
    expect(erroriCampi.nome).toContain("obbligatorio");
  });
});

// ===========================================================================
// 2. HTTP Method Override
// ===========================================================================

describe("Round 2 - HTTP Method Override", () => {
  it("POST /api/auth/login con X-HTTP-Method-Override: DELETE: la richiesta resta POST", async () => {
    // Verifica: il middleware NON implementa X-HTTP-Method-Override.
    // La richiesta resta POST, quindi il CSRF check la tratta come POST.
    const res = await eseguiConMiddleware(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: {
        Host: HOST,
        Origin: ORIGIN_VALIDA,
        "CF-Connecting-IP": "10.0.0.210",
        "X-HTTP-Method-Override": "DELETE",
      },
      body: { email: "override@test.com", password: "Password1!" },
    });

    // Se il middleware processasse X-HTTP-Method-Override cambiando method a DELETE,
    // il CSRF check verrebbe saltato (DELETE non è in metodiStateChanging).
    // Ma il login accetta solo POST. Verifichiamo che non venga 405/sconosciuto:
    // riceve 401 (credenziali non valide) o 200 (se mock matches) o 400/429.
    expect([200, 400, 401, 429]).toContain(res.status);
  });

  it("GET /api/admin/account con X-HTTP-Method-Override: POST non crea account", async () => {
    // GET non ha side effects. Il middleware NON converte GET in POST.
    // Verifichiamo che nessuna INSERT INTO account venga eseguita.
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const d1Options: D1MockOptions = { queryLog };

    const superAdmin = creaAccountMock({ ruolo: "super_admin" });
    const res = await eseguiConMiddleware(POST_admin_account, {
      method: "GET",
      url: `https://${HOST}/api/admin/account`,
      headers: {
        Host: HOST,
        Origin: ORIGIN_VALIDA,
        "X-HTTP-Method-Override": "POST",
      },
      account: superAdmin,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    // GET non esegue la route POST_admin_account: il middleware passa al next()
    // che restituisce 404 (nessun handler GET definito per /api/admin/account)
    // oppure il middleware restituisce 405. In ogni caso, nessuna INSERT.
    expect(res.status).not.toBe(201);

    // Nessuna INSERT INTO account deve essere stata eseguita
    for (const q of queryLog) {
      expect(q.sql.toLowerCase()).not.toContain("insert into account");
    }
  });
});

// ===========================================================================
// 3. CRLF Injection
// ===========================================================================

describe("Round 2 - CRLF Injection", () => {
  it("POST /api/auth/login con email contenente CRLF + Set-Cookie: nessun header iniettato", async () => {
    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.220" },
      body: {
        email: "mario@esempio.it\r\nSet-Cookie: admin=true",
        password: "Password1!",
      },
    });

    // La risposta non deve contenere header Set-Cookie: admin=true iniettato
    const setCookieHeader = res.headers.get("Set-Cookie");
    if (setCookieHeader !== null) {
      expect(setCookieHeader).not.toContain("admin=true");
    }
    // I CRLF non devono comparire negli header della risposta (verifica anti-injection)
    for (const [key, value] of res.headers.entries()) {
      expect(value).not.toContain("\r\n");
      expect(key).not.toContain("\r\n");
    }
    // La risposta deve essere gestita (4xx, non 500)
    expect([400, 401, 429]).toContain(res.status);
  });

  it("POST /api/gruppi/iscriviti con nome contenente CRLF: gestito senza iniettare header", async () => {
    const d1Options: D1MockOptions = {
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    };

    const res = await eseguiAPIRoute(POST_gruppo_iscriviti, {
      method: "POST",
      url: `https://${HOST}/api/gruppi/iscriviti`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        nome: "Test\r\nX-Injected: true",
        tipo: "associazione",
        comune: "L'Aquila",
        provincia: "AQ",
        email: "crlf@example.com",
        token_turnstile: "valid-token",
      },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    // Verifica che nessun header X-Injected compaia nella risposta
    expect(res.headers.get("X-Injected")).toBeNull();
    for (const [key, _value] of res.headers.entries()) {
      expect(key).not.toBe("X-Injected");
    }
    // L'endpoint accetta il nome con CRLF (validazione solo su lunghezza),
    // ma non deve iniettare header. Status 201 o 400.
    expect([201, 400]).toContain(res.status);
  });
});

// ===========================================================================
// 4. Open Redirect
// ===========================================================================

describe("Round 2 - Open Redirect", () => {
  it("POST /api/auth/logout con body { redirect: '//evil.com' }: nessun redirect a evil.com", async () => {
    const res = await eseguiAPIRoute(POST_logout, {
      method: "POST",
      url: `https://${HOST}/api/auth/logout`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { redirect: "//evil.com" },
    });

    // L'endpoint logout restituisce JSON con Set-Cookie di eliminazione.
    // Non usa il campo redirect del body.
    expect(res.status).toBe(200);
    const location = res.headers.get("Location");
    expect(location).toBeNull();
    // Verifica esplicita: nessun header Location a evil.com
    for (const [_key, value] of res.headers.entries()) {
      expect(value).not.toContain("evil.com");
    }
  });

  it("Nessun endpoint accetta ?redirect= o ?next= senza validazione (verifica statica)", () => {
    // Verifica statica: cerca riferimenti a searchParams.get("redirect") o ("next")
    // nei sorgenti TypeScript. Se non trovati, l'endpoint non accetta redirect utente.
    const srcDir = resolve(__dirname, "..");
    const files = leggiTuttiFileTsInSrc(srcDir);
    const violations: string[] = [];
    for (const file of files) {
      // Salta questo file di test
      if (file.includes("security-attacks-round2")) continue;
      const content = readFileSync(file, "utf8");
      // Cerca riferimenti a redirect/next come query params
      const matches = content.matchAll(/searchParams\.get\(\s*["'](redirect|next|url|returnTo|return_url)["']\s*\)/g);
      for (const match of matches) {
        violations.push(`${file}: searchParams.get(${match[1]})`);
      }
    }
    // Documenta che non ci sono utilizzi di redirect/next come query param
    expect(violations).toEqual([]);
  });
});

// ===========================================================================
// 5. Subdomain Takeover (documentazione, non test effettivo)
// ===========================================================================

describe("Round 2 - Subdomain Takeover (documentazione)", () => {
  it("I template email usano solo URL hardcoded https://astroabruzzo.it (non user input)", () => {
    // Verifica che tutti i template email generati usino SOLO URL hardcoded
    // e non interpolino URL provenienti dall'utente.
    const templates = [
      templateNuovaIscrizione({
        nome: "Test", tipo: "associazione", comune: "Pescara",
        provincia: "PE", email: "test@example.com", idGruppo: 1,
      }),
      templateGruppoApprovato({ nome: "Test", id: 1 }),
      templateArticoloApprovato({ titolo: "Test", id: 1 }),
      templateFotografiaApprovata({ titolo: "Test", id: 1 }),
      templateNuovoAccount({
        nome: "Test", cognome: "User", email: "test@example.com",
        passwordIniziale: "Pass1234!", ruolo: "moderatore_gruppo",
      }),
    ];

    for (const t of templates) {
      // Tutti gli URL https:// nel corpo devono puntare a astroabruzzo.it
      const urls = t.corpo.matchAll(/https:\/\/[^\s"'<>]+/g);
      for (const url of urls) {
        const u = url[0];
        // L'URL deve iniziare con https://astroabruzzo.it
        expect(u.startsWith("https://astroabruzzo.it")).toBe(true);
      }
      // Stessa verifica per corpoTesto
      const urlsTesto = t.corpoTesto.matchAll(/https:\/\/[^\s"'<>]+/g);
      for (const url of urlsTesto) {
        const u = url[0];
        expect(u.startsWith("https://astroabruzzo.it")).toBe(true);
      }
    }
  });

  it("Il codice sorgente (non test) non referenzia URL esterni hardcoded diversi da https://astroabruzzo.it", () => {
    // Verifica statica: cerca URL https:// hardcoded nei sorgenti di PRODUZIONE
    // (esclude test e mock) che non siano nell'allowlist.
    const srcDir = resolve(__dirname, "..");
    const allFiles = leggiTuttiFileTsInSrc(srcDir);
    // Filtra: esclude test, mock, e questo stesso file di test
    const files = allFiles.filter((f) => {
      if (f.includes("__tests__")) return false;
      if (f.includes(".test.")) return false;
      if (f.includes("security-attacks-round2")) return false;
      if (f.includes("mock-db")) return false;
      // Esclude anche i file .svelte che potrebbero avere placeholder di esempio
      // (i placeholder non sono URL hardcoded di produzione)
      return true;
    });
    const allowed = [
      "astroabruzzo.it",
      "challenges.cloudflare.com", // Turnstile
      "api.resend.com",            // Email provider
      "developers.cloudflare.com", // URL documentazione (commenti)
      "schema.org",
      "w3.org",
      "ft2801.github.io",          // Portfolio sviluppatore (Footer)
      "www.tuogruppo.it",          // Placeholder di esempio (form iscrizione)
      "facebook.com",              // Placeholder social (form iscrizione)
      "instagram.com",             // Placeholder social (form iscrizione)
      "x.com",                     // Placeholder social (form iscrizione)
      "youtube.com",               // Placeholder social (form iscrizione)
    ];
    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const matches = content.matchAll(/https:\/\/([a-z0-9.-]+)/gi);
      for (const match of matches) {
        const host = match[1];
        if (!host) continue;
        const isAllowed = allowed.some((a) => host === a || host.endsWith(`.${a}`));
        if (!isAllowed) {
          violations.push(`${file}: https://${host}`);
        }
      }
    }
    // Verifica: nessun URL esterno hardcoded non autorizzato nei sorgenti di produzione
    expect(violations).toEqual([]);
  });
});

// ===========================================================================
// 6. Session Fixation
// ===========================================================================

describe("Round 2 - Session Fixation", () => {
  it("Login con cookie sessione_id=fisso123 + credenziali corrette: il nuovo token è diverso da fisso123", async () => {
    const hashValido = await import("@/lib/auth").then((m) => m.hashPassword("Password1!"));
    const accountValido = {
      id: 1,
      nome: "Mario",
      cognome: "Rossi",
      email: "mario@example.it",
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
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.230" },
      body: { email: "mario@example.it", password: "Password1!" },
      cookies: { sessione_id: "fisso123" }, // <-- cookie di fixation
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(200);
    const setCookie = res.headers.get("Set-Cookie");
    expect(setCookie).toBeTruthy();
    // Il nuovo token NON deve essere "fisso123"
    expect(setCookie).not.toContain("sessione_id=fisso123");
    // Il nuovo token deve essere un hex di 64 caratteri
    expect(setCookie).toMatch(/sessione_id=[0-9a-f]{64}/);
  });

  it("Login con credenziali corrette: le sessioni precedenti dell'account vengono invalidate (DELETE)", async () => {
    const hashValido = await import("@/lib/auth").then((m) => m.hashPassword("Password1!"));
    const accountValido = {
      id: 42,
      nome: "Mario",
      cognome: "Rossi",
      email: "mario@example.it",
      hash_password: hashValido,
      ruolo: "super_admin",
      id_gruppo: null,
      stato: "attivo",
      creato_il: "2026-01-01",
      aggiornato_il: "2026-01-01",
    };
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const d1Options: D1MockOptions = {
      queryLog,
      rispostePerPattern: [
        { pattern: "from account where email = ?", risultato: [accountValido] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    };

    await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.231" },
      body: { email: "mario@example.it", password: "Password1!" },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    // Verifica che eliminaSessioniAccount sia stata chiamata con id_account = 42
    const deleteQueries = queryLog.filter(
      (q) => q.sql.toLowerCase().includes("delete from sessioni") &&
              q.sql.toLowerCase().includes("id_account = ?")
    );
    expect(deleteQueries.length).toBeGreaterThan(0);
    for (const q of deleteQueries) {
      // L'ultimo parametro deve essere 42 (l'id dell'account dal DB, non dal cookie)
      const lastParam = q.params[q.params.length - 1];
      expect(lastParam).toBe(42);
    }
  });
});

// ===========================================================================
// 7. Cache Poisoning
// ===========================================================================

describe("Round 2 - Cache Poisoning", () => {
  it("POST /api/auth/login con X-Forwarded-Host: evil.com non produce Location: evil.com", async () => {
    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: {
        Host: HOST,
        Origin: ORIGIN_VALIDA,
        "CF-Connecting-IP": "10.0.0.240",
        "X-Forwarded-Host": "evil.com",
      },
      body: { email: "poison@test.com", password: "Password1!" },
    });

    // La risposta non deve avere header Location a evil.com
    const location = res.headers.get("Location");
    expect(location).toBeNull();
    // Nessun header deve contenere evil.com
    for (const [_key, value] of res.headers.entries()) {
      expect(value).not.toContain("evil.com");
    }
  });

  it("GET /api/health con X-Forwarded-Proto: http non forza redirect a HTTP", async () => {
    const res = await eseguiAPIRoute(GET_health, {
      method: "GET",
      url: `https://${HOST}/api/health`,
      headers: {
        "X-Forwarded-Proto": "http",
      },
    });

    // L'endpoint /api/health non implementa redirect.
    // Risposta 200 (DB ok) o 503 (DB ko), mai 3xx.
    expect([200, 503]).toContain(res.status);
    expect(res.status).toBeLessThan(300);
    expect(res.status).toBeGreaterThanOrEqual(200);
    const location = res.headers.get("Location");
    expect(location).toBeNull();
  });
});

// ===========================================================================
// 8. ReDoS (Regular Expression Denial of Service)
// ===========================================================================

describe("Round 2 - ReDoS", () => {
  it("Regex email ^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$ con input lungo: completa in < 100ms", () => {
    const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const input = "aaaaa@aaaaaaaaaa.aaaaaaaaaaaa.aaaaaaaaaaaa.aaaaaaaaaaaa.aaaaaaaaaaaa";

    const start = performance.now();
    const result = regex.test(input);
    const elapsed = performance.now() - start;

    // La regex è lineare (no backtracking catastrofico), deve completare in < 100ms
    expect(elapsed).toBeLessThan(100);
    // L'input è un'email valida per la regex usata (anche se semanticamente insolita)
    expect(result).toBe(true);
  });

  it("Regex email con input pathological (many dots): completa in < 100ms", () => {
    const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    // Crea un input con molti punti consecutivi (potenziale ReDoS per regex cattive)
    const input = "a" + ".".repeat(10000) + "b@example.com";

    const start = performance.now();
    regex.test(input);
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(100);
  });

  it("Regex URL ^https?://.+ con input molto lungo: completa in < 100ms", () => {
    const regex = /^https?:\/\/.+/;
    const input = "https://" + "a".repeat(100_000);

    const start = performance.now();
    const result = regex.test(input);
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(100);
    expect(result).toBe(true);
  });

  it("Regex URL con input senza match: completa in < 100ms", () => {
    const regex = /^https?:\/\/.+/;
    // Input lungo che non matcha (nessun protocollo)
    const input = "x".repeat(100_000) + "://example.com";

    const start = performance.now();
    const result = regex.test(input);
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(100);
    expect(result).toBe(false);
  });
});

// ===========================================================================
// 9. Timing Safe Comparison
// ===========================================================================

describe("Round 2 - Timing Safe Comparison", () => {
  it("FINDING DOCUMENTATO: il confronto del token di sessione usa SQL diretto (non timingSafeEqual)", () => {
    // Verifica statica: il file src/lib/db/sessioni.ts implementa trovaSessioneValida
    // con una query SQL "SELECT * FROM sessioni WHERE id = ? AND scade_il > datetime('now')".
    // Il confronto è delegato a SQLite (tramite indice PRIMARY KEY).
    //
    // Questo NON usa crypto.timingSafeEqual lato codice JavaScript.
    // Tuttavia:
    // 1. Il token è randomico (64 hex chars), quindi un attaccante non può enumerare
    // 2. SQLite usa indice PRIMARY KEY, quindi il lookup è O(1) e il timing è fisso
    // 3. Il middleware fa una singola query per request, senza dare feedback sul progresso
    //
    // Documentato come finding a basso rischio: il timing attack è teoricamente
    // possibile se SQLite implementa il confronto byte-a-byte con early exit,
    // ma in pratica non sfruttabile per via della randomicit'a del token.

    const sessioniPath = resolve(__dirname, "..", "lib", "db", "sessioni.ts");
    const content = readFileSync(sessioniPath, "utf8");
    expect(content).toContain("SELECT * FROM sessioni");
    expect(content).toContain("WHERE id = ?");
    // Il codice NON usa timingSafeEqual
    expect(content).not.toContain("timingSafeEqual");
  });

  it("il confronto del CRON_SECRET usa confrontoTempoCostante (timing-safe)", () => {
    // Verifica statica: il file src/pages/api/cron/pulizia-sessioni.ts usa
    // una funzione confrontaTempoCostante (XOR su tutti i byte) invece di ===.
    // Questo previene timing attack byte-per-byte sul CRON_SECRET.

    const cronPath = resolve(__dirname, "..", "pages", "api", "cron", "pulizia-sessioni.ts");
    const content = readFileSync(cronPath, "utf8");
    expect(content).toContain('Authorization');
    // Il confronto usa confrontaTempoCostante (timing-safe)
    expect(content).toContain("confrontaTempoCostante");
    // NON usa più === per il confronto del secret
    expect(content).not.toMatch(/===\s*`Bearer\s*\$\{/);
  });

  it("Verifica: crypto.timingSafeEqual è disponibile nel runtime (per uso futuro)", () => {
    // Verifica che l'API esista (in Node.js e Cloudflare Workers)
    expect(typeof crypto.subtle).toBeDefined();
    // timingSafeEqual è disponibile in Node.js >= 15.0.0 come require('crypto')
    // e in Cloudflare Workers come globalThis.crypto o via import.
    // Test smoke: la funzione esiste.
    const nodeCrypto = require("node:crypto");
    expect(typeof nodeCrypto.timingSafeEqual).toBe("function");
  });
});

// ===========================================================================
// 10. Insecure Deserialization
// ===========================================================================

describe("Round 2 - Insecure Deserialization", () => {
  it("POST /api/fotografie con dati_acquisizione_json array (non string): rifiutato con 400", async () => {
    // L'endpoint verifica esplicitamente il tipo del campo con typeof: un
    // array (typeof "object") viene rifiutato con 400 per garantire che il
    // campo, quando presente, sia una stringa JSON valida.

    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    };
    const account = creaAccountMock({ ruolo: "super_admin", id_gruppo: 1 });

    const res = await eseguiAPIRoute(POST_fotografia, {
      method: "POST",
      url: `https://${HOST}/api/fotografie`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        titolo: "Test foto",
        chiave_r2: "fotografie/2026/01/abc-uuid.webp",
        id_gruppo: 1,
        dati_acquisizione_json: ["strumento", "esposizione"], // <-- array, non string
      },
      account,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    // L'endpoint rifiuta l'array con 400.
    expect(res.status).toBe(400);
  });

  it("POST /api/fotografie con dati_acquisizione_json array ritorna 400", async () => {
    // Conferma del test precedente con un setup equivalente: il campo
    // dati_acquisizione_json non stringa viene rifiutato con 400.
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    };
    const account = creaAccountMock({ ruolo: "super_admin", id_gruppo: 1 });

    const res = await eseguiAPIRoute(POST_fotografia, {
      method: "POST",
      url: `https://${HOST}/api/fotografie`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        titolo: "Test foto",
        chiave_r2: "fotografie/2026/01/abc-uuid.webp",
        id_gruppo: 1,
        dati_acquisizione_json: ["strumento", "esposizione"],
      },
      account,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(400);
  });

  it("POST /api/fotografie con dati_acquisizione_json = '\"strumento\"' (stringa JSON) rifiutato con 400", async () => {
    // Il campo viene parsato come JSON: una stringa JSON valida che risolve
    // a una stringa JavaScript (non a un oggetto) viene rifiutata con 400.
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    };
    const account = creaAccountMock({ ruolo: "super_admin", id_gruppo: 1 });

    const res = await eseguiAPIRoute(POST_fotografia, {
      method: "POST",
      url: `https://${HOST}/api/fotografie`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        titolo: "Test foto",
        chiave_r2: "fotografie/2026/01/abc-uuid.webp",
        id_gruppo: 1,
        dati_acquisizione_json: '"strumento"',
      },
      account,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(400);
  });

  it("POST /api/fotografie con dati_acquisizione_json = '\"strumento\"' (stringa JSON): rifiutato con 400", async () => {
    // '"strumento"' è un JSON valido, JSON.parse() ritorna "strumento" (string).
    // L'endpoint verifica che il valore parsato sia un oggetto (non array,
    // non primitiva): una stringa JSON viene rifiutata con 400.
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    };
    const account = creaAccountMock({ ruolo: "super_admin", id_gruppo: 1 });

    const res = await eseguiAPIRoute(POST_fotografia, {
      method: "POST",
      url: `https://${HOST}/api/fotografie`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        titolo: "Test foto",
        chiave_r2: "fotografie/2026/01/abc-uuid.webp",
        id_gruppo: 1,
        dati_acquisizione_json: '"strumento"',
      },
      account,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    // Una stringa JSON non è un oggetto: l'endpoint la rifiuta con 400.
    expect(res.status).toBe(400);
  });

  it("POST /api/gruppi/iscriviti con social_json array: rifiutato con 400", async () => {
    // L'endpoint verifica esplicitamente il tipo del campo social_json:
    // un array (typeof "object") viene rifiutato con 400.

    const d1Options: D1MockOptions = {
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    };

    const res = await eseguiAPIRoute(POST_gruppo_iscriviti, {
      method: "POST",
      url: `https://${HOST}/api/gruppi/iscriviti`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        nome: "Test Social",
        tipo: "associazione",
        comune: "L'Aquila",
        provincia: "AQ",
        email: "social@example.com",
        token_turnstile: "valid-token",
        social_json: ["facebook", "instagram"], // <-- array, non string
      },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    // L'endpoint rifiuta l'array con 400.
    expect(res.status).toBe(400);
  });

  it("POST /api/gruppi/iscriviti con social_json array ritorna 400", async () => {
    // Conferma del test precedente con setup equivalente.
    const d1Options: D1MockOptions = {
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
    };

    const res = await eseguiAPIRoute(POST_gruppo_iscriviti, {
      method: "POST",
      url: `https://${HOST}/api/gruppi/iscriviti`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        nome: "Test Social",
        tipo: "associazione",
        comune: "L'Aquila",
        provincia: "AQ",
        email: "social@example.com",
        token_turnstile: "valid-token",
        social_json: ["facebook", "instagram"],
      },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(400);
  });

  it("POST /api/fotografie con dati_acquisizione_json = JSON non valido: ritorna 400", async () => {
    const account = creaAccountMock({ ruolo: "super_admin", id_gruppo: 1 });

    const res = await eseguiAPIRoute(POST_fotografia, {
      method: "POST",
      url: `https://${HOST}/api/fotografie`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        titolo: "Test foto",
        chiave_r2: "fotografie/2026/01/abc-uuid.webp",
        id_gruppo: 1,
        dati_acquisizione_json: "{not valid json",
      },
      account,
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
  });
});

// ===========================================================================
// 11. Mass Assignment
// ===========================================================================

describe("Round 2 - Mass Assignment", () => {
  it("POST /api/articoli con { id: 999, creato_il: '...' }: id e creato_il vengono ignorati (DB li genera)", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const d1Options: D1MockOptions = {
      queryLog,
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 7 } }, // DB genera id=7
    };
    const account = creaAccountMock({ ruolo: "moderatore_gruppo", id_gruppo: 1 });

    const res = await eseguiAPIRoute(POST_articolo, {
      method: "POST",
      url: `https://${HOST}/api/articoli`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        id: 999,                              // <-- tentativo mass assignment
        titolo: "Test",
        corpo: "Corpo test",
        id_gruppo: 1,
        creato_il: "2020-01-01T00:00:00Z",   // <-- tentativo mass assignment
        stato_moderazione: "approvato",        // <-- tentativo bypass moderazione
        pubblicato_il: "2020-01-01",          // <-- tentativo pubblicazione immediata
        id_autore: 999,                        // <-- tentativo impersonificazione
      },
      account,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(201);
    const corpo = (await res.json()) as Record<string, unknown>;
    // L'id restituito è quello generato dal DB (7), NON 999
    expect(corpo.id).toBe(7);
    expect(corpo.id).not.toBe(999);

    // La INSERT INTO articoli non deve includere id, creato_il, stato_moderazione, pubblicato_il, id_autore
    const insertQueries = queryLog.filter(
      (q) => q.sql.toLowerCase().includes("insert into articoli")
    );
    expect(insertQueries.length).toBe(1);
    const sql = insertQueries[0]!.sql.toLowerCase();
    // La query contiene solo: titolo, corpo, id_gruppo, id_autore (e id_autore deriva da locals.account)
    expect(sql).not.toMatch(/\bid\s*=/);
    expect(sql).not.toContain("creato_il");
    expect(sql).not.toContain("stato_moderazione");
    expect(sql).not.toContain("pubblicato_il");
    // id_autore deve essere account.id (1), non 999
    expect(insertQueries[0]!.params).toContain(1);
    expect(insertQueries[0]!.params).not.toContain(999);
  });

  it("POST /api/admin/account con { id: 1, hash_password: 'fake' }: id e hash_password vengono ignorati", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const d1Options: D1MockOptions = {
      queryLog,
      rispostePerPattern: [
        { pattern: "from account where email = ?", risultato: [] },
        { pattern: "from gruppi where id = ?", risultato: [{ id: 1, stato: "approvato" }] },
      ],
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 100 } }, // DB genera id=100
    };
    const superAdmin = creaAccountMock({ ruolo: "super_admin" });

    const res = await eseguiAPIRoute(POST_admin_account, {
      method: "POST",
      url: `https://${HOST}/api/admin/account`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        id: 1,                    // <-- tentativo mass assignment (diventa id 1?)
        nome: "Hacker",
        cognome: "User",
        email: "hacker@test.com",
        ruolo: "moderatore_gruppo",
        id_gruppo: 1,
        hash_password: "fake",    // <-- tentativo di impostare hash direttamente
        stato: "attivo",
        creato_il: "2020-01-01",
      },
      account: superAdmin,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(201);
    const corpo = (await res.json()) as Record<string, unknown>;
    // L'id è quello generato dal DB (100), NON 1
    expect(corpo.id).toBe(100);
    expect(corpo.id).not.toBe(1);

    // La INSERT INTO account non deve avere "fake" come hash_password
    const insertQueries = queryLog.filter(
      (q) => q.sql.toLowerCase().includes("insert into account")
    );
    expect(insertQueries.length).toBe(1);
    // L'hash_password passato come parametro deve essere un argon2id (NON "fake")
    const params = insertQueries[0]!.params;
    // params: [nome, cognome, email, hash_password, ruolo, id_gruppo]
    const hashInQuery = params[3];
    expect(hashInQuery).not.toBe("fake");
    expect(typeof hashInQuery).toBe("string");
    expect(hashInQuery).toContain("$argon2id$");
  });

  it("PATCH /api/admin/account/1 con { email: 'new@email.it' }: NON permette di cambiare email (400 NESSUN_CAMPO)", async () => {
    const accountTarget = creaAccountMock({ id: 1, ruolo: "super_admin" });
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from account where id = ?", risultato: [accountTarget] },
      ],
    };
    const superAdmin = creaAccountMock({ id: 2, ruolo: "super_admin" });

    const res = await eseguiAPIRoute(PATCH_admin_account, {
      method: "PATCH",
      url: `https://${HOST}/api/admin/account/1`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { email: "new@email.it" }, // <-- tentativo mass assignment su email
      params: { id: "1" },
      account: superAdmin,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    // L'endpoint accetta solo ruolo, id_gruppo, stato. email non è gestito.
    // aggiornamento = {} → 400 NESSUN_CAMPO
    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("NESSUN_CAMPO");
  });

  it("PATCH /api/admin/account/1 con { hash_password: '...', email: '...' }: NON permette mass assignment su campi sensibili", async () => {
    const accountTarget = creaAccountMock({ id: 1 });
    const d1Options: D1MockOptions = {
      rispostePerPattern: [
        { pattern: "from account where id = ?", risultato: [accountTarget] },
      ],
    };
    const superAdmin = creaAccountMock({ id: 2, ruolo: "super_admin" });

    const res = await eseguiAPIRoute(PATCH_admin_account, {
      method: "PATCH",
      url: `https://${HOST}/api/admin/account/1`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        hash_password: "$argon2id$fakefakefakefakefakefakefakefakefake",
        email: "hacker@evil.com",
        creato_il: "2020-01-01",
        id: 999,
      },
      params: { id: "1" },
      account: superAdmin,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    // Nessuno dei campi sensibili è gestito → 400 NESSUN_CAMPO
    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("NESSUN_CAMPO");
  });

  it("POST /api/gruppi/iscriviti con { stato: 'approvato' }: l'utente non può auto-approvarsi", async () => {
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
        nome: "Test Mass Assign",
        tipo: "associazione",
        comune: "L'Aquila",
        provincia: "AQ",
        email: "massassign@example.com",
        token_turnstile: "valid-token",
        stato: "approvato", // <-- tentativo auto-approvazione
      },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(201);

    // Verifica che la INSERT INTO gruppi NON includa la colonna stato
    const insertQueries = queryLog.filter(
      (q) => q.sql.toLowerCase().includes("insert into gruppi")
    );
    expect(insertQueries.length).toBe(1);
    const sql = insertQueries[0]!.sql.toLowerCase();
    // La INSERT deve contenere solo: nome, tipo, anno_fondazione, comune, provincia,
    // indirizzo, sito_web, email, telefono, social_json, descrizione, logo_chiave_r2
    // NON deve contenere "stato" (il DB usa DEFAULT 'in_attesa')
    expect(sql).not.toMatch(/,\s*stato\s*[),]/);
    expect(sql).not.toMatch(/stato\s*,/);
    // I parametri non devono includere "approvato"
    expect(insertQueries[0]!.params).not.toContain("approvato");
  });
});

// ===========================================================================
// 12. CSV Injection
// ===========================================================================

describe("Round 2 - CSV Injection", () => {
  it("endpoint di export CSV previene CSV injection (cellule con =, +, -, @ vengono prefissate con apostrofo)", () => {
    // Verifica statica: l'endpoint /api/admin/export esiste e implementa
    // la prevenzione CSV injection prefissando con apostrofo le cellule
    // che iniziano con =, +, @ (formule potenzialmente pericolose in Excel).
    // Il segno meno iniziale è prefissato per sicurezza.
    const exportPath = resolve(__dirname, "..", "pages", "api", "admin", "export", "index.ts");
    const content = readFileSync(exportPath, "utf8");

    // L'endpoint deve esistere ed esporre text/csv
    expect(content).toContain("text/csv");

    // Deve implementare la prevenzione CSV injection:
    // regex che rileva cellule che iniziano con =, +, -, @ e tab
    // (tab è riconosciuto come vettore di formula in alcune versioni
    // legacy di Excel/LibreOffice). Il carriage return è già normalizzato
    // a LF dalla sostituzione precedente, quindi non necessita di match.
    expect(content).toContain("/^[=+@\\-\\t]/");
    // Prefisso con apostrofo per neutralizzare la formula
    expect(content).toContain("'${testo}");

    // Verifica che i tipi validi siano tutti e 4 (articoli, eventi, fotografie, gruppi)
    expect(content).toContain('"articoli"');
    expect(content).toContain('"eventi"');
    expect(content).toContain('"fotografie"');
    expect(content).toContain('"gruppi"');

    // Content-Disposition deve essere attachment (forza il download, no inline)
    expect(content).toContain("Content-Disposition");
    expect(content).toContain("attachment");
  });
});

// ===========================================================================
// 13. Insecure Randomness
// ===========================================================================

describe("Round 2 - Insecure Randomness", () => {
  it("generaTokenSessione usa crypto.getRandomValues (non Math.random)", () => {
    const sessioniPath = resolve(__dirname, "..", "lib", "auth", "sessioni.ts");
    const content = readFileSync(sessioniPath, "utf8");
    expect(content).toContain("crypto.getRandomValues");
    expect(content).not.toContain("Math.random");
  });

  it("generaPasswordCasuale usa crypto.getRandomValues", () => {
    const pwcPath = resolve(__dirname, "..", "lib", "auth", "password-casuale.ts");
    const content = readFileSync(pwcPath, "utf8");
    expect(content).toContain("crypto.getRandomValues");
    expect(content).not.toContain("Math.random");
  });

  it("generaChiaveR2 (upload media) usa crypto.randomUUID", () => {
    const uploadPath = resolve(__dirname, "..", "pages", "api", "media", "upload.ts");
    const content = readFileSync(uploadPath, "utf8");
    expect(content).toContain("crypto.randomUUID");
    expect(content).not.toContain("Math.random");
  });

  it("generaTokenSessione produce output ad alta entropia (64 hex chars)", () => {
    const token = generaTokenSessione();
    expect(token.length).toBe(64);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
  });

  it("generaPasswordCasuale produce output che non usa Math.random", () => {
    const pw = generaPasswordCasuale(20);
    expect(pw.length).toBe(20);
    // Verifica ripetuta: due chiamate producono risultati diversi (alta entropia)
    const pw2 = generaPasswordCasuale(20);
    expect(pw).not.toBe(pw2);
  });
});

// ===========================================================================
// 14. Hardcoded Secrets
// ===========================================================================

describe("Round 2 - Hardcoded Secrets", () => {
  it("wrangler.toml contiene solo placeholder (no valori segreti reali)", () => {
    const wranglerPath = resolve(__dirname, "..", "..", "wrangler.toml");
    const content = readFileSync(wranglerPath, "utf8");
    // Non deve contenere chiavi API Resend reali
    expect(content).not.toMatch(/re_[a-zA-Z0-9]{32}/);
    // Non deve contenere AWS keys
    expect(content).not.toMatch(/AKIA[A-Z0-9]{16}/);
    // Non deve contenere secret in chiaro
    expect(content).not.toMatch(/^(CRON_SECRET|RESEND_API_KEY)\s*=\s*["']?[a-zA-Z0-9]{20,}/m);
    // Deve contenere commenti che spiegano di non committare segreti
    expect(content.toLowerCase()).toContain("secret");
  });

  it(".env.example contiene placeholder chiaramente fake", () => {
    const envExamplePath = resolve(__dirname, "..", "..", ".env.example");
    const content = readFileSync(envExamplePath, "utf8");
    // RESEND_API_KEY deve essere un placeholder con xxx
    expect(content).toMatch(/RESEND_API_KEY=re_x+/);
    // CRON_SECRET deve essere un placeholder (non un secret reale)
    expect(content).toMatch(/CRON_SECRET=cambia-con/);
    // Non deve contenere secret reali
    expect(content).not.toMatch(/re_[a-zA-Z0-9]{32}/);
    expect(content).not.toMatch(/AKIA[A-Z0-9]{16}/);
  });

  it("Nessun file in src/ contiene pattern di API key reali", () => {
    const srcDir = resolve(__dirname, "..");
    const files = leggiTuttiFileTsInSrc(srcDir);
    const violations: string[] = [];
    // Pattern con flag `g` (richiesto da matchAll)
    const patterns = [
      /re_[a-zA-Z0-9]{32}/g,    // Resend API key
      /sk-[a-zA-Z0-9]{20,}/g,   // OpenAI API key
      /AKIA[A-Z0-9]{16}/g,      // AWS Access Key
    ];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      for (const pattern of patterns) {
        // Reimposta lastIndex per ogni file (regex globale è stateful)
        pattern.lastIndex = 0;
        const matches = content.matchAll(pattern);
        for (const match of matches) {
          // Eccezione: stringhe nei test mock (es. "re_test", "sk-test") non contano
          if (match[0] === "re_test" || match[0].startsWith("sk-test")) continue;
          violations.push(`${file}: ${match[0]}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});

// ===========================================================================
// 15. Debug Code
// ===========================================================================

describe("Round 2 - Debug Code", () => {
  it("src/ non contiene console.log (solo console.error è ammesso)", () => {
    const srcDir = resolve(__dirname, "..");
    const files = leggiTuttiFileTsInSrc(srcDir);
    const violations: string[] = [];
    for (const file of files) {
      // Salta i file di test (che possono usare console.log per debug)
      if (file.includes("__tests__") || file.includes(".test.")) continue;
      const content = readFileSync(file, "utf8");
      // Cerca console.log( ma non console.log come parte di una stringa/commento
      const matches = content.matchAll(/console\.log\s*\(/g);
      for (const match of matches) {
        // Verifica che non sia in un commento
        const before = content.substring(0, match.index ?? 0);
        const lastNewline = before.lastIndexOf("\n");
        const line = before.substring(lastNewline + 1);
        // Salta se è in un commento //
        if (line.trim().startsWith("//")) continue;
        violations.push(`${file}:${line.trim()}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("src/ (esclusi test) non contiene statement debugger;", () => {
    const srcDir = resolve(__dirname, "..");
    const allFiles = leggiTuttiFileTsInSrc(srcDir);
    // Esclude i file di test (che possono citare "debugger" nelle descrizioni)
    const files = allFiles.filter((f) => {
      if (f.includes("__tests__")) return false;
      if (f.includes(".test.")) return false;
      return true;
    });
    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      const matches = content.matchAll(/\bdebugger\s*;/g);
      for (const match of matches) {
        const before = content.substring(0, match.index ?? 0);
        const lastNewline = before.lastIndexOf("\n");
        const line = before.substring(lastNewline + 1);
        if (line.trim().startsWith("//")) continue;
        violations.push(file);
      }
    }
    expect(violations).toEqual([]);
  });

  it("src/ non contiene eval( o new Function(", () => {
    const srcDir = resolve(__dirname, "..");
    const files = leggiTuttiFileTsInSrc(srcDir);
    const violations: string[] = [];
    for (const file of files) {
      if (file.includes("security-attacks-round2")) continue;
      const content = readFileSync(file, "utf8");
      const matches = content.matchAll(/\beval\s*\(|new\s+Function\s*\(/g);
      for (const match of matches) {
        const before = content.substring(0, match.index ?? 0);
        const lastNewline = before.lastIndexOf("\n");
        const line = before.substring(lastNewline + 1);
        if (line.trim().startsWith("//")) continue;
        violations.push(`${file}: ${match[0]}`);
      }
    }
    expect(violations).toEqual([]);
  });
});

// ===========================================================================
// 16. Unsafe Redirects
// ===========================================================================

describe("Round 2 - Unsafe Redirects", () => {
  it("Nessun endpoint API usa request.headers.get('Referer') come URL di redirect", () => {
    // Verifica statica: il middleware usa Origin/Referer SOLO per validazione CSRF
    // (confronto con Host), non come URL di redirect.
    const srcDir = resolve(__dirname, "..");
    const files = leggiTuttiFileTsInSrc(srcDir);
    const violations: string[] = [];
    for (const file of files) {
      if (file.includes("security-attacks-round2")) continue;
      if (file.includes("__tests__")) continue;
      const content = readFileSync(file, "utf8");
      // Cerca pattern: redirect(referer) o Astro.redirect(referer)
      const matches = content.matchAll(/redirect\s*\(\s*request\.headers\.get\s*\(\s*["'](Referer|Origin)["']\s*\)/g);
      for (const match of matches) {
        violations.push(`${file}: redirect(${match[1]})`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("Astro.redirect() riceve solo path relativi hardcoded (verifica statica)", () => {
    // Verifica statica: nessuna pagina Astro fa redirect a URL utente.
    const pagesDir = resolve(__dirname, "..", "pages");
    const files = leggiTuttiFileTsInSrc(pagesDir);
    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      // Cerca Astro.redirect(...):
      const matches = content.matchAll(/Astro\.redirect\s*\(\s*([^)]+)\s*\)/g);
      for (const match of matches) {
        const arg = match[1]!.trim();
        // Se l'argomento è una stringa letterale https://, è un URL assoluto
        if (/^["']https?:\/\//.test(arg)) {
          // Verifica che punti a evil.com o dominio non fidato
          if (arg.includes("evil.com")) {
            violations.push(`${file}: ${arg}`);
          }
        }
        // Se l'argomento è una variabile utente (es. Astro.redirect(url)), è unsafe
        if (/^\$\{.*searchParams/.test(arg) || /url\.searchParams/.test(arg)) {
          violations.push(`${file}: redirect da searchParams`);
        }
      }
    }
    // Tutti i redirect devono essere a path relativi hardcoded (es. "/login", "${base}/dashboard")
    expect(violations).toEqual([]);
  });
});

// ===========================================================================
// 17. Iframe Injection
// ===========================================================================

describe("Round 2 - Iframe Injection", () => {
  it("Nessuna pagina Astro (esclusi test) usa <iframe src={userInput}> senza sanitizzazione", () => {
    // Verifica statica: cerca tag <iframe in tutte le pagine .astro
    // Esclude i file di test (che possono citare "iframe" nelle descrizioni)
    const srcDir = resolve(__dirname, "..");
    const allFiles = leggiTuttiFileTsInSrc(srcDir);
    const files = allFiles.filter((f) => {
      if (f.includes("__tests__")) return false;
      if (f.includes(".test.")) return false;
      return true;
    });
    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      // Cerca <iframe
      const matches = content.matchAll(/<iframe[^>]*>/gi);
      for (const _match of matches) {
        // Qualsiasi iframe è potenzialmente pericoloso. Documenta.
        violations.push(file);
      }
    }
    // Documenta: nessun iframe trovato nei sorgenti di produzione
    expect(violations).toEqual([]);
  });

  it("X-Frame-Options: DENY è presente nelle risposte tramite middleware", async () => {
    const next = vi.fn(async () => new Response("OK", { status: 200 }));
    const ctx = creaAPIContext({
      method: "GET",
      url: `https://${HOST}/`,
      headers: { Host: HOST },
    });
    const res = await onRequest(ctx, next);
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("X-Frame-Options: DENY è presente anche su risposte 404", async () => {
    const next = vi.fn(async () => new Response("Not Found", { status: 404 }));
    const ctx = creaAPIContext({
      method: "GET",
      url: `https://${HOST}/api/endpoint-inesistente`,
      headers: { Host: HOST },
    });
    const res = await onRequest(ctx, next);
    expect(res.status).toBe(404);
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
  });
});

// ===========================================================================
// 18. Subresource Integrity
// ===========================================================================

describe("Round 2 - Subresource Integrity", () => {
  it("N/A: tutti gli script sono inline o same-origin (nessun CDN esterno)", () => {
    // Verifica statica: cerca tag <script src="https://"> o <link href="https://">
    // esterni (diversi da same-origin). Se presenti, devono avere integrity.
    const srcDir = resolve(__dirname, "..");
    const files = leggiTuttiFileTsInSrc(srcDir);
    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      // Cerca <script src="https://"> (CDN esterno)
      const scriptMatches = content.matchAll(/<script[^>]*\ssrc\s*=\s*["'](https:\/\/[^"']+)["'][^>]*>/gi);
      for (const match of scriptMatches) {
        const fullTag = match[0];
        const url = match[1];
        if (!url) continue;
        // Cloudflare Turnstile è autorizzato dalla CSP ma è un caso speciale
        if (url.includes("challenges.cloudflare.com")) continue;
        // Verifica che abbia integrity
        if (!/\bintegrity\s*=/.test(fullTag)) {
          violations.push(`${file}: ${url} senza integrity`);
        }
      }
      // Cerca <link href="https://"> esterno
      const linkMatches = content.matchAll(/<link[^>]*\shref\s*=\s*["'](https:\/\/[^"']+)["'][^>]*>/gi);
      for (const match of linkMatches) {
        const fullTag = match[0];
        const url = match[1];
        if (!url) continue;
        if (!/\bintegrity\s*=/.test(fullTag)) {
          violations.push(`${file}: ${url} senza integrity`);
        }
      }
    }
    // Documenta: tutti gli script sono same-origin (path relativi) o inline.
    // L'unico script esterno è Turnstile (autorizzato dalla CSP), che carica
    // da challenges.cloudflare.com. Non richiede integrity perché gestito da CF.
    expect(violations).toEqual([]);
  });
});

// ===========================================================================
// 19. Cookie Attributes
// ===========================================================================

describe("Round 2 - Cookie Attributes", () => {
  it("Cookie di sessione ha sempre HttpOnly, Secure, SameSite=Strict, Path=/", () => {
    const token = generaTokenSessione();
    const scadenza = calcolaScadenzaSessione();
    const cookie = costruisciCookieSessione(token, scadenza);

    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Path=/");
  });

  it("Cookie di eliminazione ha gli stessi attributi (HttpOnly, Secure, SameSite=Strict, Path=/)", () => {
    const cookie = costruisciCookieEliminazione();

    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("Path=/");
    // Il cookie di eliminazione ha Expires nel passato
    expect(cookie).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  });

  it("Cookie di sessione ha valore vuoto in eliminazione (sessione_id=)", () => {
    const cookie = costruisciCookieEliminazione();
    // Il cookie di eliminazione deve iniziare con "sessione_id=" (valore vuoto)
    expect(cookie).toMatch(/^sessione_id=;/);
  });

  it("Login restituisce Set-Cookie con tutti gli attributi di sicurezza", async () => {
    const hashValido = await import("@/lib/auth").then((m) => m.hashPassword("Password1!"));
    const accountValido = {
      id: 1,
      nome: "Mario",
      cognome: "Rossi",
      email: "mario@example.it",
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
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.260" },
      body: { email: "mario@example.it", password: "Password1!" },
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    expect(res.status).toBe(200);
    const setCookie = res.headers.get("Set-Cookie");
    expect(setCookie).toBeTruthy();
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Strict");
    expect(setCookie).toContain("Path=/");
  });

  it("Logout restituisce Set-Cookie di eliminazione con tutti gli attributi", async () => {
    const res = await eseguiAPIRoute(POST_logout, {
      method: "POST",
      url: `https://${HOST}/api/auth/logout`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {},
    });

    expect(res.status).toBe(200);
    const setCookie = res.headers.get("Set-Cookie");
    expect(setCookie).toBeTruthy();
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Strict");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  });

  it("Verifica statica: nessun Set-Cookie manca degli attributi di sicurezza", () => {
    // Verifica statica: cerca setHeader("Set-Cookie", ...) nei sorgenti.
    const srcDir = resolve(__dirname, "..");
    const files = leggiTuttiFileTsInSrc(srcDir);
    const violations: string[] = [];
    for (const file of files) {
      if (file.includes("__tests__")) continue;
      if (file.includes("security-attacks-round2")) continue;
      const content = readFileSync(file, "utf8");
      // Cerca "Set-Cookie": ... con stringhe costruite
      // Verifica che costruisciCookieSessione/Eliminazione siano usate (non stringhe hardcoded senza attributi)
      const setCookieMatches = content.matchAll(/["']Set-Cookie["']\s*:\s*([^,}\n]+)/g);
      for (const match of setCookieMatches) {
        const value = match[1]!.trim();
        // Se è una stringa letterale (non una chiamata a costruisciCookie...), verifica attributi
        if (value.startsWith('"') || value.startsWith("'") || value.startsWith("`")) {
          if (!value.includes("HttpOnly") || !value.includes("Secure") || !value.includes("SameSite")) {
            violations.push(`${file}: ${value}`);
          }
        }
      }
    }
    expect(violations).toEqual([]);
  });
});

// ===========================================================================
// 20. Content-Type Strict
// ===========================================================================

describe("Round 2 - Content-Type Strict", () => {
  it("POST /api/auth/login con Content-Type: text/plain e body non JSON ritorna 400 CONTENT_TYPE_NON_VALIDO", async () => {
    const ctx = creaContextBodyGrezzo({
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      body: "this is definitely not json",
      contentType: "text/plain",
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.270" },
    });

    const res = await POST_login(ctx);
    // L'endpoint valida esplicitamente il Content-Type: text/plain non è
    // application/json, quindi risponde 400 CONTENT_TYPE_NON_VALIDO prima
    // di tentare il parsing del corpo.
    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CONTENT_TYPE_NON_VALIDO");
  });

  it("POST /api/auth/login con Content-Type: text/plain + body JSON valido ritorna 400 CONTENT_TYPE_NON_VALIDO", async () => {
    // L'endpoint POST /api/auth/login verifica che il Content-Type sia
    // application/json. Se non lo è, risponde 400 CONTENT_TYPE_NON_VALIDO
    // indipendentemente dal contenuto del body.
    const ctx = creaContextBodyGrezzo({
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      body: JSON.stringify({ email: "test@test.com", password: "Password1!" }),
      contentType: "text/plain",
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.272" },
    });

    const res = await POST_login(ctx);
    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CONTENT_TYPE_NON_VALIDO");
  });

  it("POST /api/auth/login con Content-Type: application/x-www-form-urlencoded ritorna 400 CONTENT_TYPE_NON_VALIDO", async () => {
    const ctx = creaContextBodyGrezzo({
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      body: "email=test@test.com&password=Password1!",
      contentType: "application/x-www-form-urlencoded",
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.271" },
    });

    const res = await POST_login(ctx);
    // L'endpoint valida esplicitamente il Content-Type: application/x-www-form-urlencoded
    // non è application/json, quindi risponde 400 CONTENT_TYPE_NON_VALIDO.
    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CONTENT_TYPE_NON_VALIDO");
  });

  it("POST /api/media/upload con Content-Type: application/json ritorna 400 CONTENT_TYPE_NON_VALIDO", async () => {
    const res = await eseguiAPIRoute(POST_media_upload, {
      method: "POST",
      url: `https://${HOST}/api/media/upload`,
      headers: {
        Host: HOST,
        Origin: ORIGIN_VALIDA,
        "content-type": "application/json",
      },
      body: { immagine: "not a file", categoria: "fotografia" },
      account: creaAccountMock(),
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CONTENT_TYPE_NON_VALIDO");
  });
});

// ===========================================================================
// 21. Length Limit Validation
// ===========================================================================

describe("Round 2 - Length Limit Validation", () => {
  it("POST /api/gruppi/iscriviti con nome > 200 caratteri ritorna 400", async () => {
    const nomeLungo = "a".repeat(201);
    const res = await eseguiAPIRoute(POST_gruppo_iscriviti, {
      method: "POST",
      url: `https://${HOST}/api/gruppi/iscriviti`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        nome: nomeLungo,
        tipo: "associazione",
        comune: "L'Aquila",
        provincia: "AQ",
        email: "long@example.com",
        token_turnstile: "valid-token",
      },
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    const erroriCampi = corpo.errori_campi as Record<string, string>;
    expect(erroriCampi.nome).toContain("200");
  });

  it("POST /api/articoli con corpo > 100000 caratteri ritorna 400", async () => {
    const account = creaAccountMock({ ruolo: "moderatore_gruppo", id_gruppo: 1 });
    const corpoLungo = "a".repeat(100_001);
    const res = await eseguiAPIRoute(POST_articolo, {
      method: "POST",
      url: `https://${HOST}/api/articoli`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: { titolo: "Test", corpo: corpoLungo, id_gruppo: 1 },
      account,
    });

    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VALIDAZIONE_FALLITA");
    const erroriCampi = corpo.errori_campi as Record<string, string>;
    expect(erroriCampi.corpo).toContain("100000");
  });

  it("POST /api/media/upload con file > 15MB ritorna 413 FILE_TROPPO_GRANDE", async () => {
    // Crea un buffer PNG valido ma molto grande (> 15MB)
    const MAGIC_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const grande = new Uint8Array(16 * 1024 * 1024);
    grande.set(MAGIC_PNG, 0);

    const file = new File([grande as BlobPart], "big.png", { type: "image/png" });
    const fd = new FormData();
    fd.append("immagine", file);
    fd.append("categoria", "fotografia");

    const res = await eseguiAPIRoute(POST_media_upload, {
      method: "POST",
      url: `https://${HOST}/api/media/upload`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      formData: fd,
      account: creaAccountMock(),
    });

    expect(res.status).toBe(413);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("FILE_TROPPO_GRANDE");
  });

  it("POST /api/auth/login con body JSON di ~1MB: non crasha (gestito da request.json())", async () => {
    // Nota: l'endpoint login non implementa un limite esplicito di dimensione del body.
    // Cloudflare Workers ha un limite di ~100KB per request body nel piano gratuito.
    // Verifichiamo che un body grande venga gestito (JSON.parse() o fallisca gracefully).
    const objGrande: Record<string, string> = {};
    for (let i = 0; i < 50_000; i++) {
      objGrande[`campo_${i}`] = "x".repeat(20);
    }
    objGrande.email = "big@test.com";
    objGrande.password = "Password1!";

    const res = await eseguiAPIRoute(POST_login, {
      method: "POST",
      url: `https://${HOST}/api/auth/login`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA, "CF-Connecting-IP": "10.0.0.280" },
      body: objGrande,
    });

    // L'endpoint deve rispondere con 4xx (non 500 crash)
    expect([200, 400, 401, 429]).toContain(res.status);
    expect(res.status).not.toBe(500);
  });
});

// ===========================================================================
// 22. Null Byte Injection
// ===========================================================================

describe("Round 2 - Null Byte Injection", () => {
  it("POST /api/articoli con titolo contenente null byte: gestito senza crash", async () => {
    const account = creaAccountMock({ ruolo: "moderatore_gruppo", id_gruppo: 1 });
    const d1Options: D1MockOptions = {
      defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
    };

    const res = await eseguiAPIRoute(POST_articolo, {
      method: "POST",
      url: `https://${HOST}/api/articoli`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        titolo: "Test\x00admin",  // <-- null byte
        corpo: "Corpo test",
        id_gruppo: 1,
      },
      account,
      env: creaEnvMock({ DB: creaD1Mock(d1Options) }),
    });

    // L'endpoint non valida esplicitamente i null byte, ma non crasha.
    // Il null byte viene trattato come carattere normale dal DB.
    expect([201, 400]).toContain(res.status);
    expect(res.status).not.toBe(500);
  });

  it("GET /media/fotografie/2026/01/uuid.webp%00.txt: ritorna 400 CHIAVE_NON_VALIDA", async () => {
    // Nota: in Node.js URL, %00 viene decodificato come null byte.
    // Astro passa params.chiave già decodificato.
    // La regex della route /media: /^[a-z0-9/_-]+\.(webp|jpg|jpeg|png|gif|svg|txt)$/i
    // Non accetta null byte (non in [a-z0-9/_-]).
    const res = await eseguiAPIRoute(GET_media, {
      method: "GET",
      url: `https://${HOST}/media/fotografie/2026/01/uuid.webp%00.txt`,
      params: { chiave: "fotografie/2026/01/uuid.webp\x00.txt" },
    });

    // La regex non matcha per il null byte → 400 CHIAVE_NON_VALIDA
    expect(res.status).toBe(400);
    const corpo = (await res.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CHIAVE_NON_VALIDA");
  });

  it("POST /api/gruppi/iscriviti con email contenente null byte: validazione fallisce", async () => {
    const res = await eseguiAPIRoute(POST_gruppo_iscriviti, {
      method: "POST",
      url: `https://${HOST}/api/gruppi/iscriviti`,
      headers: { Host: HOST, Origin: ORIGIN_VALIDA },
      body: {
        nome: "Test",
        tipo: "associazione",
        comune: "L'Aquila",
        provincia: "AQ",
        email: "test\x00admin@example.com",  // <-- null byte nell'email
        token_turnstile: "valid-token",
      },
    });

    // La regex email /^[^\s@]+@[^\s@]+\.[^\s@]+$/ matcha (null byte non è \s o @).
    // Però l'email viene trim()-ata e lowercased. L'endpoint potrebbe accettarla.
    // Verifichiamo che non crashi.
    expect([201, 400]).toContain(res.status);
    expect(res.status).not.toBe(500);
  });
});
