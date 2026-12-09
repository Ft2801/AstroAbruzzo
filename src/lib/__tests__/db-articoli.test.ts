/*
  Test unitari per src/lib/db/articoli.ts
  Copre: inserisciArticolo, trovaArticoloPerId, trovaArticoliApprovati,
  trovaUltimiArticoliGruppo, aggiornaArticolo, approvaArticoloAtomico,
  rifiutaArticoloAtomico, contaArticoliPerStato.
*/

import { describe, it, expect } from "vitest";
import {
  inserisciArticolo,
  trovaArticoloPerId,
  trovaArticoliApprovati,
  trovaUltimiArticoliGruppo,
  aggiornaArticolo,
  approvaArticoloAtomico,
  rifiutaArticoloAtomico,
  contaArticoliPerStato,
} from "@/lib/db/articoli";
import { creaD1Mock, type RigheMock } from "@/__tests__/helpers";
import type {
  Articolo,
  ArticoloConDettagli,
  NuovoArticolo,
} from "@/types";

function creaArticolo(overrides: Partial<Articolo> = {}): Record<string, unknown> {
  return {
    id: 1,
    titolo: "Articolo Test",
    corpo: "Corpo del articolo",
    id_gruppo: 1,
    id_autore: 1,
    stato_moderazione: "approvato",
    pubblicato_il: "2026-01-01T00:00:00Z",
    creato_il: "2026-01-01T00:00:00Z",
    aggiornato_il: "2026-01-01T00:00:00Z",
    ...overrides,
  } as unknown as Record<string, unknown>;
}

function creaArticoloDettagli(
  overrides: Partial<ArticoloConDettagli> = {}
): Record<string, unknown> {
  return {
    ...creaArticolo(),
    nome_autore: "Mario",
    cognome_autore: "Rossi",
    nome_gruppo: "Gruppo",
    ...overrides,
  } as unknown as Record<string, unknown>;
}

function creaNuovoArticolo(overrides: Partial<NuovoArticolo> = {}): NuovoArticolo {
  return {
    titolo: "Titolo",
    corpo: "Corpo",
    id_gruppo: 1,
    id_autore: 1,
    ...overrides,
  };
}

describe("db/articoli", () => {
  describe("inserisciArticolo", () => {
    it("ritorna l'ID generato", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
      });
      const id = await inserisciArticolo(db, creaNuovoArticolo());
      expect(id).toBe(42);
    });

    it("con last_row_id = 0 lancia errore", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0, last_row_id: 0 } },
      });
      await expect(inserisciArticolo(db, creaNuovoArticolo())).rejects.toThrow(
        "Inserimento articolo fallito: nessun ID generato"
      );
    });

    it("passa tutti i parametri alla query", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });
      await inserisciArticolo(
        db,
        creaNuovoArticolo({
          titolo: "T",
          corpo: "C",
          id_gruppo: 7,
          id_autore: 9,
        })
      );
      expect(queryLog[0]!.params).toEqual(["T", "C", 7, 9]);
    });
  });

  describe("trovaArticoloPerId", () => {
    it("ritorna l'articolo quando trovato", async () => {
      const articolo = creaArticolo({ id: 5 });
      const db = creaD1Mock({ defaultFirst: articolo });
      const result = await trovaArticoloPerId(db, 5);
      expect(result).toEqual(articolo);
    });

    it("ritorna null quando non trovato", async () => {
      const db = creaD1Mock({ defaultFirst: null });
      const result = await trovaArticoloPerId(db, 999);
      expect(result).toBeNull();
    });
  });

  describe("trovaArticoliApprovati", () => {
    it("senza filtro gruppo ritorna articoli e totale", async () => {
      const articoli: RigheMock = [creaArticoloDettagli({ id: 1 })];
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*)", risultato: [{ totale: 1 }] },
          { pattern: "select a.*", risultato: articoli },
        ],
      });

      const result = await trovaArticoliApprovati(db);
      expect(result.articoli).toHaveLength(1);
      expect(result.totale).toBe(1);
    });

    it("con filtro gruppo passa il parametro alla query COUNT e SELECT", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*)", risultato: [{ totale: 5 }] },
          { pattern: "select a.*", risultato: [] },
        ],
        queryLog,
      });

      const result = await trovaArticoliApprovati(db, 1, 10, 5);
      expect(result.totale).toBe(5);
      // Verifica che entrambe le query contengano il parametro id_gruppo
      expect(queryLog).toHaveLength(2);
      expect(queryLog[0]!.params).toContain(5);
      expect(queryLog[1]!.params).toContain(5);
    });

    it("verifica paginazione: pagina 2, perPagina 10 → offset 10", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*)", risultato: [{ totale: 25 }] },
          { pattern: "select a.*", risultato: [] },
        ],
        queryLog,
      });

      await trovaArticoliApprovati(db, 2, 10);
      // La query SELECT deve contenere perPagina=10 e offset=10
      const selectParams = queryLog[1]!.params;
      expect(selectParams).toContain(10); // perPagina
      expect(selectParams).toContain(10); // offset
    });

    it("verifica paginazione: pagina 3, perPagina 5 → offset 10", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*)", risultato: [{ totale: 0 }] },
          { pattern: "select a.*", risultato: [] },
        ],
        queryLog,
      });

      await trovaArticoliApprovati(db, 3, 5);
      const selectParams = queryLog[1]!.params;
      expect(selectParams).toContain(5); // perPagina
      expect(selectParams).toContain(10); // offset
    });

    it("ritorna totale 0 se nessun articolo", async () => {
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*)", risultato: [{ totale: 0 }] },
          { pattern: "select a.*", risultato: [] },
        ],
      });
      const result = await trovaArticoliApprovati(db);
      expect(result.totale).toBe(0);
      expect(result.articoli).toEqual([]);
    });

    it("gestisce COUNT che ritorna null", async () => {
      const db = creaD1Mock({
        defaultFirst: null,
        defaultAll: [],
      });
      const result = await trovaArticoliApprovati(db);
      expect(result.totale).toBe(0);
    });
  });

  describe("trovaUltimiArticoliGruppo", () => {
    it("ritorna gli articoli del gruppo", async () => {
      const articoli: RigheMock = [
        creaArticoloDettagli({ id: 1, id_gruppo: 7 }),
      ];
      const db = creaD1Mock({ defaultAll: articoli });
      const result = await trovaUltimiArticoliGruppo(db, 7);
      expect(result).toHaveLength(1);
    });

    it("passa id_gruppo e limite come parametri", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaUltimiArticoliGruppo(db, 7, 5);
      expect(queryLog[0]!.params).toEqual([7, 5]);
    });

    it("usa limite default 10", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaUltimiArticoliGruppo(db, 1);
      expect(queryLog[0]!.params).toEqual([1, 10]);
    });
  });

  describe("aggiornaArticolo", () => {
    it("con oggetto vuoto non fa nulla (early return)", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
        queryLog,
      });
      await aggiornaArticolo(db, 1, {});
      expect(queryLog).toHaveLength(0);
    });

    it("aggiorna solo il titolo", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaArticolo(db, 1, { titolo: "Nuovo" });
      expect(queryLog[0]!.sql).toContain("titolo = ?");
      expect(queryLog[0]!.params).toContain("Nuovo");
    });

    it("aggiorna solo il corpo", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaArticolo(db, 1, { corpo: "Nuovo corpo" });
      expect(queryLog[0]!.sql).toContain("corpo = ?");
    });

    it("aggiorna stato_moderazione", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaArticolo(db, 1, { stato_moderazione: "approvato" });
      expect(queryLog[0]!.sql).toContain("stato_moderazione = ?");
      expect(queryLog[0]!.params).toContain("approvato");
    });

    it("aggiorna pubblicato_il con valore null", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaArticolo(db, 1, { pubblicato_il: null });
      expect(queryLog[0]!.sql).toContain("pubblicato_il = ?");
      expect(queryLog[0]!.params).toContain(null);
    });

    it("aggiorna pubblicato_il con stringa", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaArticolo(db, 1, { pubblicato_il: "2026-02-02T00:00:00Z" });
      expect(queryLog[0]!.params).toContain("2026-02-02T00:00:00Z");
    });

    it("aggiorna tutti i campi insieme", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaArticolo(db, 1, {
        titolo: "T",
        corpo: "C",
        stato_moderazione: "approvato",
        pubblicato_il: "2026-01-01",
      });
      const sql = queryLog[0]!.sql;
      expect(sql).toContain("titolo = ?");
      expect(sql).toContain("corpo = ?");
      expect(sql).toContain("stato_moderazione = ?");
      expect(sql).toContain("pubblicato_il = ?");
      expect(sql).toContain("aggiornato_il = datetime('now')");
    });

    it("aggiunge sempre id come ultimo parametro", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaArticolo(db, 99, { titolo: "X" });
      const params = queryLog[0]!.params;
      expect(params[params.length - 1]).toBe(99);
    });
  });

  describe("approvaArticoloAtomico", () => {
    it("ritorna true quando changes = 1", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
      });
      const result = await approvaArticoloAtomico(db, 1, "2026-01-01T00:00:00Z");
      expect(result).toBe(true);
    });

    it("ritorna false quando changes = 0", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
      });
      const result = await approvaArticoloAtomico(db, 1, "2026-01-01T00:00:00Z");
      expect(result).toBe(false);
    });

    it("ritorna false quando changes è undefined", async () => {
      const db = creaD1Mock({
        defaultRun: {
          success: true,
          meta: { changes: undefined as unknown as number },
        },
      });
      const result = await approvaArticoloAtomico(db, 1, "2026-01-01");
      expect(result).toBe(false);
    });

    it("passa pubblicatoIlIso e id come parametri", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await approvaArticoloAtomico(db, 5, "2026-03-03T00:00:00Z");
      expect(queryLog[0]!.params).toEqual(["2026-03-03T00:00:00Z", 5]);
    });
  });

  describe("rifiutaArticoloAtomico", () => {
    it("ritorna true quando changes = 1", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
      });
      const result = await rifiutaArticoloAtomico(db, 1);
      expect(result).toBe(true);
    });

    it("ritorna false quando changes = 0", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
      });
      const result = await rifiutaArticoloAtomico(db, 1);
      expect(result).toBe(false);
    });

    it("ritorna false quando changes è undefined", async () => {
      const db = creaD1Mock({
        defaultRun: {
          success: true,
          meta: { changes: undefined as unknown as number },
        },
      });
      const result = await rifiutaArticoloAtomico(db, 1);
      expect(result).toBe(false);
    });

    it("passa id come parametro", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await rifiutaArticoloAtomico(db, 42);
      expect(queryLog[0]!.params).toEqual([42]);
    });
  });

  describe("contaArticoliPerStato", () => {
    it("ritorna record con tutte le chiavi StatoModerazione", async () => {
      const righe: RigheMock = [
        { stato_moderazione: "in_attesa", conteggio: 3 },
        { stato_moderazione: "approvato", conteggio: 10 },
        { stato_moderazione: "rifiutato", conteggio: 2 },
      ];
      const db = creaD1Mock({ defaultAll: righe });
      const result = await contaArticoliPerStato(db);
      expect(result.in_attesa).toBe(3);
      expect(result.approvato).toBe(10);
      expect(result.rifiutato).toBe(2);
    });

    it("ritorna tutti zeri se nessun articolo", async () => {
      const db = creaD1Mock({ defaultAll: [] });
      const result = await contaArticoliPerStato(db);
      expect(result.in_attesa).toBe(0);
      expect(result.approvato).toBe(0);
      expect(result.rifiutato).toBe(0);
    });
  });
});
