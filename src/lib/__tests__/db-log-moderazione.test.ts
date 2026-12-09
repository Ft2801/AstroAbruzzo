/*
  Test unitari per src/lib/db/log_moderazione.ts
  Copre: inserisciLogModerazione, trovaLogPerEntita, trovaLogPerModeratore,
  contaLogPerTipoEntita.
*/

import { describe, it, expect } from "vitest";
import {
  inserisciLogModerazione,
  trovaLogPerEntita,
  trovaLogPerModeratore,
  contaLogPerTipoEntita,
} from "@/lib/db/log_moderazione";
import { creaD1Mock, type RigheMock } from "@/__tests__/helpers";
import type {
  LogModerazione,
  NuovoLogModerazione,
} from "@/types";

function creaLog(overrides: Partial<LogModerazione> = {}): Record<string, unknown> {
  return {
    id: 1,
    id_moderatore: 1,
    tipo_entita: "gruppo",
    id_entita: 1,
    azione: "gruppo_approvato",
    nota: null,
    creato_il: "2026-01-01T00:00:00Z",
    ...overrides,
  } as unknown as Record<string, unknown>;
}

function creaNuovoLog(
  overrides: Partial<NuovoLogModerazione> = {}
): NuovoLogModerazione {
  return {
    id_moderatore: 1,
    tipo_entita: "gruppo",
    id_entita: 1,
    azione: "gruppo_approvato",
    ...overrides,
  };
}

describe("db/log_moderazione", () => {
  describe("inserisciLogModerazione", () => {
    it("ritorna l'ID generato", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
      });
      const id = await inserisciLogModerazione(db, creaNuovoLog());
      expect(id).toBe(42);
    });

    it("con last_row_id = 0 lancia errore", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0, last_row_id: 0 } },
      });
      await expect(
        inserisciLogModerazione(db, creaNuovoLog())
      ).rejects.toThrow(
        "Inserimento log moderazione fallito: nessun ID generato"
      );
    });

    it("passa null per nota quando mancante", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });
      // Costruiamo un NuovoLogModerazione senza nota
      const dati: NuovoLogModerazione = {
        id_moderatore: 5,
        tipo_entita: "evento",
        id_entita: 9,
        azione: "evento_approvato",
      };
      await inserisciLogModerazione(db, dati);
      expect(queryLog[0]!.params).toEqual([
        5,
        "evento",
        9,
        "evento_approvato",
        null,
      ]);
    });

    it("passa la nota quando presente", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });
      await inserisciLogModerazione(
        db,
        creaNuovoLog({ nota: "Nota test" })
      );
      expect(queryLog[0]!.params).toContain("Nota test");
    });

    it("passa null quando nota = null", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });
      await inserisciLogModerazione(
        db,
        creaNuovoLog({ nota: null })
      );
      expect(queryLog[0]!.params).toContain(null);
    });
  });

  describe("trovaLogPerEntita", () => {
    it("ritorna i log per tipo_entita e id_entita", async () => {
      const log: RigheMock = [creaLog({ id: 1, tipo_entita: "gruppo", id_entita: 5 })];
      const db = creaD1Mock({ defaultAll: log });
      const result = await trovaLogPerEntita(db, "gruppo", 5);
      expect(result).toHaveLength(1);
    });

    it("ritorna array vuoto se nessun log", async () => {
      const db = creaD1Mock({ defaultAll: [] });
      const result = await trovaLogPerEntita(db, "gruppo", 999);
      expect(result).toEqual([]);
    });

    it("passa tipo_entita e id_entita come parametri", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaLogPerEntita(db, "articolo", 42);
      expect(queryLog[0]!.params).toEqual(["articolo", 42]);
    });
  });

  describe("trovaLogPerModeratore", () => {
    it("ritorna i log del moderatore", async () => {
      const log: RigheMock = [creaLog({ id_moderatore: 3 })];
      const db = creaD1Mock({ defaultAll: log });
      const result = await trovaLogPerModeratore(db, 3);
      expect(result).toHaveLength(1);
    });

    it("con limite custom passa il parametro", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaLogPerModeratore(db, 5, 25);
      expect(queryLog[0]!.params).toEqual([5, 25]);
    });

    it("usa limite default 50", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaLogPerModeratore(db, 5);
      expect(queryLog[0]!.params).toEqual([5, 50]);
    });

    it("ritorna array vuoto se moderatore senza log", async () => {
      const db = creaD1Mock({ defaultAll: [] });
      const result = await trovaLogPerModeratore(db, 999);
      expect(result).toEqual([]);
    });
  });

  describe("contaLogPerTipoEntita", () => {
    it("ritorna record con tutte le chiavi TipoEntitaModerata", async () => {
      const righe: RigheMock = [
        { tipo_entita: "gruppo", conteggio: 5 },
        { tipo_entita: "evento", conteggio: 3 },
        { tipo_entita: "articolo", conteggio: 10 },
        { tipo_entita: "fotografia", conteggio: 7 },
        { tipo_entita: "account", conteggio: 2 },
      ];
      const db = creaD1Mock({ defaultAll: righe });
      const result = await contaLogPerTipoEntita(db);
      expect(result.gruppo).toBe(5);
      expect(result.evento).toBe(3);
      expect(result.articolo).toBe(10);
      expect(result.fotografia).toBe(7);
      expect(result.account).toBe(2);
    });

    it("ritorna tutti zeri se nessun log", async () => {
      const db = creaD1Mock({ defaultAll: [] });
      const result = await contaLogPerTipoEntita(db);
      expect(result.gruppo).toBe(0);
      expect(result.evento).toBe(0);
      expect(result.articolo).toBe(0);
      expect(result.fotografia).toBe(0);
      expect(result.account).toBe(0);
    });

    it("gestisce tipi parziali (solo alcuni presenti)", async () => {
      const righe: RigheMock = [
        { tipo_entita: "gruppo", conteggio: 5 },
      ];
      const db = creaD1Mock({ defaultAll: righe });
      const result = await contaLogPerTipoEntita(db);
      expect(result.gruppo).toBe(5);
      expect(result.evento).toBe(0);
      expect(result.articolo).toBe(0);
      expect(result.fotografia).toBe(0);
      expect(result.account).toBe(0);
    });
  });
});
