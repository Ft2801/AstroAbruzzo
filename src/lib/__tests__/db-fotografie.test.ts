/*
  Test unitari per src/lib/db/fotografie.ts
  Copre: inserisciFotografia, trovaFotografiaPerId, trovaFotografieApprovate,
  trovaUltimeFotografieGruppo, aggiornaFotografia, approvaFotografiaAtomico,
  rifiutaFotografiaAtomico, contaFotografiePerStato, trovaFotografieInAttesa.
*/

import { describe, it, expect } from "vitest";
import {
  inserisciFotografia,
  trovaFotografiaPerId,
  trovaFotografieApprovate,
  trovaUltimeFotografieGruppo,
  aggiornaFotografia,
  approvaFotografiaAtomico,
  rifiutaFotografiaAtomico,
  contaFotografiePerStato,
  trovaFotografieInAttesa,
} from "@/lib/db/fotografie";
import { creaD1Mock, type RigheMock } from "@/__tests__/helpers";
import type {
  Fotografia,
  FotografiaConDettagli,
  NuovaFotografia,
} from "@/types";

function creaFotografia(overrides: Partial<Fotografia> = {}): Record<string, unknown> {
  return {
    id: 1,
    titolo: "Foto Test",
    id_gruppo: 1,
    id_autore: 1,
    chiave_r2: "fotografie/2026/01/uuid.webp",
    dati_acquisizione_json: null,
    didascalia: null,
    stato_moderazione: "approvato",
    pubblicata_il: "2026-01-01T00:00:00Z",
    creata_il: "2026-01-01T00:00:00Z",
    aggiornato_il: "2026-01-01T00:00:00Z",
    ...overrides,
  } as unknown as Record<string, unknown>;
}

function creaFotografiaDettagli(
  overrides: Partial<FotografiaConDettagli> = {}
): Record<string, unknown> {
  return {
    ...creaFotografia(),
    nome_autore: "Mario",
    cognome_autore: "Rossi",
    nome_gruppo: "Gruppo",
    ...overrides,
  } as unknown as Record<string, unknown>;
}

function creaNuovaFotografia(
  overrides: Partial<NuovaFotografia> = {}
): NuovaFotografia {
  return {
    titolo: "Titolo",
    id_gruppo: 1,
    id_autore: 1,
    chiave_r2: "fotografie/2026/01/uuid.webp",
    ...overrides,
  };
}

describe("db/fotografie", () => {
  describe("inserisciFotografia", () => {
    it("ritorna l'ID generato", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
      });
      const id = await inserisciFotografia(db, creaNuovaFotografia());
      expect(id).toBe(42);
    });

    it("con last_row_id = 0 lancia errore", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0, last_row_id: 0 } },
      });
      await expect(
        inserisciFotografia(db, creaNuovaFotografia())
      ).rejects.toThrow(
        "Inserimento fotografia fallito: nessun ID generato"
      );
    });

    it("passa null per dati_acquisizione_json e didascalia quando mancanti", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });
      // Costruiamo una NuovaFotografia senza campi opzionali
      const dati: NuovaFotografia = {
        titolo: "Titolo",
        id_gruppo: 1,
        id_autore: 1,
        chiave_r2: "fotografie/2026/01/uuid.webp",
      };
      await inserisciFotografia(db, dati);
      const params = queryLog[0]!.params;
      // I campi opzionali devono essere null
      expect(params.filter((p) => p === null).length).toBeGreaterThanOrEqual(2);
    });

    it("passa tutti i parametri alla query", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });
      await inserisciFotografia(
        db,
        creaNuovaFotografia({
          titolo: "T",
          id_gruppo: 3,
          id_autore: 5,
          chiave_r2: "k",
          dati_acquisizione_json: '{"strumento":"tele"}',
          didascalia: "Didascalia",
        })
      );
      expect(queryLog[0]!.params).toEqual([
        "T",
        3,
        5,
        "k",
        '{"strumento":"tele"}',
        "Didascalia",
      ]);
    });
  });

  describe("trovaFotografiaPerId", () => {
    it("ritorna la fotografia quando trovata", async () => {
      const foto = creaFotografia({ id: 5 });
      const db = creaD1Mock({ defaultFirst: foto });
      const result = await trovaFotografiaPerId(db, 5);
      expect(result).toEqual(foto);
    });

    it("ritorna null quando non trovata", async () => {
      const db = creaD1Mock({ defaultFirst: null });
      const result = await trovaFotografiaPerId(db, 999);
      expect(result).toBeNull();
    });
  });

  describe("trovaFotografieApprovate", () => {
    it("senza filtro gruppo ritorna fotografie e totale", async () => {
      const foto: RigheMock = [creaFotografiaDettagli({ id: 1 })];
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*)", risultato: [{ totale: 1 }] },
          { pattern: "select f.*", risultato: foto },
        ],
      });
      const result = await trovaFotografieApprovate(db);
      expect(result.fotografie).toHaveLength(1);
      expect(result.totale).toBe(1);
    });

    it("con filtro gruppo passa il parametro alla query", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*)", risultato: [{ totale: 5 }] },
          { pattern: "select f.*", risultato: [] },
        ],
        queryLog,
      });
      const result = await trovaFotografieApprovate(db, 1, 24, 7);
      expect(result.totale).toBe(5);
      // Entrambe le query devono avere il parametro 7
      expect(queryLog[0]!.params).toContain(7);
      expect(queryLog[1]!.params).toContain(7);
    });

    it("verifica paginazione: pagina 2, perPagina 24 → offset 24", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*)", risultato: [{ totale: 50 }] },
          { pattern: "select f.*", risultato: [] },
        ],
        queryLog,
      });
      await trovaFotografieApprovate(db, 2, 24);
      const selectParams = queryLog[1]!.params;
      expect(selectParams).toContain(24); // perPagina
      expect(selectParams).toContain(24); // offset
    });

    it("verifica paginazione: pagina 3, perPagina 12 → offset 24", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*)", risultato: [{ totale: 50 }] },
          { pattern: "select f.*", risultato: [] },
        ],
        queryLog,
      });
      await trovaFotografieApprovate(db, 3, 12);
      const selectParams = queryLog[1]!.params;
      expect(selectParams).toContain(12); // perPagina
      expect(selectParams).toContain(24); // offset
    });

    it("gestisce COUNT che ritorna null", async () => {
      const db = creaD1Mock({
        defaultFirst: null,
        defaultAll: [],
      });
      const result = await trovaFotografieApprovate(db);
      expect(result.totale).toBe(0);
    });
  });

  describe("trovaUltimeFotografieGruppo", () => {
    it("ritorna le fotografie del gruppo", async () => {
      const foto: RigheMock = [
        creaFotografiaDettagli({ id: 1, id_gruppo: 7 }),
      ];
      const db = creaD1Mock({ defaultAll: foto });
      const result = await trovaUltimeFotografieGruppo(db, 7);
      expect(result).toHaveLength(1);
    });

    it("passa id_gruppo e limite come parametri", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaUltimeFotografieGruppo(db, 7, 5);
      expect(queryLog[0]!.params).toEqual([7, 5]);
    });

    it("usa limite default 12", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaUltimeFotografieGruppo(db, 1);
      expect(queryLog[0]!.params).toEqual([1, 12]);
    });
  });

  describe("aggiornaFotografia", () => {
    it("con oggetto vuoto non fa nulla (early return)", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
        queryLog,
      });
      await aggiornaFotografia(db, 1, {});
      expect(queryLog).toHaveLength(0);
    });

    it("aggiorna solo il titolo", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaFotografia(db, 1, { titolo: "Nuovo" });
      expect(queryLog[0]!.sql).toContain("titolo = ?");
    });

    it("aggiorna dati_acquisizione_json con null", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaFotografia(db, 1, { dati_acquisizione_json: null });
      expect(queryLog[0]!.sql).toContain("dati_acquisizione_json = ?");
      expect(queryLog[0]!.params).toContain(null);
    });

    it("aggiorna didascalia con null", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaFotografia(db, 1, { didascalia: null });
      expect(queryLog[0]!.sql).toContain("didascalia = ?");
      expect(queryLog[0]!.params).toContain(null);
    });

    it("aggiorna didascalia con valore", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaFotografia(db, 1, { didascalia: "Didascalia nuova" });
      expect(queryLog[0]!.params).toContain("Didascalia nuova");
    });

    it("aggiorna stato_moderazione", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaFotografia(db, 1, { stato_moderazione: "approvato" });
      expect(queryLog[0]!.sql).toContain("stato_moderazione = ?");
    });

    it("aggiorna pubblicata_il con null", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaFotografia(db, 1, { pubblicata_il: null });
      expect(queryLog[0]!.params).toContain(null);
    });

    it("aggiorna tutti i campi insieme", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaFotografia(db, 1, {
        titolo: "T",
        dati_acquisizione_json: "{}",
        didascalia: "D",
        stato_moderazione: "approvato",
        pubblicata_il: "2026-01-01",
      });
      const sql = queryLog[0]!.sql;
      expect(sql).toContain("titolo = ?");
      expect(sql).toContain("dati_acquisizione_json = ?");
      expect(sql).toContain("didascalia = ?");
      expect(sql).toContain("stato_moderazione = ?");
      expect(sql).toContain("pubblicata_il = ?");
      expect(sql).toContain("aggiornato_il = datetime('now')");
    });
  });

  describe("approvaFotografiaAtomico", () => {
    it("ritorna true quando changes = 1", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
      });
      const result = await approvaFotografiaAtomico(db, 1, "2026-01-01");
      expect(result).toBe(true);
    });

    it("ritorna false quando changes = 0", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
      });
      const result = await approvaFotografiaAtomico(db, 1, "2026-01-01");
      expect(result).toBe(false);
    });

    it("ritorna false quando changes è undefined", async () => {
      const db = creaD1Mock({
        defaultRun: {
          success: true,
          meta: { changes: undefined as unknown as number },
        },
      });
      const result = await approvaFotografiaAtomico(db, 1, "2026-01-01");
      expect(result).toBe(false);
    });

    it("passa pubblicataIlIso e id come parametri", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await approvaFotografiaAtomico(db, 5, "2026-03-03");
      expect(queryLog[0]!.params).toEqual(["2026-03-03", 5]);
    });
  });

  describe("rifiutaFotografiaAtomico", () => {
    it("ritorna true quando changes = 1", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
      });
      const result = await rifiutaFotografiaAtomico(db, 1);
      expect(result).toBe(true);
    });

    it("ritorna false quando changes = 0", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
      });
      const result = await rifiutaFotografiaAtomico(db, 1);
      expect(result).toBe(false);
    });

    it("ritorna false quando changes è undefined", async () => {
      const db = creaD1Mock({
        defaultRun: {
          success: true,
          meta: { changes: undefined as unknown as number },
        },
      });
      const result = await rifiutaFotografiaAtomico(db, 1);
      expect(result).toBe(false);
    });

    it("passa id come parametro", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await rifiutaFotografiaAtomico(db, 42);
      expect(queryLog[0]!.params).toEqual([42]);
    });
  });

  describe("contaFotografiePerStato", () => {
    it("ritorna record con tutte le chiavi StatoModerazione", async () => {
      const righe: RigheMock = [
        { stato_moderazione: "in_attesa", conteggio: 3 },
        { stato_moderazione: "approvato", conteggio: 10 },
        { stato_moderazione: "rifiutato", conteggio: 2 },
      ];
      const db = creaD1Mock({ defaultAll: righe });
      const result = await contaFotografiePerStato(db);
      expect(result.in_attesa).toBe(3);
      expect(result.approvato).toBe(10);
      expect(result.rifiutato).toBe(2);
    });

    it("ritorna tutti zeri se nessuna fotografia", async () => {
      const db = creaD1Mock({ defaultAll: [] });
      const result = await contaFotografiePerStato(db);
      expect(result.in_attesa).toBe(0);
      expect(result.approvato).toBe(0);
      expect(result.rifiutato).toBe(0);
    });
  });

  describe("trovaFotografieInAttesa", () => {
    it("senza filtro ritorna tutte le fotografie in attesa", async () => {
      const foto: RigheMock = [
        creaFotografiaDettagli({ id: 1, stato_moderazione: "in_attesa" }),
      ];
      const db = creaD1Mock({ defaultAll: foto });
      const result = await trovaFotografieInAttesa(db);
      expect(result).toHaveLength(1);
    });

    it("con filtro gruppo passa il parametro", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaFotografieInAttesa(db, 7);
      expect(queryLog).toHaveLength(1);
      expect(queryLog[0]!.params).toEqual([7]);
    });

    it("senza filtro gruppo non passa parametri", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaFotografieInAttesa(db);
      expect(queryLog).toHaveLength(1);
      expect(queryLog[0]!.params).toEqual([]);
    });
  });
});
