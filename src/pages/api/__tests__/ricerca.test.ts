/*
  Test di integrazione per GET /api/ricerca
*/

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import type { APIContext } from "astro";
import { GET, _resetRateLimitPerTest } from "@/pages/api/ricerca/index";
import {
  creaD1Mock,
  creaEnvMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
} from "@/__tests__/helpers";

/*
  Costruisce un APIContext con locals.runtime undefined (per testare 503).
*/
function creaContextSenzaRuntime(query: string): APIContext {
  const ctx = creaAPIContext({
    method: "GET",
    url: `https://test.local/api/ricerca?q=${encodeURIComponent(query)}`,
  });
  (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;
  return ctx;
}

/*
  Risposte D1 con risultati per tutti i 4 pattern (articoli, eventi, gruppi, fotografie).
*/
function dbConRisultatiCompleti() {
  return creaD1Mock({
    rispostePerPattern: [
      {
        pattern: "from articoli",
        risultato: [
          {
            id: 1,
            titolo: "Articolo test",
            pubblicato_il: "2026-01-01",
            nome_gruppo: "Gruppo A",
          },
        ],
      },
      {
        pattern: "from eventi",
        risultato: [
          {
            id: 2,
            titolo: "Evento test",
            data_inizio: "2026-02-01",
            luogo: "Pescara",
            nome_gruppo: "Gruppo B",
          },
        ],
      },
      {
        pattern: "from gruppi",
        risultato: [
          {
            id: 3,
            nome: "Gruppo Test",
            comune: "L'Aquila",
            provincia: "AQ",
            tipo: "associazione",
          },
        ],
      },
      {
        pattern: "from fotografie",
        risultato: [
          {
            id: 4,
            titolo: "Foto test",
            didascalia: "didascalia",
            pubblicata_il: "2026-03-01",
            nome_autore: "Mario",
            cognome_autore: "Rossi",
            nome_gruppo: "Gruppo C",
          },
        ],
      },
    ],
  });
}

describe("GET /api/ricerca", () => {
  beforeEach(() => {
    _resetRateLimitPerTest();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("ricerca con query valida ritorna 200 + risultati", async () => {
    const db = dbConRisultatiCompleti();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.totale).toBe(4);
    expect((corpo.articoli as unknown[]).length).toBe(1);
    expect((corpo.eventi as unknown[]).length).toBe(1);
    expect((corpo.gruppi as unknown[]).length).toBe(1);
    expect((corpo.fotografie as unknown[]).length).toBe(1);

    // Verifica struttura di un articolo
    const articoli = corpo.articoli as Array<Record<string, unknown>>;
    expect(articoli[0]?.tipo).toBe("articolo");
    expect(articoli[0]?.id).toBe(1);
    expect(articoli[0]?.titolo).toBe("Articolo test");
    expect(articoli[0]?.url).toBe("/articoli/1");

    // Verifica struttura di un evento
    const eventi = corpo.eventi as Array<Record<string, unknown>>;
    expect(eventi[0]?.tipo).toBe("evento");
    expect(eventi[0]?.id).toBe(2);
    expect(eventi[0]?.url).toBe("/calendario/2");

    // Verifica struttura di un gruppo
    const gruppi = corpo.gruppi as Array<Record<string, unknown>>;
    expect(gruppi[0]?.tipo).toBe("gruppo");
    expect(gruppi[0]?.id).toBe(3);
    expect(gruppi[0]?.url).toBe("/gruppi/3");

    // Verifica struttura di una fotografia
    const fotografie = corpo.fotografie as Array<Record<string, unknown>>;
    expect(fotografie[0]?.tipo).toBe("fotografia");
    expect(fotografie[0]?.id).toBe(4);
    expect(fotografie[0]?.url).toBe("/galleria/4");
  });

  it("query vuota ritorna 400 QUERY_TROPPO_CORTA", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=",
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Il termine di ricerca deve essere di almeno 2 caratteri",
      codice: "QUERY_TROPPO_CORTA",
    });
  });

  it("query di 1 carattere ritorna 400 QUERY_TROPPO_CORTA", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=a",
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Il termine di ricerca deve essere di almeno 2 caratteri",
      codice: "QUERY_TROPPO_CORTA",
    });
  });

  it("query di 2 caratteri è accettata", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from articoli", risultato: [] },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        { pattern: "from fotografie", risultato: [] },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=ab",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.totale).toBe(0);
  });

  it("query di 101 caratteri ritorna 400 QUERY_TROPPO_LUNGA", async () => {
    const queryLunga = "a".repeat(101);
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: `https://test.local/api/ricerca?q=${queryLunga}`,
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Il termine di ricerca non può superare 100 caratteri",
      codice: "QUERY_TROPPO_LUNGA",
    });
  });

  it("query di 100 caratteri è accettata", async () => {
    const queryCentrale = "a".repeat(100);
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from articoli", risultato: [] },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        { pattern: "from fotografie", risultato: [] },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: `https://test.local/api/ricerca?q=${queryCentrale}`,
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
  });

  it("limit default 10 quando non specificato", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from articoli", risultato: [] },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        { pattern: "from fotografie", risultato: [] },
      ],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    // Verifica che il LIMIT passato come parametro sia 10 in tutte le 4 query
    for (const entry of queryLog) {
      // Il limite è il penultimo parametro (prima di offset)
      const limitParam = entry.params[entry.params.length - 2];
      expect(limitParam).toBe(10);
    }
  });

  it("limit > 50 viene capped a 50", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from articoli", risultato: [] },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        { pattern: "from fotografie", risultato: [] },
      ],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test&limit=200",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    for (const entry of queryLog) {
      const limitParam = entry.params[entry.params.length - 2];
      expect(limitParam).toBe(50);
    }
  });

  it("limit NaN ritorna default 10", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from articoli", risultato: [] },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        { pattern: "from fotografie", risultato: [] },
      ],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test&limit=abc",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    for (const entry of queryLog) {
      const limitParam = entry.params[entry.params.length - 2];
      expect(limitParam).toBe(10);
    }
  });

  it("limit < 1 ritorna default 10", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from articoli", risultato: [] },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        { pattern: "from fotografie", risultato: [] },
      ],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test&limit=0",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    for (const entry of queryLog) {
      const limitParam = entry.params[entry.params.length - 2];
      expect(limitParam).toBe(10);
    }
  });

  it("offset valido viene passato come parametro", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from articoli", risultato: [] },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        { pattern: "from fotografie", risultato: [] },
      ],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test&offset=20",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    for (const entry of queryLog) {
      const offsetParam = entry.params[entry.params.length - 1];
      expect(offsetParam).toBe(20);
    }
  });

  it("offset NaN ritorna 0", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from articoli", risultato: [] },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        { pattern: "from fotografie", risultato: [] },
      ],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test&offset=xyz",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    for (const entry of queryLog) {
      const offsetParam = entry.params[entry.params.length - 1];
      expect(offsetParam).toBe(0);
    }
  });

  it("offset < 0 ritorna 0", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from articoli", risultato: [] },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        { pattern: "from fotografie", risultato: [] },
      ],
      queryLog,
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test&offset=-5",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    for (const entry of queryLog) {
      const offsetParam = entry.params[entry.params.length - 1];
      expect(offsetParam).toBe(0);
    }
  });

  it("runtime non disponibile ritorna 503", async () => {
    const ctx = creaContextSenzaRuntime("test");
    const risposta = await GET(ctx);

    await verificaRispostaJSON(risposta, 503, {
      errore: "Servizio non disponibile",
      codice: "RUNTIME_NON_DISPONIBILE",
    });
  });

  it("errore DB ritorna 500 ERRORE_INTERNO", async () => {
    const db = creaD1Mock({ errore: new Error("DB down") });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test",
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore durante la ricerca",
      codice: "ERRORE_INTERNO",
    });
  });

  it("risultati non sanificati server-side (escaping delegato al client)", async () => {
    // La sanificazione per define:vars è stata rimossa dall'endpoint di
    // ricerca: l'escaping HTML è gestito lato client in Navigazione.astro
    // tramite escapaHtml() ed evidenzia(). L'output JSON può contenere
    // sequenze raw come </script> perché è destinato al parsing JSON e non
    // all'iniezione in un contesto script.
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli",
          risultato: [
            {
              id: 1,
              titolo: "</script><script>alert(1)</script>",
              pubblicato_il: "2026-01-01",
              nome_gruppo: "Gruppo A",
            },
          ],
        },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        {
          pattern: "from fotografie",
          risultato: [
            {
              id: 7,
              titolo: "</script>",
              didascalia: "did",
              pubblicata_il: "2026-01-01",
              nome_autore: "A",
              cognome_autore: "B",
              nome_gruppo: "G",
            },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=script",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    const articoli = corpo.articoli as Array<Record<string, unknown>>;
    expect(articoli[0]?.titolo).toBe("</script><script>alert(1)</script>");
    // Il JSON è valido e parsable dal client, che si occupa dell'escape.
  });

  it("Cache-Control header presente (public, max-age=60)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from articoli", risultato: [] },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        { pattern: "from fotografie", risultato: [] },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.headers.get("Cache-Control")).toBe("public, max-age=60");
  });

  it("LIKE query viene passata con %query%", async () => {
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from articoli", risultato: [] },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        { pattern: "from fotografie", risultato: [] },
      ],
      queryLog,
    });

    await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=marte",
      env: creaEnvMock({ DB: db }),
    });

    // Tutte le 4 query devono avere come primo parametro %marte%
    expect(queryLog.length).toBe(4);
    for (const entry of queryLog) {
      expect(entry.params[0]).toBe("%marte%");
    }
  });

  it("query viene trimmata prima della validazione", async () => {
    // Cover branch: query con spazi viene trimmata, poi validata
    const queryLog: { sql: string; params: unknown[] }[] = [];
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from articoli", risultato: [] },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        { pattern: "from fotografie", risultato: [] },
      ],
      queryLog,
    });

    // "?q=%20%20test%20" => "  test  " => trimmato "test" (4 caratteri, valido)
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=%20%20test%20",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    for (const entry of queryLog) {
      expect(entry.params[0]).toBe("%test%");
    }
  });

  it("Content-Type header application/json", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        { pattern: "from articoli", risultato: [] },
        { pattern: "from eventi", risultato: [] },
        { pattern: "from gruppi", risultato: [] },
        { pattern: "from fotografie", risultato: [] },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.headers.get("Content-Type")).toBe("application/json");
  });

  it("q mancante (no parametro) ritorna 400 QUERY_TROPPO_CORTA (cover branch ?. su get q)", async () => {
    // Cover branch: searchParams.get("q") ritorna null -> ?. short-circuits
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca",
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Il termine di ricerca deve essere di almeno 2 caratteri",
      codice: "QUERY_TROPPO_CORTA",
    });
  });

  it("BASE_URL diverso da / viene usato come prefisso URL", async () => {
    // Cover branch: import.meta.env.BASE_URL !== "/"
    vi.stubEnv("BASE_URL", "/astroabruzzo");

    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli",
          risultato: [
            {
              id: 1,
              titolo: "Articolo",
              pubblicato_il: "2026-01-01",
              nome_gruppo: "Gruppo",
            },
          ],
        },
        {
          pattern: "from eventi",
          risultato: [
            {
              id: 2,
              titolo: "Evento",
              data_inizio: "2026-02-01",
              luogo: "Pescara",
              nome_gruppo: "Gruppo",
            },
          ],
        },
        {
          pattern: "from gruppi",
          risultato: [
            {
              id: 3,
              nome: "Gruppo",
              comune: "L'Aquila",
              provincia: "AQ",
              tipo: "associazione",
            },
          ],
        },
        {
          pattern: "from fotografie",
          risultato: [
            {
              id: 4,
              titolo: "Foto",
              didascalia: "did",
              pubblicata_il: "2026-03-01",
              nome_autore: "Mario",
              cognome_autore: "Rossi",
              nome_gruppo: "Gruppo",
            },
          ],
        },
      ],
    });

    try {
      const risposta = await eseguiAPIRoute(GET, {
        method: "GET",
        url: "https://test.local/api/ricerca?q=test",
        env: creaEnvMock({ DB: db }),
      });

      expect(risposta.status).toBe(200);
      const corpo = (await risposta.json()) as Record<string, unknown>;
      const articoli = corpo.articoli as Array<Record<string, unknown>>;
      expect(articoli[0]?.url).toBe("/astroabruzzo/articoli/1");
      const eventi = corpo.eventi as Array<Record<string, unknown>>;
      expect(eventi[0]?.url).toBe("/astroabruzzo/calendario/2");
      const gruppi = corpo.gruppi as Array<Record<string, unknown>>;
      expect(gruppi[0]?.url).toBe("/astroabruzzo/gruppi/3");
      const fotografie = corpo.fotografie as Array<Record<string, unknown>>;
      expect(fotografie[0]?.url).toBe("/astroabruzzo/galleria/4");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("risultati con campi null/undefined vengono gestiti senza crash", async () => {
    // Cover branches: a.titolo ?? "", a.nome_gruppo ?? "",
    // e.titolo ?? "", e.nome_gruppo ? ... : "", e.luogo ?? "",
    // g.nome ?? "", g.comune ?? "", g.provincia ?? "",
    // f.titolo ?? "", f.nome_autore ?? "", f.cognome_autore ?? ""
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli",
          risultato: [
            {
              id: 1,
              titolo: null,
              pubblicato_il: "2026-01-01",
              nome_gruppo: null,
            },
          ],
        },
        {
          pattern: "from eventi",
          risultato: [
            {
              id: 2,
              titolo: null,
              data_inizio: "2026-02-01",
              luogo: null,
              nome_gruppo: null,
            },
          ],
        },
        {
          pattern: "from gruppi",
          risultato: [
            {
              id: 3,
              nome: null,
              comune: null,
              provincia: null,
              tipo: "associazione",
            },
          ],
        },
        {
          pattern: "from fotografie",
          risultato: [
            {
              id: 4,
              titolo: null,
              didascalia: "did",
              pubblicata_il: "2026-03-01",
              nome_autore: null,
              cognome_autore: null,
              nome_gruppo: null,
            },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test",
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.totale).toBe(4);

    // Articolo: titolo vuoto, sottotitolo vuoto
    const articoli = corpo.articoli as Array<Record<string, unknown>>;
    expect(articoli[0]?.titolo).toBe("");
    expect(articoli[0]?.sottotitolo).toBe("");

    // Evento: titolo vuoto, sottotitolo vuoto (no nome_gruppo, no luogo)
    const eventi = corpo.eventi as Array<Record<string, unknown>>;
    expect(eventi[0]?.titolo).toBe("");
    expect(eventi[0]?.sottotitolo).toBe("");

    // Gruppo: titolo vuoto, sottotitolo " ()"
    const gruppi = corpo.gruppi as Array<Record<string, unknown>>;
    expect(gruppi[0]?.titolo).toBe("");
    expect(gruppi[0]?.sottotitolo).toBe(" ()");

    // Fotografia: titolo vuoto, sottotitolo "Foto di  "
    const fotografie = corpo.fotografie as Array<Record<string, unknown>>;
    expect(fotografie[0]?.titolo).toBe("");
    expect(fotografie[0]?.sottotitolo).toBe("Foto di  ");
  });

  it("rate limit superato ritorna 429 RATE_LIMIT_SUPERATO", async () => {
    // Cover branch: !verificaRateLimit (lines 103-109) e record.conteggio > MAX (lines 75-77)
    _resetRateLimitPerTest();
    const ip = "10.20.30.40";

    const db = creaD1Mock({ defaultAll: [] });

    // Effettua 20 richieste per saturare il limite
    for (let i = 0; i < 20; i++) {
      await eseguiAPIRoute(GET, {
        method: "GET",
        url: "https://test.local/api/ricerca?q=test",
        headers: { "CF-Connecting-IP": ip },
        env: creaEnvMock({ DB: db }),
      });
    }

    // La 21a richiesta deve essere bloccata dal rate limit
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test",
      headers: { "CF-Connecting-IP": ip },
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 429, {
      codice: "RATE_LIMIT_SUPERATO",
    });

    _resetRateLimitPerTest();
  });

  it("runtime non disponibile ritorna 503 RUNTIME_NON_DISPONIBILE", async () => {
    // Cover branch: !env (lines 96-99)
    _resetRateLimitPerTest();
    const ctx = creaAPIContext({
      method: "GET",
      url: "https://test.local/api/ricerca?q=test",
    });
    (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;

    const risposta = await GET(ctx);

    await verificaRispostaJSON(risposta, 503, {
      codice: "RUNTIME_NON_DISPONIBILE",
    });
  });

  it("query troppo lunga ritorna 400 QUERY_TROPPO_LUNGA", async () => {
    // Cover branch: query.length > QUERY_MAX (lines 119-121)
    _resetRateLimitPerTest();
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: `https://test.local/api/ricerca?q=${"a".repeat(101)}`,
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      codice: "QUERY_TROPPO_LUNGA",
    });
  });

  it("errore DB ritorna 500 ERRORE_INTERNO", async () => {
    // Cover branch: catch (lines 242-245)
    _resetRateLimitPerTest();
    const db = creaD1Mock({ errore: new Error("DB fail") });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test",
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      codice: "ERRORE_INTERNO",
    });
  });

  it("estrazione IP da X-Forwarded-For (no CF-Connecting-IP) copre rami optional chaining", async () => {
    // Cover branch: estraiIp request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim()
    _resetRateLimitPerTest();
    const db = creaD1Mock({ defaultAll: [] });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test",
      headers: { "X-Forwarded-For": "203.0.113.42, 10.0.0.1" },
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    _resetRateLimitPerTest();
  });

  it("rate limit cleanup: >200 voci scadute vengono rimosse (branch size > 200)", async () => {
    // Cover branch: rateLimitMap.size > 200 + ramo scaduto (lines 61-67, 70-72)
    _resetRateLimitPerTest();

    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

    const db = creaD1Mock({ defaultAll: [] });
    const env = creaEnvMock({ DB: db });

    // 100 richieste con IP diversi al tempo T0
    for (let i = 0; i < 100; i++) {
      await eseguiAPIRoute(GET, {
        method: "GET",
        url: "https://test.local/api/ricerca?q=test",
        headers: { "CF-Connecting-IP": `10.0.${i}.1` },
        env,
      });
    }

    // Avanza di 2 minuti: le prime 100 voci sono ora scadute (finestra 60s)
    vi.setSystemTime(new Date("2026-01-01T00:02:00Z"));

    // 101 richieste con IP nuovi (fresh)
    for (let i = 0; i < 101; i++) {
      await eseguiAPIRoute(GET, {
        method: "GET",
        url: "https://test.local/api/ricerca?q=test",
        headers: { "CF-Connecting-IP": `10.1.${i}.1` },
        env,
      });
    }

    // Ora size = 201 (> 200): la prossima richiesta triggera il cleanup.
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/ricerca?q=test",
      headers: { "CF-Connecting-IP": "10.2.0.1" },
      env,
    });

    expect(risposta.status).toBe(200);
    vi.useRealTimers();
    _resetRateLimitPerTest();
  });
});
