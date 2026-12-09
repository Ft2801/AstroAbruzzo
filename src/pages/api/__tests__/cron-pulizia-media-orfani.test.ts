/*
  Test di integrazione per POST /api/cron/pulizia-media-orfani
*/

import { describe, it, expect, vi, afterEach } from "vitest";
import type { APIContext } from "astro";
import { POST } from "@/pages/api/cron/pulizia-media-orfani";
import {
  creaD1Mock,
  creaR2Mock,
  creaEnvMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
} from "@/__tests__/helpers";

const CRON_SECRET = "cron_secret_test";

describe("POST /api/cron/pulizia-media-orfani", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("con Authorization Bearer CRON_SECRET corretto ritorna 200", async () => {
    const db = creaD1Mock({
      defaultAll: [],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const r2 = creaR2Mock();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-media-orfani",
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
      env: creaEnvMock({ DB: db, MEDIA: r2, CRON_SECRET }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ok).toBe(true);
    expect(corpo.messaggio).toContain("Pulizia media orfani");
  });

  it("con chiavi orfane cancella oggetti R2 e record media_uploads", async () => {
    const chiaviOrfane = [
      { chiave_r2: "inline/2026/01/abc.webp" },
      { chiave_r2: "inline/2026/01/def.webp" },
    ];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: chiaviOrfane },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const r2 = creaR2Mock();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-media-orfani",
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
      env: creaEnvMock({ DB: db, MEDIA: r2, CRON_SECRET }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.oggettiR2Cancellati).toBe(2);
    expect(corpo.recordMediaUploadsCancellati).toBe(2);
    expect(corpo.totaliEsaminati).toBe(2);
  });

  it("senza header di autorizzazione ritorna 403", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-media-orfani",
      env: creaEnvMock({ CRON_SECRET }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Accesso negato",
      codice: "ACCESSO_NEGATO",
    });
  });

  it("con Authorization Bearer errato ritorna 403", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-media-orfani",
      headers: { Authorization: "Bearer secret_sbagliato" },
      env: creaEnvMock({ CRON_SECRET }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Accesso negato",
      codice: "ACCESSO_NEGATO",
    });
  });

  it("con CRON_SECRET vuoto ritorna 403", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-media-orfani",
      headers: { Authorization: "Bearer " },
      env: creaEnvMock({ CRON_SECRET: "" }),
    });

    await verificaRispostaJSON(risposta, 403, {
      codice: "ACCESSO_NEGATO",
    });
  });

  it("con env mancante ritorna 503 RUNTIME_NON_DISPONIBILE", async () => {
    const ctx = creaAPIContext({
      method: "POST",
      url: "https://test.local/api/cron/pulizia-media-orfani",
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;

    const risposta = await POST(ctx);

    expect(risposta.status).toBe(503);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.codice).toBe("RUNTIME_NON_DISPONIBILE");
  });

  it("errore DB durante SELECT ritorna 500 ERRORE_INTERNO", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = creaD1Mock({ errore: new Error("DB fail") });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-media-orfani",
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
      env: creaEnvMock({ DB: db, CRON_SECRET }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore interno del server",
      codice: "ERRORE_INTERNO",
    });
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore durante la pulizia dei media orfani:",
      expect.any(Error)
    );
  });

  it("errore R2 delete è best-effort (continua e ritorna 200)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const chiaviOrfane = [{ chiave_r2: "inline/2026/01/abc.webp" }];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: chiaviOrfane },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const r2 = creaR2Mock({ errorePut: new Error("R2 fail") });
    // R2 delete non ha errorePut, ma forziamo con spy
    const deleteSpy = vi.spyOn(r2, "delete").mockRejectedValue(new Error("R2 delete fail"));

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-media-orfani",
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
      env: creaEnvMock({ DB: db, MEDIA: r2, CRON_SECRET }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.oggettiR2Cancellati).toBe(0);
    // Il record media_uploads NON viene cancellato quando R2 delete fallisce
    // per un errore transitorio: questo previene l'accumulo di oggetti orfani
    // permanenti su R2. Il record verrà ritentato al prossimo ciclo.
    expect(corpo.recordMediaUploadsCancellati).toBe(0);
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore cancellazione R2:",
      "inline/2026/01/abc.webp",
      expect.any(Error)
    );
    deleteSpy.mockRestore();
  });

  it("errore DB durante DELETE media_uploads è best-effort (continua)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const chiaviOrfane = [{ chiave_r2: "inline/2026/01/abc.webp" }];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from media_uploads", risultato: chiaviOrfane },
      ],
      erroriPerPattern: [
        { pattern: "delete from media_uploads", errore: new Error("DB write fail") },
      ],
      defaultRun: { success: true, meta: { changes: 1 } },
    });
    const r2 = creaR2Mock();

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-media-orfani",
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
      env: creaEnvMock({ DB: db, MEDIA: r2, CRON_SECRET }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.oggettiR2Cancellati).toBe(1);
    expect(corpo.recordMediaUploadsCancellati).toBe(0);
    expect(errorSpy).toHaveBeenCalledWith(
      "Errore cancellazione media_uploads:",
      "inline/2026/01/abc.webp",
      expect.any(Error)
    );
  });

  it("con CRON_SECRET non stringa (undefined) ritorna 403 ACCESSO_NEGATO", async () => {
    // Cover branch: typeof env.CRON_SECRET === "string" → false branch (line 38)
    const env = creaEnvMock({ CRON_SECRET: "cron_secret_test" });
    (env as unknown as { CRON_SECRET: unknown }).CRON_SECRET = undefined;

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-media-orfani",
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
      env,
    });

    await verificaRispostaJSON(risposta, 403, {
      codice: "ACCESSO_NEGATO",
    });
  });

  it("con CRON_SECRET di tipo non stringa (numero) ritorna 403 ACCESSO_NEGATO", async () => {
    // Cover branch: typeof env.CRON_SECRET === "string" → false branch
    const env = creaEnvMock({ CRON_SECRET: "cron_secret_test" });
    (env as unknown as { CRON_SECRET: unknown }).CRON_SECRET = 12345 as unknown;

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/cron/pulizia-media-orfani",
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
      env,
    });

    await verificaRispostaJSON(risposta, 403, {
      codice: "ACCESSO_NEGATO",
    });
  });
});
