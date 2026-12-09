/*
  Test di integrazione per POST /api/media/upload
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { APIContext, APIRoute } from "astro";

// Hoisted mock per verificaTurnstile: di default chiama l'implementazione reale,
// permette ai test di sovrascriverla con mockResolvedValueOnce({ ok: false }).
const { turnstileMockUpload, realImplUpload } = vi.hoisted(() => ({
  turnstileMockUpload: vi.fn(),
  realImplUpload: { fn: null as null | ((...args: never[]) => Promise<unknown>) },
}));

vi.mock("@/lib/turnstile", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/turnstile")>();
  realImplUpload.fn = actual.verificaTurnstile as unknown as (...args: never[]) => Promise<unknown>;
  return {
    ...actual,
    verificaTurnstile: turnstileMockUpload,
  };
});

import { POST, _resetRateLimitUploadAnonimoPerTest } from "@/pages/api/media/upload";
import {
  creaR2Mock,
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
  type EnvMock,
} from "@/__tests__/helpers";

// Magic bytes
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x00, 0x00, 0x00]);
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x00, 0x00,
]);
const BYTES_INVALIDI = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c]);

function creaFormDataUpload(
  bytes: Uint8Array,
  categoria: string,
  nomeFile = "test.jpg"
): FormData {
  const blob = new Blob([bytes as BlobPart], { type: "image/jpeg" });
  const formData = new FormData();
  formData.append("immagine", blob, nomeFile);
  formData.append("categoria", categoria);
  return formData;
}

/*
  Costruisce un APIContext con env mancante (per testare 503 RUNTIME_NON_DISPONIBILE).
*/
async function eseguiSenzaRuntime(formData: FormData): Promise<Response> {
  const ctx = creaAPIContext({
    method: "POST",
    url: "https://test.local/api/media/upload",
    formData,
    account: creaAccountMock(),
  });
  (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;
  return POST(ctx);
}

/*
  Costruisce un APIContext con content-type non multipart.
*/
async function eseguiConContentType(
  contentType: string,
  body: string,
  opzioni: { env?: EnvMock; account?: ReturnType<typeof creaAccountMock> | null } = {}
): Promise<Response> {
  const env = opzioni.env ?? creaEnvMock();
  const account = opzioni.account === undefined ? creaAccountMock() : opzioni.account;
  const request = new Request("https://test.local/api/media/upload", {
    method: "POST",
    headers: { "content-type": contentType },
    body,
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
  return POST(ctx);
}

describe("POST /api/media/upload", () => {
  beforeEach(() => {
    // Re-imposta il mock del turnstile per chiamare l'implementazione reale
    // (vi.restoreAllMocks in afterEach resetta le implementazioni)
    turnstileMockUpload.mockImplementation(
      realImplUpload.fn as unknown as (...args: unknown[]) => Promise<unknown>
    );
    // Mock global fetch (per inviaEmail non usato qui, ma per sicurezza)
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "test-id" }), { status: 200 })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("upload JPEG valido ritorna 200 con chiave", async () => {
    const r2 = creaR2Mock();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(JPEG_BYTES, "fotografia"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.chiave).toBeTruthy();
    expect(corpo.chiave).toMatch(/^fotografie\/\d+\/\d+\/[a-f0-9-]+\.jpg$/);
  });

  it("upload PNG valido ritorna 200", async () => {
    const r2 = creaR2Mock();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(PNG_BYTES, "fotografia", "test.png"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.chiave).toMatch(/\.png$/);
  });

  it("upload WebP valido ritorna 200", async () => {
    const r2 = creaR2Mock();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(WEBP_BYTES, "immagine_inline", "test.webp"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.chiave).toMatch(/\.webp$/);
  });

  it("upload con magic bytes sbagliati ritorna 415", async () => {
    const r2 = creaR2Mock();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(BYTES_INVALIDI, "fotografia"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(415);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("TIPO_FILE_NON_SUPPORTATO");
  });

  it("upload file troppo grande (> 15MB) ritorna 413", async () => {
    const r2 = creaR2Mock();
    // Crea un file di 15MB + 1 byte con magic bytes JPEG
    const largeBytes = new Uint8Array(15 * 1024 * 1024 + 1);
    largeBytes.set(JPEG_BYTES, 0);

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(largeBytes, "fotografia"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(413);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("FILE_TROPPO_GRANDE");
  });

  it("upload senza autenticazione ritorna 401", async () => {
    const r2 = creaR2Mock();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(JPEG_BYTES, "fotografia"),
      account: null,
      env: creaEnvMock({ MEDIA: r2 }),
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  it("upload senza categoria ritorna 400", async () => {
    const r2 = creaR2Mock();
    const blob = new Blob([JPEG_BYTES], { type: "image/jpeg" });
    const formData = new FormData();
    formData.append("immagine", blob, "test.jpg");

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData,
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CATEGORIA_MANCANTE");
  });

  it("upload con categoria non valida ritorna 400", async () => {
    const r2 = creaR2Mock();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(JPEG_BYTES, "categoria_inventata"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CATEGORIA_NON_VALIDA");
  });

  it("upload senza file ritorna 400", async () => {
    const r2 = creaR2Mock();
    const formData = new FormData();
    formData.append("categoria", "fotografia");

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData,
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("FILE_MANCANTE");
  });

  it("upload con content-type non multipart ritorna 400", async () => {
    const risposta = await eseguiConContentType(
      "application/json",
      JSON.stringify({ foo: "bar" })
    );

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CONTENT_TYPE_NON_VALIDO");
  });

  it("upload con errore R2 put ritorna 500", async () => {
    const r2 = creaR2Mock({
      errorePut: new Error("R2 put fallito"),
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(JPEG_BYTES, "fotografia"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(500);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("SALVATAGGIO_FALLITO");
  });

  it("upload con errore R2 head ritorna 500", async () => {
    const r2 = creaR2Mock({
      erroreHead: new Error("R2 head fallito"),
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(JPEG_BYTES, "fotografia"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(500);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VERIFICA_ERRORE");
  });

  it("upload con size mismatch post-put ritorna 500 e delete chiamato", async () => {
    // Custom R2 mock: head ritorna size diversa da quella put
    const oggetti = new Map<string, { body: ArrayBuffer; size: number; etag: string | undefined; httpMetadata: { contentType?: string } | undefined }>();
    let deleteChiamato = false;

    const r2 = {
      async put(chiave: string, value: ArrayBuffer | ReadableStream | string | Blob, options?: { httpMetadata?: { contentType?: string } }) {
        let body: ArrayBuffer;
        if (value instanceof ArrayBuffer) {
          body = value;
        } else if (typeof value === "string") {
          body = new TextEncoder().encode(value).buffer as ArrayBuffer;
        } else if (value instanceof Blob) {
          body = await value.arrayBuffer();
        } else {
          const reader = (value as ReadableStream<Uint8Array>).getReader();
          const chunks: Uint8Array[] = [];
          for (;;) {
            const { done, value: chunk } = await reader.read();
            if (done) break;
            if (chunk) chunks.push(chunk);
          }
          const total = chunks.reduce((acc, c) => acc + c.length, 0);
          body = new Uint8Array(total).buffer as ArrayBuffer;
        }
        oggetti.set(chiave, {
          body,
          size: body.byteLength,
          etag: '"etag-test"',
          httpMetadata: options?.httpMetadata,
        });
      },
      async get(_chiave: string) { return null; },
      async head(chiave: string) {
        const oggetto = oggetti.get(chiave);
        if (!oggetto) return null;
        // Ritorna size sbagliata per simulare mismatch
        return {
          size: oggetto.size + 100,
          etag: oggetto.etag,
          httpMetadata: oggetto.httpMetadata,
        };
      },
      async delete(_chiave: string) {
        deleteChiamato = true;
      },
      list: async () => ({ objects: [], truncated: false }),
    } as unknown as R2Bucket;

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(JPEG_BYTES, "fotografia"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(500);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VERIFICA_DIMENSIONE_FALLITA");
    expect(deleteChiamato).toBe(true);
  });

  it("runtime non disponibile ritorna 503", async () => {
    const risposta = await eseguiSenzaRuntime(creaFormDataUpload(JPEG_BYTES, "fotografia"));

    await verificaRispostaJSON(risposta, 503, {
      errore: "Servizio temporaneamente non disponibile",
      codice: "RUNTIME_NON_DISPONIBILE",
    });
  });

  it("arrayBuffer() lancia eccezione ritorna 400 LETTURA_FILE_FALLITA", async () => {
    // Crea un contesto con request custom dove formData() ritorna un File
    // il cui arrayBuffer() lancia un'eccezione.
    const context = creaAPIContext({
      method: "POST",
      url: "https://test.local/api/media/upload",
      headers: { "content-type": "multipart/form-data; boundary=test" },
      account: creaAccountMock(),
      env: creaEnvMock(),
    });
    // Override del metodo formData() per ritornare un File con arrayBuffer che lancia
    context.request.formData = async () => {
      const fd = new FormData();
      const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0x00])], "test.jpg", { type: "image/jpeg" });
      Object.defineProperty(file, "arrayBuffer", {
        value: async () => { throw new Error("Cannot read"); },
        configurable: true,
      });
      fd.set("immagine", file);
      fd.set("categoria", "fotografia");
      return fd;
    };

    const risposta = await POST(context);

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("LETTURA_FILE_FALLITA");
  });

  it("R2 head ritorna null dopo put ritorna 500 VERIFICA_FALLITA", async () => {
    // Crea un R2 mock dove head() ritorna sempre null
    const r2Mock = {
      async put() { /* ok */ },
      async head() { return null; },
      async get() { return null; },
      async delete() { /* ok */ },
      async list() { return { objects: [], truncated: false }; },
    } as unknown as R2Bucket;

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(JPEG_BYTES, "fotografia"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2Mock }),
    });

    expect(risposta.status).toBe(500);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VERIFICA_FALLITA");
  });

  it("R2 head lancia eccezione ritorna 500 VERIFICA_ERRORE", async () => {
    const r2Mock = {
      async put() { /* ok */ },
      async head() { throw new Error("R2 head error"); },
      async get() { return null; },
      async delete() { /* ok */ },
      async list() { return { objects: [], truncated: false }; },
    } as unknown as R2Bucket;

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(JPEG_BYTES, "fotografia"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2Mock }),
    });

    expect(risposta.status).toBe(500);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VERIFICA_ERRORE");
  });

  it("Content-Length supera 15MB ritorna 413 prima di leggere il file", async () => {
    const formData = creaFormDataUpload(JPEG_BYTES, "fotografia");
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      headers: { "content-length": String(16 * 1024 * 1024) },
      formData,
      account: creaAccountMock(),
      env: creaEnvMock(),
    });

    expect(risposta.status).toBe(413);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("FILE_TROPPO_GRANDE");
  });

  it("formData() lancia eccezione ritorna 400 FORM_DATA_NON_VALIDO", async () => {
    const context = creaAPIContext({
      method: "POST",
      url: "https://test.local/api/media/upload",
      headers: { "content-type": "multipart/form-data; boundary=test" },
      account: creaAccountMock(),
      env: creaEnvMock(),
    });
    // Override formData() per lanciare un'eccezione
    context.request.formData = async () => {
      throw new Error("Cannot parse form data");
    };

    const risposta = await POST(context);

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("FORM_DATA_NON_VALIDO");
  });

  it("richiesta senza content-type header ritorna 400 CONTENT_TYPE_NON_VALIDO", async () => {
    // Crea una richiesta senza content-type header
    const context = creaAPIContext({
      method: "POST",
      url: "https://test.local/api/media/upload",
      account: creaAccountMock(),
      env: creaEnvMock(),
    });

    const risposta = await POST(context);

    expect(risposta.status).toBe(400);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("CONTENT_TYPE_NON_VALIDO");
  });

  it("R2 delete lancia eccezione dopo size mismatch (catch silenzioso)", async () => {
    // Crea un R2 mock dove put() salva con size diverso e delete() lancia
    const oggetti = new Map<string, { body: ArrayBuffer; size: number; etag: string }>();
    const r2Mock = {
      async put(_chiave: string, valore: ArrayBuffer) {
        // Salva con size sbagliato
        oggetti.set(_chiave, { body: valore, size: 999, etag: "etag" });
      },
      async head(chiave: string) {
        const o = oggetti.get(chiave);
        return o ? { size: o.size, etag: o.etag, httpMetadata: undefined } : null;
      },
      async get() { return null; },
      async delete() { throw new Error("R2 delete error"); },
      async list() { return { objects: [], truncated: false }; },
    } as unknown as R2Bucket;

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(JPEG_BYTES, "fotografia"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2Mock }),
    });

    // La verifica dimensione fallisce, il delete lancia ma viene ignorato
    expect(risposta.status).toBe(500);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("VERIFICA_DIMENSIONE_FALLITA");
  });

  it("registraUploadMedia fallisce: cleanup R2 e risposta 500 ERRORE_REGISTRAZIONE_UPLOAD", async () => {
    // Mock: R2 put/head OK, ma INSERT su media_uploads fallisce.
    // L'endpoint tenta il cleanup dell'oggetto R2 appena caricato e ritorna
    // 500 per segnalare l'errore di registrazione, evitando di lasciare
    // oggetti orfani non tracciati nel bucket.
    const oggetti = new Map<string, { body: ArrayBuffer; size: number; etag: string }>();
    const r2Mock = {
      async put(chiave: string, valore: ArrayBuffer) {
        oggetti.set(chiave, { body: valore, size: valore.byteLength, etag: "etag" });
      },
      async head(chiave: string) {
        const o = oggetti.get(chiave);
        return o ? { size: o.size, etag: o.etag, httpMetadata: undefined } : null;
      },
      async get() { return null; },
      async delete(chiave: string) { oggetti.delete(chiave); },
      async list() { return { objects: [], truncated: false }; },
    } as unknown as R2Bucket;

    const db = creaD1Mock({
      erroriPerPattern: [
        { pattern: "insert into media_uploads", errore: new Error("DB error on media_uploads INSERT") },
      ],
    });

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(JPEG_BYTES, "fotografia"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2Mock, DB: db }),
    });

    // La registrazione su media_uploads fallisce: l'endpoint ritorna 500
    // e cancella l'oggetto R2 appena caricato per evitare orfani.
    expect(risposta.status).toBe(500);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("ERRORE_REGISTRAZIONE_UPLOAD");
    expect(consoleErrorSpy).toHaveBeenCalled();
    consoleErrorSpy.mockRestore();
  });

  it("upload anonimo (logo_gruppo) senza token Turnstile ritorna 400 TURNSTILE_MANCANTE", async () => {
    // Cover branch: anonymous upload path - isAnonymousUpload = true, token_turnstile mancante
    _resetRateLimitUploadAnonimoPerTest();
    const formData = creaFormDataUpload(JPEG_BYTES, "logo_gruppo");
    const r2 = creaR2Mock();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData,
      account: null,
      env: creaEnvMock({ MEDIA: r2 }),
    });

    await verificaRispostaJSON(risposta, 400, {
      codice: "TURNSTILE_MANCANTE",
    });
    _resetRateLimitUploadAnonimoPerTest();
  });

  it("upload anonimo (logo_gruppo) con Turnstile valido ritorna 200", async () => {
    // Cover branch: anonymous upload with valid Turnstile (lines 222-251, 67-76)
    _resetRateLimitUploadAnonimoPerTest();
    const blob = new Blob([JPEG_BYTES as BlobPart], { type: "image/jpeg" });
    const formData = new FormData();
    formData.append("immagine", blob, "test.jpg");
    formData.append("categoria", "logo_gruppo");
    formData.append("token_turnstile", "valid-token");

    // Mock Turnstile verifica (fetch to challenges.cloudflare.com)
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), { status: 200 })
    );

    const r2 = creaR2Mock();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData,
      account: null,
      env: creaEnvMock({ MEDIA: r2, DB: creaD1Mock() }),
    });

    expect(risposta.status).toBe(200);
    _resetRateLimitUploadAnonimoPerTest();
  });

  it("upload anonimo con Turnstile fallito ritorna 400 TURNSTILE_FALLITO", async () => {
    // Cover branch: !risultatoTurnstile.ok
    _resetRateLimitUploadAnonimoPerTest();
    const blob = new Blob([JPEG_BYTES as BlobPart], { type: "image/jpeg" });
    const formData = new FormData();
    formData.append("immagine", blob, "test.jpg");
    formData.append("categoria", "logo_gruppo");
    formData.append("token_turnstile", "invalid-token");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, "error-codes": ["invalid-input"] }), { status: 200 })
    );
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const r2 = creaR2Mock();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData,
      account: null,
      env: creaEnvMock({ MEDIA: r2 }),
    });

    await verificaRispostaJSON(risposta, 400, {
      codice: "TURNSTILE_FALLITO",
    });
    errorSpy.mockRestore();
    _resetRateLimitUploadAnonimoPerTest();
  });

  it("upload anonimo con rate limit superato ritorna 429", async () => {
    // Cover branch: !verificaRateLimitUploadAnonimo (lines 222-229)
    _resetRateLimitUploadAnonimoPerTest();
    const ip = "203.0.113.50";
    const blob = new Blob([JPEG_BYTES as BlobPart], { type: "image/jpeg" });
    const r2 = creaR2Mock();

    // Saturiamo il rate limit: 5 richieste con token mancante (errore 400,
    // ma il rate limit viene incrementato prima del check Turnstile).
    for (let i = 0; i < 5; i++) {
      const formData = new FormData();
      formData.append("immagine", blob, "test.jpg");
      formData.append("categoria", "logo_gruppo");
      formData.append("token_turnstile", "token");
      await eseguiAPIRoute(POST, {
        method: "POST",
        url: "https://test.local/api/media/upload",
        formData,
        account: null,
        headers: { "CF-Connecting-IP": ip },
        env: creaEnvMock({ MEDIA: r2 }),
      });
    }

    // La 6a richiesta deve essere bloccata dal rate limit
    const formData = new FormData();
    formData.append("immagine", blob, "test.jpg");
    formData.append("categoria", "logo_gruppo");
    formData.append("token_turnstile", "token");
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData,
      account: null,
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(429);
    _resetRateLimitUploadAnonimoPerTest();
  });

  it("upload anonimo con file troppo grande (> 2MB) ritorna 413", async () => {
    // Cover branch: anonymous upload size limit (DIMENSIONE_MAX_BYTE_ANONIMO)
    _resetRateLimitUploadAnonimoPerTest();
    // Crea un file > 2MB
    const largeBytes = new Uint8Array(2 * 1024 * 1024 + 100);
    // Imposta magic bytes JPEG
    largeBytes[0] = 0xff;
    largeBytes[1] = 0xd8;
    largeBytes[2] = 0xff;

    const blob = new Blob([largeBytes as BlobPart], { type: "image/jpeg" });
    const formData = new FormData();
    formData.append("immagine", blob, "test.jpg");
    formData.append("categoria", "logo_gruppo");
    formData.append("token_turnstile", "valid-token");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), { status: 200 })
    );

    const r2 = creaR2Mock();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData,
      account: null,
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(413);
    _resetRateLimitUploadAnonimoPerTest();
  });

  it("upload GIF valido (magic bytes GIF87a) ritorna 200", async () => {
    // Cover branch: corrispondeGif87 || corrispondeGif89 → return gif (line 136)
    const GIF_BYTES = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x37, 0x61, 0x00, 0x00]);
    const r2 = creaR2Mock();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(GIF_BYTES, "fotografia", "test.gif"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.chiave).toMatch(/\.gif$/);
  });

  it("upload GIF valido (magic bytes GIF89a) ritorna 200", async () => {
    // Cover branch: corrispondeGif89 → return gif (line 136)
    const GIF_BYTES = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x00, 0x00]);
    const r2 = creaR2Mock();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormDataUpload(GIF_BYTES, "fotografia", "test.gif"),
      account: creaAccountMock(),
      env: creaEnvMock({ MEDIA: r2 }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.chiave).toMatch(/\.gif$/);
  });

  it("upload anonimo con IP da X-Forwarded-For (no CF-Connecting-IP) copre rami optional chaining", async () => {
    // Cover branch: estraiIp request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim()
    _resetRateLimitUploadAnonimoPerTest();
    const blob = new Blob([JPEG_BYTES as BlobPart], { type: "image/jpeg" });
    const formData = new FormData();
    formData.append("immagine", blob, "test.jpg");
    formData.append("categoria", "logo_gruppo");
    formData.append("token_turnstile", "valid-token");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), { status: 200 })
    );

    const r2 = creaR2Mock();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData,
      account: null,
      headers: { "X-Forwarded-For": "203.0.113.42, 10.0.0.1" },
      env: creaEnvMock({ MEDIA: r2, DB: creaD1Mock() }),
    });

    expect(risposta.status).toBe(200);
    _resetRateLimitUploadAnonimoPerTest();
  });

  it("upload anonimo con Turnstile fail e errore undefined usa fallback ?? 'Verifica anti-bot fallita'", async () => {
    // Cover branch: risultatoTurnstile.errore ?? "Verifica anti-bot fallita" (line 247)
    _resetRateLimitUploadAnonimoPerTest();
    const blob = new Blob([JPEG_BYTES as BlobPart], { type: "image/jpeg" });
    const formData = new FormData();
    formData.append("immagine", blob, "test.jpg");
    formData.append("categoria", "logo_gruppo");
    formData.append("token_turnstile", "invalid");

    // Mock verificaTurnstile per ritornare { ok: false } senza errore → ?? fallback
    turnstileMockUpload.mockResolvedValueOnce({ ok: false });

    const r2 = creaR2Mock();
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData,
      account: null,
      env: creaEnvMock({ MEDIA: r2 }),
    });

    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("TURNSTILE_FALLITO");
    expect(corpo.errore).toBe("Verifica anti-bot fallita");
    _resetRateLimitUploadAnonimoPerTest();
  });

  it("rate limit cleanup: >200 voci scadute vengono rimosse (branch size > 200)", async () => {
    // Cover branch: uploadAnonimoRateLimitMap.size > 200 + ramo scaduto (lines 43-49, 52-55)
    _resetRateLimitUploadAnonimoPerTest();

    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

    const r2 = creaR2Mock();
    const env = creaEnvMock({ MEDIA: r2, DB: creaD1Mock() });

    // Mock di Turnstile per rispondere ok (per evitare errore TURNSTILE_FALLITO).
    // Usiamo mockImplementation per creare una nuova Response ad ogni chiamata
    // (la Response non può essere riusata dopo .json()).
    const fetchTurnstileOk = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(JSON.stringify({ success: true }), { status: 200 })
    );

    // Crea un blob JPEG riusabile (Blob.arrayBuffer() può essere chiamato più volte)
    const creaFormData = () => {
      const blob = new Blob([JPEG_BYTES as BlobPart], { type: "image/jpeg" });
      const formData = new FormData();
      formData.append("immagine", blob, "test.jpg");
      formData.append("categoria", "logo_gruppo");
      formData.append("token_turnstile", "valid");
      return formData;
    };

    // 100 richieste con IP diversi al tempo T0
    for (let i = 0; i < 100; i++) {
      await eseguiAPIRoute(POST, {
        method: "POST",
        url: "https://test.local/api/media/upload",
        formData: creaFormData(),
        account: null,
        headers: { "CF-Connecting-IP": `10.0.${i}.1` },
        env,
      });
    }

    // Avanza di 2 ore: le prime 100 voci sono ora scadute (finestra 1h)
    vi.setSystemTime(new Date("2026-01-01T02:00:00Z"));

    // 101 richieste con IP nuovi (fresh)
    for (let i = 0; i < 101; i++) {
      await eseguiAPIRoute(POST, {
        method: "POST",
        url: "https://test.local/api/media/upload",
        formData: creaFormData(),
        account: null,
        headers: { "CF-Connecting-IP": `10.1.${i}.1` },
        env,
      });
    }

    // Ora size = 201 (> 200): la prossima richiesta triggera il cleanup.
    // Le 100 voci "10.0.X" sono scadute, le 101 voci "10.1.X" sono fresche.
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/media/upload",
      formData: creaFormData(),
      account: null,
      headers: { "CF-Connecting-IP": "10.2.0.1" },
      env,
    });

    const testoFinale = await risposta.clone().text();
    expect(risposta.status).toBe(200);
    expect(testoFinale).toContain("chiave");
    fetchTurnstileOk.mockRestore();
    vi.useRealTimers();
    _resetRateLimitUploadAnonimoPerTest();
  });
});
