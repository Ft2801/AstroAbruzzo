/*
  Helper per i test: mock di D1Database, R2Bucket, Request/Response Astro locals.
  Usato da tutti i test delle API routes e delle librerie.
*/

import type { APIRoute, APIContext } from "astro";

export type RigheMock = Record<string, unknown>[];

export interface D1MockOptions {
  /*
    Mappa da pattern SQL (case-insensitive, partial match) a risultato.
    ES: { "FROM account WHERE email = ?": [{ id: 1, ... }] }
    Per query senza match, ritorna [] / null.
  */
  rispostePerPattern?: Array<{ pattern: string; risultato: RigheMock }>;
  /*
    Risposta di default per `first()` se nessun pattern matcha.
  */
  defaultFirst?: Record<string, unknown> | null;
  /*
    Risposta di default per `all()` se nessun pattern matcha.
  */
  defaultAll?: RigheMock;
  /*
    Risposta di default per `run()` se nessun pattern matcha.
  */
  defaultRun?: { success: boolean; meta: { changes: number; last_row_id?: number } };
  /*
    Se true, solleva un'eccezione alla prima chiamata (per testare gestione errori).
  */
  errore?: Error;
  /*
    Mappa da pattern SQL (case-insensitive, partial match) a errore da lanciare.
    Permette di far fallire selettivamente solo alcune query (ES: INSERT, UPDATE, DELETE).
    ES: { "INSERT INTO sessioni": new Error("DB error") }
    Ha priorità rispetto a `errore` globale.
    Il valore può essere qualsiasi tipo (Error, string, object) per testare
    la gestione di errori non-Error nei blocchi catch.
  */
  erroriPerPattern?: Array<{ pattern: string; errore: unknown }>;
  /*
    Log delle query eseguite (per asserzioni).
  */
  queryLog?: { sql: string; params: unknown[] }[];
}

export function creaD1Mock(opzioni: D1MockOptions = {}): D1Database {
  const queryLog = opzioni.queryLog ?? [];

  function trovaRisultato(sql: string, _params: unknown[]): RigheMock {
    const sqlLower = sql.toLowerCase();
    for (const { pattern, risultato } of opzioni.rispostePerPattern ?? []) {
      if (sqlLower.includes(pattern.toLowerCase())) {
        return risultato;
      }
    }
    return opzioni.defaultAll ?? [];
  }

  function trovaErrorePerPattern(sql: string): unknown | null {
    const sqlLower = sql.toLowerCase();
    for (const { pattern, errore } of opzioni.erroriPerPattern ?? []) {
      if (sqlLower.includes(pattern.toLowerCase())) {
        return errore;
      }
    }
    return null;
  }

  function prepare(sql: string) {
    const statement = {
      bind(...params: unknown[]) {
        return {
          all: async () => {
            const errorePattern = trovaErrorePerPattern(sql);
            if (errorePattern !== null) throw errorePattern;
            if (opzioni.errore) throw opzioni.errore;
            queryLog.push({ sql, params });
            const results = trovaRisultato(sql, params);
            return { results, success: true, meta: { changes: results.length } };
          },
          first: async <T = unknown>(): Promise<T | null> => {
            const errorePattern = trovaErrorePerPattern(sql);
            if (errorePattern !== null) throw errorePattern;
            if (opzioni.errore) throw opzioni.errore;
            queryLog.push({ sql, params });
            const results = trovaRisultato(sql, params);
            const first = results[0] ?? opzioni.defaultFirst ?? null;
            return (first as T) ?? null;
          },
          run: async () => {
            const errorePattern = trovaErrorePerPattern(sql);
            if (errorePattern !== null) throw errorePattern;
            if (opzioni.errore) throw opzioni.errore;
            queryLog.push({ sql, params });
            return opzioni.defaultRun ?? { success: true, meta: { changes: 1, last_row_id: 1 } };
          },
        };
      },
      all: async () => {
        const errorePattern = trovaErrorePerPattern(sql);
        if (errorePattern !== null) throw errorePattern;
        if (opzioni.errore) throw opzioni.errore;
        queryLog.push({ sql, params: [] });
        const results = trovaRisultato(sql, []);
        return { results, success: true, meta: { changes: results.length } };
      },
      first: async <T = unknown>(): Promise<T | null> => {
        const errorePattern = trovaErrorePerPattern(sql);
        if (errorePattern !== null) throw errorePattern;
        if (opzioni.errore) throw opzioni.errore;
        queryLog.push({ sql, params: [] });
        const results = trovaRisultato(sql, []);
        const first = results[0] ?? opzioni.defaultFirst ?? null;
        return (first as T) ?? null;
      },
      run: async () => {
        const errorePattern = trovaErrorePerPattern(sql);
        if (errorePattern !== null) throw errorePattern;
        if (opzioni.errore) throw opzioni.errore;
        queryLog.push({ sql, params: [] });
        return opzioni.defaultRun ?? { success: true, meta: { changes: 1, last_row_id: 1 } };
      },
    };
    return statement as unknown as ReturnType<D1Database["prepare"]>;
  }

  function batch(statements: ReturnType<D1Database["prepare"]>[]) {
    return Promise.all(statements.map((s) => (s as unknown as { all: () => Promise<unknown> }).all()));
  }

  return {
    prepare,
    batch,
    exec: async () => ({ success: true, meta: { changes: 0 } }),
    dump: async () => "",
  } as unknown as D1Database;
}

export interface R2MockOptions {
  oggetti?: Map<string, { body: ArrayBuffer; size: number; etag?: string; httpMetadata?: { contentType?: string } }>;
  errorePut?: Error;
  erroreHead?: Error;
  erroreGet?: Error;
}

export function creaR2Mock(opzioni: R2MockOptions = {}): R2Bucket {
  const oggetti = opzioni.oggetti ?? new Map();

  return {
    async put(chiave: string, value: ArrayBuffer | ReadableStream | string | Blob, options?: { httpMetadata?: { contentType?: string } }) {
      if (opzioni.errorePut) throw opzioni.errorePut;
      let body: ArrayBuffer;
      if (value instanceof ArrayBuffer) {
        body = value;
      } else if (typeof value === "string") {
        body = new TextEncoder().encode(value).buffer as ArrayBuffer;
      } else if (value instanceof Blob) {
        body = await value.arrayBuffer();
      } else {
        // ReadableStream - converti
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
        // ETag deterministico basato su crypto.randomUUID per evitare
        // non-determinismo tra run di test. L'uso di Math.random è
        // vietato dalle regole di lint del progetto anche nei test.
        etag: `"${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}"`,
        httpMetadata: options?.httpMetadata,
      });
    },
    async get(chiave: string) {
      if (opzioni.erroreGet) throw opzioni.erroreGet;
      const oggetto = oggetti.get(chiave);
      if (!oggetto) return null;
      return {
        async arrayBuffer() { return oggetto.body; },
        async text() { return new TextDecoder().decode(oggetto.body); },
        body: oggetto.body,
        size: oggetto.size,
        etag: oggetto.etag,
        httpMetadata: oggetto.httpMetadata,
      } as unknown as R2ObjectBody;
    },
    async head(chiave: string) {
      if (opzioni.erroreHead) throw opzioni.erroreHead;
      const oggetto = oggetti.get(chiave);
      if (!oggetto) return null;
      return {
        size: oggetto.size,
        etag: oggetto.etag,
        httpMetadata: oggetto.httpMetadata,
      } as unknown as R2Object;
    },
    async delete(chiave: string) {
      oggetti.delete(chiave);
    },
    list: async () => ({ objects: [], truncated: false }),
  } as unknown as R2Bucket;
}

export interface EnvMock {
  DB: D1Database;
  MEDIA: R2Bucket;
  AMBIENTE?: string;
  SUPER_ADMIN_EMAIL?: string;
  RESEND_API_KEY?: string;
  EMAIL_MITTENTE?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  CRON_SECRET?: string;
  SITO_DOMINIO?: string;
}

export function creaEnvMock(overrides: Partial<EnvMock> = {}): EnvMock {
  return {
    DB: overrides.DB ?? creaD1Mock(),
    MEDIA: overrides.MEDIA ?? creaR2Mock(),
    AMBIENTE: overrides.AMBIENTE ?? "sviluppo",
    SUPER_ADMIN_EMAIL: overrides.SUPER_ADMIN_EMAIL ?? "admin@astroabruzzo.it",
    RESEND_API_KEY: overrides.RESEND_API_KEY ?? "re_test",
    EMAIL_MITTENTE: overrides.EMAIL_MITTENTE ?? "noreply@astroabruzzo.it",
    TURNSTILE_SITE_KEY: overrides.TURNSTILE_SITE_KEY ?? "0xtest",
    TURNSTILE_SECRET_KEY: overrides.TURNSTILE_SECRET_KEY ?? "0xtest_secret",
    CRON_SECRET: overrides.CRON_SECRET ?? "cron_secret_test",
    SITO_DOMINIO: overrides.SITO_DOMINIO ?? "https://test.local",
  };
}

export type AccountMock = {
  id: number;
  nome: string;
  cognome: string;
  email: string;
  ruolo: "super_admin" | "referente_principale" | "moderatore_gruppo";
  id_gruppo: number | null;
  stato: "attivo" | "disattivato";
  password_cambiata: number;
  creato_il: string;
  aggiornato_il: string;
};

export function creaAccountMock(overrides: Partial<AccountMock> = {}): AccountMock {
  return {
    id: 1,
    nome: "Mario",
    cognome: "Rossi",
    email: "mario@example.it",
    ruolo: "super_admin",
    id_gruppo: null,
    stato: "attivo",
    password_cambiata: 1,
    creato_il: "2026-01-01T00:00:00Z",
    aggiornato_il: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

export interface CreaRichiestaOptions {
  method: string;
  url?: string;
  body?: unknown;
  headers?: Record<string, string>;
  cookies?: Record<string, string>;
  formData?: FormData;
}

export function creaRichiesta(opzioni: CreaRichiestaOptions): Request {
  const url = opzioni.url ?? "https://test.local/api/test";
  const headers = new Headers(opzioni.headers ?? {});

  if (opzioni.cookies) {
    const cookieStr = Object.entries(opzioni.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
    if (cookieStr) headers.set("cookie", cookieStr);
  }

  if (opzioni.body !== undefined && !opzioni.formData) {
    if (!headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    return new Request(url, {
      method: opzioni.method,
      headers,
      body: JSON.stringify(opzioni.body),
    });
  }

  if (opzioni.formData) {
    return new Request(url, {
      method: opzioni.method,
      headers,
      body: opzioni.formData,
    });
  }

  return new Request(url, { method: opzioni.method, headers });
}

export interface CreaContextOptions extends CreaRichiestaOptions {
  params?: Record<string, string | undefined>;
  account?: AccountMock | null;
  env?: EnvMock;
}

export function creaAPIContext(opzioni: CreaContextOptions): APIContext {
  const request = creaRichiesta(opzioni);
  const env = opzioni.env ?? creaEnvMock();
  const url = new URL(request.url);

  return {
    request,
    cookies: {
      get: (name: string) => opzioni.cookies?.[name] ?? null,
      getAll: () => Object.entries(opzioni.cookies ?? {}).map(([name, value]) => ({ name, value })),
      set: () => {},
      delete: () => {},
      has: (name: string) => name in (opzioni.cookies ?? {}),
    },
    url,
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

export async function eseguiAPIRoute(
  route: APIRoute,
  opzioni: CreaContextOptions
): Promise<Response> {
  const context = creaAPIContext(opzioni);
  return route(context);
}

export async function verificaRispostaJSON(
  risposta: Response,
  statusAtteso: number,
  corpoAtteso: Record<string, unknown>
): Promise<void> {
  if (risposta.status !== statusAtteso) {
    const text = await risposta.text();
    throw new Error(
      `Status mismatch: expected ${statusAtteso}, got ${risposta.status}. Body: ${text}`
    );
  }
  const corpo = (await risposta.json()) as Record<string, unknown>;
  for (const [chiave, valore] of Object.entries(corpoAtteso)) {
    if (corpo[chiave] !== valore) {
      throw new Error(
        `Campo "${chiave}" mismatch: expected ${JSON.stringify(valore)}, got ${JSON.stringify(corpo[chiave])}`
      );
    }
  }
}
