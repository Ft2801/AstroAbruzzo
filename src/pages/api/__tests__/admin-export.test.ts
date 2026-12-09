/*
  Test di integrazione per GET /api/admin/export
*/

import { describe, it, expect } from "vitest";
import type { APIContext } from "astro";
import { GET } from "@/pages/api/admin/export/index";
import {
  creaD1Mock,
  creaEnvMock,
  creaAccountMock,
  creaAPIContext,
  eseguiAPIRoute,
  verificaRispostaJSON,
} from "@/__tests__/helpers";

/*
  Costruisce un APIContext con locals.runtime undefined (per testare 503).
*/
function creaContextSenzaRuntime(url: string): APIContext {
  const ctx = creaAPIContext({
    method: "GET",
    url,
    account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
  });
  (ctx.locals as unknown as { runtime: unknown }).runtime = undefined;
  return ctx;
}

/*
  D1 mock con righe di esempio per tutti i 4 tipi di export.
*/
function dbConRigheExport() {
  return creaD1Mock({
    rispostePerPattern: [
      {
        pattern: "from articoli",
        risultato: [
          {
            id: 1,
            titolo: "Articolo test",
            id_gruppo: 1,
            id_autore: 1,
            stato_moderazione: "approvato",
            pubblicato_il: "2026-01-01T00:00:00Z",
            creato_il: "2026-01-01T00:00:00Z",
          },
        ],
      },
      {
        pattern: "from eventi",
        risultato: [
          {
            id: 1,
            titolo: "Evento test",
            data_inizio: "2026-06-01T20:00:00Z",
            data_fine: "2026-06-01T22:00:00Z",
            luogo: "Pescara",
            categoria: "osservazione",
            id_gruppo_organizzatore: 1,
            stato_moderazione: "approvato",
            creato_il: "2026-01-01T00:00:00Z",
          },
        ],
      },
      {
        pattern: "from fotografie",
        risultato: [
          {
            id: 1,
            titolo: "Foto test",
            id_gruppo: 1,
            id_autore: 1,
            chiave_r2: "galleria/foto1.jpg",
            didascalia: "didascalia",
            stato_moderazione: "approvato",
            pubblicata_il: "2026-01-01T00:00:00Z",
            creata_il: "2026-01-01T00:00:00Z",
          },
        ],
      },
      {
        pattern: "from gruppi",
        risultato: [
          {
            id: 1,
            nome: "Gruppo Test",
            tipo: "associazione",
            comune: "L'Aquila",
            provincia: "AQ",
            email: "gruppo@example.it",
            stato: "approvato",
            data_iscrizione: "2026-01-01T00:00:00Z",
          },
        ],
      },
    ],
  });
}

describe("GET /api/admin/export", () => {
  it("export articoli ritorna 200 + text/csv", async () => {
    const db = dbConRigheExport();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    const testo = await risposta.text();
    // Header atteso per articoli
    const primaRiga = testo.split("\r\n")[0];
    expect(primaRiga).toBe(
      '"id","titolo","id_gruppo","id_autore","stato_moderazione","pubblicato_il","creato_il"'
    );
    // Verifica presenza della riga di dati
    expect(testo).toContain('"Articolo test"');
  });

  it("export eventi ritorna 200 + text/csv", async () => {
    const db = dbConRigheExport();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=eventi",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    const testo = await risposta.text();
    const primaRiga = testo.split("\r\n")[0];
    expect(primaRiga).toBe(
      '"id","titolo","data_inizio","data_fine","luogo","categoria","id_gruppo_organizzatore","stato_moderazione","creato_il"'
    );
    expect(testo).toContain('"Evento test"');
  });

  it("export fotografie ritorna 200 + text/csv", async () => {
    const db = dbConRigheExport();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=fotografie",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    const testo = await risposta.text();
    const primaRiga = testo.split("\r\n")[0];
    expect(primaRiga).toBe(
      '"id","titolo","id_gruppo","id_autore","chiave_r2","didascalia","stato_moderazione","pubblicata_il","creata_il"'
    );
    expect(testo).toContain('"Foto test"');
  });

  it("export gruppi ritorna 200 + text/csv", async () => {
    const db = dbConRigheExport();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=gruppi",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    expect(risposta.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    const testo = await risposta.text();
    const primaRiga = testo.split("\r\n")[0];
    expect(primaRiga).toBe(
      '"id","nome","tipo","comune","provincia","email","stato","data_iscrizione"'
    );
    expect(testo).toContain('"Gruppo Test"');
  });

  it("tipo non valido ritorna 400 TIPO_NON_VALIDO", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=utenti",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Tipo non valido. Valori ammessi: articoli, eventi, fotografie, gruppi",
      codice: "TIPO_NON_VALIDO",
    });
  });

  it("tipo mancante ritorna 400 TIPO_NON_VALIDO", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Tipo non valido. Valori ammessi: articoli, eventi, fotografie, gruppi",
      codice: "TIPO_NON_VALIDO",
    });
  });

  it("tipo vuoto ritorna 400 TIPO_NON_VALIDO", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: creaD1Mock() }),
    });

    await verificaRispostaJSON(risposta, 400, {
      errore: "Tipo non valido. Valori ammessi: articoli, eventi, fotografie, gruppi",
      codice: "TIPO_NON_VALIDO",
    });
  });

  it("non autenticato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: null,
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });

  it("moderatore_gruppo ritorna 403", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: creaAccountMock({ ruolo: "moderatore_gruppo", id_gruppo: 1 }),
    });

    await verificaRispostaJSON(risposta, 403, {
      errore: "Permessi insufficienti",
      codice: "PERMESSI_INSUFFICIENTI",
    });
  });

  it("runtime non disponibile ritorna 503", async () => {
    const ctx = creaContextSenzaRuntime(
      "https://test.local/api/admin/export?tipo=articoli"
    );
    const risposta = await GET(ctx);

    await verificaRispostaJSON(risposta, 503, {
      errore: "Servizio non disponibile",
      codice: "RUNTIME_NON_DISPONIBILE",
    });
  });

  it("errore DB ritorna 500", async () => {
    const db = creaD1Mock({ errore: new Error("DB down") });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    await verificaRispostaJSON(risposta, 500, {
      errore: "Errore durante l'export",
      codice: "ERRORE_INTERNO",
    });
  });

  it("CSV injection prevention: cellule con = vengono prefissate con '", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli",
          risultato: [
            {
              id: 1,
              titolo: "=cmd|/c calc!A1",
              id_gruppo: 1,
              id_autore: 1,
              stato_moderazione: "approvato",
              pubblicato_il: "2026-01-01",
              creato_il: "2026-01-01",
            },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const testo = await risposta.text();
    // La cella con "=" deve essere prefissata con apostrofo
    expect(testo).toContain("'=cmd|/c calc!A1");
    // E non deve contenere la versione senza apostrofo (pericolosa)
    expect(testo).not.toContain('"=cmd|/c calc!A1"');
  });

  it("CSV injection prevention: cellule con + vengono prefissate con '", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli",
          risultato: [
            {
              id: 1,
              titolo: "+1+1+1",
              id_gruppo: 1,
              id_autore: 1,
              stato_moderazione: "approvato",
              pubblicato_il: "2026-01-01",
              creato_il: "2026-01-01",
            },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const testo = await risposta.text();
    expect(testo).toContain("'+1+1+1");
  });

  it("CSV injection prevention: cellule con - vengono prefissate con '", async () => {
    // Il segno meno iniziale viene prefissato con apostrofo perché
    // può essere vettore di formula injection in Excel/LibreOffice
    // (es. "-1+CALC" viene interpretato come formula in alcune versioni).
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli",
          risultato: [
            {
              id: 1,
              titolo: "-1+1",
              id_gruppo: 1,
              id_autore: 1,
              stato_moderazione: "approvato",
              pubblicato_il: "2026-01-01",
              creato_il: "2026-01-01",
            },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const testo = await risposta.text();
    // Il valore "-1+1" viene prefissato con apostrofo per prevenzione CSV injection.
    expect(testo).toContain("'-1+1");
  });

  it("CSV injection prevention: cellule con @ vengono prefissate con '", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli",
          risultato: [
            {
              id: 1,
              titolo: "@SUM(A1:A2)",
              id_gruppo: 1,
              id_autore: 1,
              stato_moderazione: "approvato",
              pubblicato_il: "2026-01-01",
              creato_il: "2026-01-01",
            },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const testo = await risposta.text();
    expect(testo).toContain("'@SUM(A1:A2)");
  });

  it("Content-Disposition: attachment presente", async () => {
    const db = dbConRigheExport();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    const cd = risposta.headers.get("Content-Disposition") ?? "";
    expect(cd.startsWith("attachment; filename=\"articoli_")).toBe(true);
    expect(cd.endsWith(".csv\"")).toBe(true);
  });

  it("Cache-Control: no-store presente", async () => {
    const db = dbConRigheExport();

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.headers.get("Cache-Control")).toBe("no-store");
  });

  it("CSV header corretto per ogni tipo", async () => {
    const headerAttesi: Record<string, string> = {
      articoli:
        '"id","titolo","id_gruppo","id_autore","stato_moderazione","pubblicato_il","creato_il"',
      eventi:
        '"id","titolo","data_inizio","data_fine","luogo","categoria","id_gruppo_organizzatore","stato_moderazione","creato_il"',
      fotografie:
        '"id","titolo","id_gruppo","id_autore","chiave_r2","didascalia","stato_moderazione","pubblicata_il","creata_il"',
      gruppi:
        '"id","nome","tipo","comune","provincia","email","stato","data_iscrizione"',
    };

    for (const tipo of Object.keys(headerAttesi)) {
      const db = dbConRigheExport();
      const risposta = await eseguiAPIRoute(GET, {
        method: "GET",
        url: `https://test.local/api/admin/export?tipo=${tipo}`,
        account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
        env: creaEnvMock({ DB: db }),
      });

      expect(risposta.status).toBe(200);
      const testo = await risposta.text();
      const primaRiga = testo.split("\r\n")[0];
      expect(primaRiga).toBe(headerAttesi[tipo]);
    }
  });

  it("export con risultati vuoti ritorna 200 + solo header", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [{ pattern: "from articoli", risultato: [] }],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const testo = await risposta.text();
    expect(testo).toBe(
      '"id","titolo","id_gruppo","id_autore","stato_moderazione","pubblicato_il","creato_il"'
    );
  });

  it("virgolette interne vengono raddoppiate (escaping CSV standard)", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli",
          risultato: [
            {
              id: 1,
              titolo: 'Articolo "con virgolette"',
              id_gruppo: 1,
              id_autore: 1,
              stato_moderazione: "approvato",
              pubblicato_il: "2026-01-01",
              creato_il: "2026-01-01",
            },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const testo = await risposta.text();
    // Le virgolette interne vengono raddoppiate: "Articolo ""con virgolette"""
    expect(testo).toContain('"Articolo ""con virgolette"""');
  });

  it("valori null/undefined diventano celle vuote", async () => {
    const db = creaD1Mock({
      rispostePerPattern: [
        {
          pattern: "from articoli",
          risultato: [
            {
              id: 1,
              titolo: "Articolo test",
              id_gruppo: null,
              id_autore: 1,
              stato_moderazione: "approvato",
              pubblicato_il: null,
              creato_il: "2026-01-01",
            },
          ],
        },
      ],
    });

    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: creaAccountMock({ ruolo: "super_admin", id: 1 }),
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const testo = await risposta.text();
    // La cella null deve diventare '""' (vuota)
    expect(testo).toContain('"Articolo test","","1","approvato","","2026-01-01"');
  });

  it("account disattivato ritorna 401", async () => {
    const risposta = await eseguiAPIRoute(GET, {
      method: "GET",
      url: "https://test.local/api/admin/export?tipo=articoli",
      account: creaAccountMock({ ruolo: "super_admin", stato: "disattivato" }),
    });

    await verificaRispostaJSON(risposta, 401, {
      errore: "Autenticazione richiesta",
      codice: "NON_AUTENTICATO",
    });
  });
});
