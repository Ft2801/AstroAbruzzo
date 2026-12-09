/*
  Test di integrazione per GET /api/health
*/

import { describe, it, expect } from "vitest";
import type { APIContext } from "astro";
import { GET } from "@/pages/api/health/index";
import {
  creaD1Mock,
  creaR2Mock,
  creaEnvMock,
  creaAccountMock,
  creaAPIContext,
  eseguiAPIRoute,
} from "@/__tests__/helpers";

describe("GET /api/health", () => {
  it("risposta pubblica (nessun account) ritorna 200 con info minime", async () => {
    const db = creaD1Mock({
      defaultFirst: { ok: 1 },
    });
    const r2 = creaR2Mock();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/health",
      env: creaEnvMock({ DB: db, MEDIA: r2 }),
      account: null,
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.status).toBe("ok");
    expect(corpo.service).toBe("astronomia-abruzzese");
    expect(corpo.version).toBe("1.0.0");
    expect(corpo.timestamp).toBeDefined();
    // I dettagli interni non devono essere esposti al pubblico
    expect(corpo.database).toBeUndefined();
    expect(corpo.storage).toBeUndefined();
    expect(corpo.latencyMs).toBeUndefined();
    expect(corpo.ambiente).toBeUndefined();
    expect(risposta.headers.get("Cache-Control")).toBe("no-store");
  });

  it("risposta pubblica (moderatore_gruppo) ritorna 200 con info minime", async () => {
    const db = creaD1Mock({
      defaultFirst: { ok: 1 },
    });
    const r2 = creaR2Mock();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/health",
      env: creaEnvMock({ DB: db, MEDIA: r2 }),
      account: creaAccountMock({ ruolo: "moderatore_gruppo", id_gruppo: 1 }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.status).toBe("ok");
    expect(corpo.database).toBeUndefined();
    expect(corpo.ambiente).toBeUndefined();
  });

  it("super_admin: DB connesso + R2 connesso ritorna 200 con dettagli", async () => {
    const db = creaD1Mock({
      defaultFirst: { ok: 1 },
    });
    const r2 = creaR2Mock();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/health",
      env: creaEnvMock({ DB: db, MEDIA: r2 }),
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.status).toBe("ok");
    expect(corpo.database).toBe("connected");
    expect(corpo.storage).toBe("connected");
    expect(corpo.service).toBe("astronomia-abruzzese");
    expect(corpo.ambiente).toBe("sviluppo");
    expect(risposta.headers.get("Cache-Control")).toBe("no-store");
  });

  it("super_admin: DB disconnesso ritorna 503", async () => {
    const db = creaD1Mock({
      errore: new Error("DB non raggiungibile"),
    });
    const r2 = creaR2Mock();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/health",
      env: creaEnvMock({ DB: db, MEDIA: r2 }),
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
    });

    expect(risposta.status).toBe(503);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.status).toBe("error");
    expect(corpo.database).toBe("disconnected");
  });

  it("super_admin: R2 disconnesso ma DB ok ritorna 200 (solo DB required)", async () => {
    const db = creaD1Mock({
      defaultFirst: { ok: 1 },
    });
    const r2 = creaR2Mock({
      erroreHead: new Error("R2 non raggiungibile"),
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/health",
      env: creaEnvMock({ DB: db, MEDIA: r2 }),
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.status).toBe("ok");
    expect(corpo.database).toBe("connected");
    expect(corpo.storage).toBe("disconnected");
  });

  it("runtime non disponibile ritorna 503", async () => {
    const ctx = creaAPIContext({
      method: "GET",
      url: "https://test.local/api/health",
    });
    // Sovrascrive locals.runtime per simulare l'assenza
    (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;

    const risposta = await GET(ctx);

    expect(risposta.status).toBe(503);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("RUNTIME_NON_DISPONIBILE");
  });

  it("super_admin: AMBIENTE non impostato ritorna 'sconosciuto'", async () => {
    const db = creaD1Mock({
      defaultFirst: { ok: 1 },
    });
    const r2 = creaR2Mock();
    const env = {
      DB: db,
      MEDIA: r2,
      SUPER_ADMIN_EMAIL: "admin@astroabruzzo.it",
      RESEND_API_KEY: "re_test",
      EMAIL_MITTENTE: "noreply@astroabruzzo.it",
      TURNSTILE_SITE_KEY: "0xtest",
      TURNSTILE_SECRET_KEY: "0xtest_secret",
      CRON_SECRET: "cron_secret_test",
    };

    const ctx = creaAPIContext({
      method: "GET",
      url: "https://test.local/api/health",
      env: env as unknown as ReturnType<typeof creaEnvMock>,
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
    });

    const risposta = await GET(ctx);

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ambiente).toBe("sconosciuto");
  });
});
