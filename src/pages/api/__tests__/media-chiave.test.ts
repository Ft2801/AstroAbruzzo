/*
  Test di integrazione per GET /media/[...chiave]
*/

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { GET } from "@/pages/media/[...chiave]";
import {
  creaR2Mock,
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
  eseguiAPIRoute,
  verificaRispostaJSON,
} from "@/__tests__/helpers";

/*
  Costruisce un env con R2 mockato e D1 mockato per far passare la verifica
  ownership di qualsiasi chiave: le chiavi private (fotografie/ e inline/)
  richiedono autenticazione e ownership.
*/
function creaEnvConOwnership(r2: R2Bucket) {
  const db = creaD1Mock({
    rispostePerPattern: [
      { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
    ],
  });
  return creaEnvMock({ MEDIA: r2, DB: db });
}

describe("GET /media/[...chiave]", () => {
  it("recupero file esistente con chiave valida ritorna 200 + Content-Type", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).buffer;
    oggetti.set("fotografie/2026/01/test.webp", {
      body,
      size: body.byteLength,
      etag: "etag-test",
      httpMetadata: { contentType: "image/webp" },
    });
    const r2 = creaR2Mock({ oggetti });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/test.webp",
      params: { chiave: "fotografie/2026/01/test.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvConOwnership(r2),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("image/webp");
    // File privato (fotografia non approvata): Cache-Control private, no-store
    // per impedire caching intermedio di contenuti visibili solo al proprietario.
    expect(risposta.headers.get("Cache-Control")).toContain("private");
    expect(risposta.headers.get("Cache-Control")).toContain("no-store");
  });

  it("recupero file inesistente ritorna 404", async () => {
    const r2 = creaR2Mock(); // vuoto

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/inesistente.webp",
      params: { chiave: "fotografie/2026/01/inesistente.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvConOwnership(r2),
    });

    await verificaRispostaJSON(risposta, 404, {
      errore: "File non trovato",
      codice: "NON_TROVATO",
    });
  });

  it("chiave privata senza autenticazione ritorna 401", async () => {
    const r2 = creaR2Mock();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/test.webp",
      params: { chiave: "fotografie/2026/01/test.webp" },
      account: null,
      env: creaEnvMock({ MEDIA: r2 }),
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  it("chiave privata autenticata ma senza ownership ritorna 403", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    oggetti.set("fotografie/2026/01/altro.webp", {
      body,
      size: body.byteLength,
      etag: "etag-test",
      httpMetadata: { contentType: "image/webp" },
    });
    const r2 = creaR2Mock({ oggetti });
    // D1 mock senza ownership: la SELECT FROM media_uploads non matcha
    const db = creaD1Mock({});

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/altro.webp",
      params: { chiave: "fotografie/2026/01/altro.webp" },
      // Utente non super_admin: deve rispettare il check ownership
      account: creaAccountMock({ id: 1, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
      env: creaEnvMock({ MEDIA: r2, DB: db }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Accesso non autorizzato",
      codice: "ACCESSO_NEGATO",
    });
  });

  it("super_admin bypassa ownership check e accede a qualsiasi chiave privata", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    oggetti.set("fotografie/2026/01/admin.webp", {
      body,
      size: body.byteLength,
      etag: "etag-test",
      httpMetadata: { contentType: "image/webp" },
    });
    const r2 = creaR2Mock({ oggetti });
    // D1 mock senza ownership: la SELECT FROM media_uploads non matcha
    const db = creaD1Mock({});

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/admin.webp",
      params: { chiave: "fotografie/2026/01/admin.webp" },
      account: creaAccountMock({ id: 99, ruolo: "super_admin" }),
      env: creaEnvMock({ MEDIA: r2, DB: db }),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("image/webp");
  });

  it("moderatore_gruppo accede a foto del proprio gruppo senza esserne l'autore", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    oggetti.set("fotografie/2026/01/foto-gruppo.webp", {
      body,
      size: body.byteLength,
      etag: "etag-test",
      httpMetadata: { contentType: "image/webp" },
    });
    const r2 = creaR2Mock({ oggetti });
    // D1 mock: la query sulla tabella fotografie restituisce una riga,
    // simulando che la foto appartiene al gruppo 5 del moderatore.
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from fotografie where", risultato: [{ "1": 1 }] },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/foto-gruppo.webp",
      params: { chiave: "fotografie/2026/01/foto-gruppo.webp" },
      account: creaAccountMock({
        id: 7,
        ruolo: "moderatore_gruppo",
        id_gruppo: 5,
      }),
      env: creaEnvMock({ MEDIA: r2, DB: db }),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("image/webp");
  });

  it("referente_principale accede a foto del proprio gruppo senza esserne l'autore", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    oggetti.set("fotografie/2026/01/foto-gruppo.webp", {
      body,
      size: body.byteLength,
      etag: "etag-test",
      httpMetadata: { contentType: "image/webp" },
    });
    const r2 = creaR2Mock({ oggetti });
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from fotografie where", risultato: [{ "1": 1 }] },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/foto-gruppo.webp",
      params: { chiave: "fotografie/2026/01/foto-gruppo.webp" },
      account: creaAccountMock({
        id: 8,
        ruolo: "referente_principale",
        id_gruppo: 5,
      }),
      env: creaEnvMock({ MEDIA: r2, DB: db }),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("image/webp");
  });

  it("moderatore_gruppo non accede a foto di un altro gruppo senza ownership", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    oggetti.set("fotografie/2026/01/altro-gruppo.webp", {
      body,
      size: body.byteLength,
      etag: "etag-test",
      httpMetadata: { contentType: "image/webp" },
    });
    const r2 = creaR2Mock({ oggetti });
    // D1 mock: nessuna riga né su fotografie né su media_uploads
    const db = creaD1Mock({});

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/altro-gruppo.webp",
      params: { chiave: "fotografie/2026/01/altro-gruppo.webp" },
      account: creaAccountMock({
        id: 7,
        ruolo: "moderatore_gruppo",
        id_gruppo: 5,
      }),
      env: creaEnvMock({ MEDIA: r2, DB: db }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Accesso non autorizzato",
      codice: "ACCESSO_NEGATO",
    });
  });

  it("immagine inline di articolo approvato è pubblica (accesso anonimo)", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    oggetti.set("inline/2026/01/pubblica.webp", {
      body,
      size: body.byteLength,
      etag: "etag-test",
      httpMetadata: { contentType: "image/webp" },
    });
    const r2 = creaR2Mock({ oggetti });
    // D1 mock: la query su immagini_inline JOIN articoli approvati matcha
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from immagini_inline", risultato: [{ "1": 1 }] },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/inline/2026/01/pubblica.webp",
      params: { chiave: "inline/2026/01/pubblica.webp" },
      account: null,
      env: creaEnvMock({ MEDIA: r2, DB: db }),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("image/webp");
  });

  it("immagine inline di articolo non approvato richiede autenticazione", async () => {
    const r2 = creaR2Mock();
    // D1 mock: nessun articolo approvato trovato
    const db = creaD1Mock({});

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/inline/2026/01/privata.webp",
      params: { chiave: "inline/2026/01/privata.webp" },
      account: null,
      env: creaEnvMock({ MEDIA: r2, DB: db }),
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  it("chiave con caratteri non ammessi ritorna 400 CHIAVE_NON_VALIDA", async () => {
    const r2 = creaR2Mock();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/file.html",
      params: { chiave: "file.html" }, // .html non è nella whitelist
      env: creaEnvMock({ MEDIA: r2 }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Chiave non valida",
      codice: "CHIAVE_NON_VALIDA",
    });
  });

  it("chiave con path traversal ../ ritorna 400", async () => {
    const r2 = creaR2Mock();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/../secret.webp",
      params: { chiave: "../secret.webp" },
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CHIAVE_NON_VALIDA");
  });


  it("CSP header default-src 'none' presente", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0xff, 0xd8, 0xff, 0x00]).buffer;
    oggetti.set("fotografie/2026/01/test.jpg", {
      body,
      size: body.byteLength,
      etag: "etag-jpg",
      httpMetadata: { contentType: "image/jpeg" },
    });
    const r2 = creaR2Mock({ oggetti });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/test.jpg",
      params: { chiave: "fotografie/2026/01/test.jpg" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvConOwnership(r2),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Security-Policy")).toBe("default-src 'none'");
  });

  it("ETag header presente", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0xff, 0xd8, 0xff, 0x00]).buffer;
    oggetti.set("fotografie/2026/01/test.jpg", {
      body,
      size: body.byteLength,
      etag: "etag-jpg-test",
      httpMetadata: { contentType: "image/jpeg" },
    });
    const r2 = creaR2Mock({ oggetti });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/test.jpg",
      params: { chiave: "fotografie/2026/01/test.jpg" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvConOwnership(r2),
    });

    expect(risposta.status).toBe(200);
    const etag = risposta.headers.get("ETag");
    expect(etag).toBeTruthy();
    expect(etag).toContain("etag-jpg-test");
  });

  it("Cache-Control private per file privati, public immutable per file pubblici", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0xff, 0xd8, 0xff, 0x00]).buffer;
    oggetti.set("fotografie/2026/01/test.jpg", {
      body,
      size: body.byteLength,
      etag: "etag-jpg",
      httpMetadata: { contentType: "image/jpeg" },
    });
    const r2 = creaR2Mock({ oggetti });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/test.jpg",
      params: { chiave: "fotografie/2026/01/test.jpg" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvConOwnership(r2),
    });

    expect(risposta.status).toBe(200);
    const cacheControl = risposta.headers.get("Cache-Control");
    expect(cacheControl).toBeTruthy();
    // File privato (fotografia non approvata) servito al super_admin in fase
    // di moderazione: la cache è private, no-store per evitare che un proxy
    // intermedio memorizzi contenuti visibili solo al proprietario o al
    // moderatore.
    expect(cacheControl).toContain("private");
    expect(cacheControl).toContain("no-store");
  });

  it("Cache-Control public immutable per fotografie approvate (accesso anonimo)", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0xff, 0xd8, 0xff, 0x00]).buffer;
    oggetti.set("fotografie/2026/01/approvata.jpg", {
      body,
      size: body.byteLength,
      etag: "etag-pubblica",
      httpMetadata: { contentType: "image/jpeg" },
    });
    const r2 = creaR2Mock({ oggetti });

    // Mock del DB che fa passare la chiave come fotografia approvata: il
    // SELECT 1 FROM fotografie WHERE stato_moderazione = 'approvato' ritorna
    // una riga e l'endpoint serve il file con Cache-Control public, immutable.
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from fotografie where chiave_r2",
          risultato: [{ "1": 1 }],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/approvata.jpg",
      params: { chiave: "fotografie/2026/01/approvata.jpg" },
      account: null,
      env: creaEnvMock({ MEDIA: r2, DB: db }),
    });

    expect(risposta.status).toBe(200);
    const cacheControl = risposta.headers.get("Cache-Control");
    expect(cacheControl).toBeTruthy();
    // File pubblico (fotografia approvata): cache condivisa per un anno.
    expect(cacheControl).toContain("max-age=31536000");
    expect(cacheControl).toContain("immutable");
  });

  it("runtime non disponibile ritorna 503 RUNTIME_NON_DISPONIBILE", async () => {
    const context = {
      request: new Request("https://test.local/media/fotografie/2026/01/test.webp"),
      cookies: { get: () => null, getAll: () => [], set: () => {}, delete: () => {}, has: () => false },
      url: new URL("https://test.local/media/fotografie/2026/01/test.webp"),
      params: { chiave: "fotografie/2026/01/test.webp" },
      locals: { runtime: undefined as unknown, account: null },
      site: new URL("https://test.local"),
      generator: "vitest",
      props: {},
      redirect: (p: string, s?: number) => new Response(null, { status: s ?? 302, headers: { Location: p } }),
      response: new Response(),
    } as unknown as Parameters<typeof GET>[0];
    const risposta = await GET(context);
    expect(risposta.status).toBe(503);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("RUNTIME_NON_DISPONIBILE");
  });

  it("R2 get lancia eccezione ritorna 500 ERRORE_INTERNO", async () => {
    const r2Mock = {
      async get() { throw new Error("R2 get error"); },
      async head() { return null; },
      async put() { /* ok */ },
      async delete() { /* ok */ },
      async list() { return { objects: [], truncated: false }; },
    } as unknown as R2Bucket;

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/test.webp",
      params: { chiave: "fotografie/2026/01/test.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvConOwnership(r2Mock),
    });

    expect(risposta.status).toBe(500);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("ERRORE_INTERNO");
  });

  it("oggetto senza etag produce ETag header vuoto", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0xff, 0xd8, 0xff, 0x00]).buffer;
    oggetti.set("fotografie/2026/01/no-etag.jpg", {
      body,
      size: body.byteLength,
      etag: undefined,
      httpMetadata: { contentType: "image/jpeg" },
    });
    const r2 = creaR2Mock({ oggetti });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/no-etag.jpg",
      params: { chiave: "fotografie/2026/01/no-etag.jpg" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvConOwnership(r2),
    });

    expect(risposta.status).toBe(200);
    const etag = risposta.headers.get("ETag");
    expect(etag).toBe("");
  });

  it("chiave vuota ritorna 400 CHIAVE_MANCANTE", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/",
      params: { chiave: "" },
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CHIAVE_MANCANTE");
  });

  it("chiave undefined ritorna 400 CHIAVE_MANCANTE", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/",
      params: { chiave: undefined },
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CHIAVE_MANCANTE");
  });

  it("file txt ritorna Content-Type text/plain", async () => {
    const oggetti = new Map();
    const body = new TextEncoder().encode("testo").buffer;
    oggetti.set("inline/2026/01/test.txt", {
      body,
      size: body.byteLength,
      etag: "etag-txt",
      httpMetadata: { contentType: "text/plain" },
    });
    const r2 = creaR2Mock({ oggetti });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/inline/2026/01/test.txt",
      params: { chiave: "inline/2026/01/test.txt" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvConOwnership(r2),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
  });

  it("file gif ritorna Content-Type image/gif", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]).buffer;
    oggetti.set("inline/2026/01/test.gif", {
      body,
      size: body.byteLength,
      etag: "etag-gif",
      httpMetadata: { contentType: "image/gif" },
    });
    const r2 = creaR2Mock({ oggetti });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/inline/2026/01/test.gif",
      params: { chiave: "inline/2026/01/test.gif" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvConOwnership(r2),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("image/gif");
  });

  it("file png ritorna Content-Type image/png", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    oggetti.set("fotografie/2026/01/test.png", {
      body,
      size: body.byteLength,
      etag: "etag-png",
      httpMetadata: { contentType: "image/png" },
    });
    const r2 = creaR2Mock({ oggetti });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/test.png",
      params: { chiave: "fotografie/2026/01/test.png" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvConOwnership(r2),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("image/png");
  });

  it("estensione sconosciuta (.jpeg) ritorna Content-Type image/jpeg", async () => {
    const oggetti = new Map();
    const body = new Uint8Array([0xff, 0xd8, 0xff]).buffer;
    oggetti.set("fotografie/2026/01/test.jpeg", {
      body,
      size: body.byteLength,
      etag: "etag-jpeg",
      httpMetadata: { contentType: "image/jpeg" },
    });
    const r2 = creaR2Mock({ oggetti });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/test.jpeg",
      params: { chiave: "fotografie/2026/01/test.jpeg" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvConOwnership(r2),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("image/jpeg");
  });

  it("file svg ritorna Content-Type image/svg+xml e Content-Disposition attachment", async () => {
    const oggetti = new Map();
    const body = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>").buffer;
    oggetti.set("loghi/2026/01/test.svg", {
      body,
      size: body.byteLength,
      etag: "etag-svg",
      httpMetadata: { contentType: "image/svg+xml" },
    });
    const r2 = creaR2Mock({ oggetti });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/loghi/2026/01/test.svg",
      params: { chiave: "loghi/2026/01/test.svg" },
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("image/svg+xml");
    const contentDisposition = risposta.headers.get("Content-Disposition") ?? "";
    expect(contentDisposition).toContain("attachment");
    expect(contentDisposition).toContain("test.svg");
  });

  it("file SVG con estensione maiuscola ritorna Content-Type image/svg+xml", async () => {
    // Cover branch: isSvg con chiave che ha estensione maiuscola (line 62 - toLowerCase)
    const oggetti = new Map();
    const body = new TextEncoder().encode("<svg></svg>").buffer;
    oggetti.set("loghi/2026/01/test.SVG", {
      body,
      size: body.byteLength,
      etag: "etag-svg-upper",
      httpMetadata: { contentType: "image/svg+xml" },
    });
    const r2 = creaR2Mock({ oggetti });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/loghi/2026/01/test.SVG",
      params: { chiave: "loghi/2026/01/test.SVG" },
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("image/svg+xml");
    expect(risposta.headers.get("Content-Disposition")).toContain("attachment");
  });

  it("moderatore accede a fotografia del proprio gruppo (verificaChiaveInGruppoModeratore fotografie/)", async () => {
    // Cover branch: verificaChiaveInGruppoModeratore per fotografie/ (lines 178-181, 212-220)
    const oggetti = new Map();
    const body = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    oggetti.set("fotografie/2026/01/foto-gruppo.webp", {
      body,
      size: body.byteLength,
      etag: "etag-gruppo",
      httpMetadata: { contentType: "image/webp" },
    });
    const r2 = creaR2Mock({ oggetti });
    // Mock D1: la query "SELECT 1 FROM fotografie WHERE chiave_r2 = ? AND id_gruppo = ?"
    // ritorna una riga → foto appartiene al gruppo
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from fotografie where chiave_r2", risultato: [{ "1": 1 }] },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/foto-gruppo.webp",
      params: { chiave: "fotografie/2026/01/foto-gruppo.webp" },
      account: creaAccountMock({ id: 5, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
      env: creaEnvMock({ MEDIA: r2, DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("moderatore accede a immagine inline del proprio gruppo (verificaChiaveInGruppoModeratore inline/)", async () => {
    // Cover branch: verificaChiaveInGruppoModeratore per inline/ (lines 221-233)
    const oggetti = new Map();
    const body = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    oggetti.set("inline/2026/01/img-gruppo.webp", {
      body,
      size: body.byteLength,
      etag: "etag-inline-gruppo",
      httpMetadata: { contentType: "image/webp" },
    });
    const r2 = creaR2Mock({ oggetti });
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from immagini_inline ii", risultato: [{ "1": 1 }] },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/inline/2026/01/img-gruppo.webp",
      params: { chiave: "inline/2026/01/img-gruppo.webp" },
      account: creaAccountMock({ id: 5, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
      env: creaEnvMock({ MEDIA: r2, DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("moderatore senza id_gruppo non accede a foto privata (verificaOwnership fallback fallito)", async () => {
    // Cover branch: isModeratoreOReferente con id_gruppo null → fotoDelProprioGruppo = false
    const oggetti = new Map();
    const body = new Uint8Array([0x89]).buffer;
    oggetti.set("fotografie/2026/01/test.webp", {
      body,
      size: body.byteLength,
      etag: "etag",
      httpMetadata: { contentType: "image/webp" },
    });
    const r2 = creaR2Mock({ oggetti });
    // Mock D1: nessun match per verificaOwnership → possiede = false
    const db = creaD1Mock({ defaultFirst: null });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/fotografie/2026/01/test.webp",
      params: { chiave: "fotografie/2026/01/test.webp" },
      account: creaAccountMock({ id: 5, ruolo: "referente_principale", id_gruppo: null }),
      env: creaEnvMock({ MEDIA: r2, DB: db }),
    });

    expect(risposta.status).toBe(403);
  });

  it("chiave con prefisso non riconosciuto (categoria null) autenticata ritorna 403 ACCESSO_NEGATO", async () => {
    // Cover branch: categoria === null → 403 ACCESSO_NEGATO (lines 158-163)
    const r2 = creaR2Mock();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/altro/file.webp",
      params: { chiave: "altro/file.webp" },
      account: creaAccountMock({ id: 1, ruolo: "super_admin" }),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Accesso non autorizzato",
      codice: "ACCESSO_NEGATO",
    });
  });

  it("moderatore accede a immagine inline del proprio gruppo (verificaChiaveInGruppoModeratore inline/ riga non-null)", async () => {
    // Cover branch: verificaChiaveInGruppoModeratore per inline/ con riga !== null
    // L'articoloApprovato check ritorna null (riga vuota), così il flusso
    // prosegue verso verificaChiaveInGruppoModeratore.
    const oggetti = new Map();
    const body = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    oggetti.set("inline/2026/01/img-gruppo.webp", {
      body,
      size: body.byteLength,
      etag: "etag-inline-gruppo",
      httpMetadata: { contentType: "image/webp" },
    });
    const r2 = creaR2Mock({ oggetti });
    const db = creaD1Mock({
      rispostePerPattern: [
        // articoloApprovato check: SELECT 1 FROM immagini_inline ii JOIN ... WHERE stato_moderazione = 'approvato'
        // → ritorna [] (nessun articolo approvato) per non uscire dal ramo pubblico
        { pattern: "stato_moderazione = 'approvato'", risultato: [] },
        // verificaChiaveInGruppoModeratore (inline/): WHERE ii.chiave_r2 = ? AND a.id_gruppo = ?
        // → ritorna riga (foto appartiene al gruppo)
        { pattern: "a.id_gruppo = ?", risultato: [{ "1": 1 }] },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/inline/2026/01/img-gruppo.webp",
      params: { chiave: "inline/2026/01/img-gruppo.webp" },
      account: creaAccountMock({ id: 5, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
      env: creaEnvMock({ MEDIA: r2, DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("moderatore non accede a immagine inline di altro gruppo (verificaChiaveInGruppoModeratore inline/ riga null)", async () => {
    // Cover branch: verificaChiaveInGruppoModeratore per inline/ con riga === null
    // L'articoloApprovato check ritorna null, il moderatore check ritorna null,
    // la verificaOwnership fallback ritorna false → 403.
    const r2 = creaR2Mock();
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "stato_moderazione = 'approvato'", risultato: [] },
        { pattern: "a.id_gruppo = ?", risultato: [] },
        { pattern: "from media_uploads", risultato: [] },
      ],
      defaultFirst: null,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/media/inline/2026/01/altro-gruppo.webp",
      params: { chiave: "inline/2026/01/altro-gruppo.webp" },
      account: creaAccountMock({ id: 5, ruolo: "moderatore_gruppo", id_gruppo: 1 }),
      env: creaEnvMock({ MEDIA: r2, DB: db }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Accesso non autorizzato",
      codice: "ACCESSO_NEGATO",
    });
  });

});
