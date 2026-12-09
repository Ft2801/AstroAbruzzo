/*
  Test di integrazione per POST /api/cron/pulizia-sessioni
*/

import { describe, it, expect } from "vitest";
import type { APIContext } from "astro";
import { POST } from "@/pages/api/cron/pulizia-sessioni";
import {
  creaD1Mock,
  creaEnvMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
} from "@/__tests__/helpers";

describe("POST /api/cron/pulizia-sessioni", () => {
  it("header CF-Scheduled da solo non autorizza: ritorna 403", async () => {
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 5 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-sessioni",
      headers: { "CF-Scheduled": "true" },
      env: creaEnvMock({ DB: db, CRON_SECRET: "cron_secret_test" }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Accesso negato",
      codice: "ACCESSO_NEGATO",
    });
  });

  it("con Authorization Bearer CRON_SECRET corretto ritorna 200", async () => {
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 0 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-sessioni",
      headers: { Authorization: "Bearer cron_secret_test" },
      env: creaEnvMock({ DB: db, CRON_SECRET: "cron_secret_test" }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ok).toBe(true);
  });

  it("con Authorization Bearer errato ritorna 403", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-sessioni",
      headers: { Authorization: "Bearer secret_sbagliato" },
      env: creaEnvMock({ CRON_SECRET: "cron_secret_test" }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Accesso negato",
      codice: "ACCESSO_NEGATO",
    });
  });

  it("senza header di autorizzazione ritorna 403", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-sessioni",
      env: creaEnvMock({ CRON_SECRET: "cron_secret_test" }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Accesso negato",
      codice: "ACCESSO_NEGATO",
    });
  });

  it("con env mancante ritorna 503", async () => {
    const ctx = creaAPIContext({
      method: "POST",
      url: "https://test.local/api/cron/pulizia-sessioni",
      headers: { Authorization: "Bearer cron_secret_test" },
    });
    // Sovrascrive locals.runtime per simulare l'assenza di env
    (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;

    const risposta = await POST(ctx);

    expect(risposta.status).toBe(503);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("RUNTIME_NON_DISPONIBILE");
  });

  it("con errore DB ritorna 500", async () => {
    const db = creaD1Mock({
      errore: new Error("DB non raggiungibile"),
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-sessioni",
      headers: { Authorization: "Bearer cron_secret_test" },
      env: creaEnvMock({ DB: db, CRON_SECRET: "cron_secret_test" }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore interno del server",
      codice: "ERRORE_INTERNO",
    });
  });

  it("confrontaTempoCostante: lunghezze diverse vengono gestite senza short-circuit (ancora 403)", async () => {
    // Un secret breve rispetto a un auth header lungo deve comunque fallire.
    // L'implementazione attuale accumula la differenza di lunghezza
    // nell'operazione XOR senza short-circuit, mantenendo un tempo di
    // esecuzione proporzionale alla lunghezza massima tra le due stringhe.
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-sessioni",
      headers: { Authorization: "Bearer " + "a".repeat(500) },
      env: creaEnvMock({ CRON_SECRET: "short" }),
    });

    expect(risposta.status).toBe(403);
  });
});
