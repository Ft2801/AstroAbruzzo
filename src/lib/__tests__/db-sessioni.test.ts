/*
  Test unitari per src/lib/db/sessioni.ts
  Copre: inserisciSessione, trovaSessioneValida, eliminaSessione,
  eliminaSessioniScadute, eliminaSessioniAccount, contaSessioniAttive.
*/

import { describe, it, expect } from "vitest";
import {
  inserisciSessione,
  trovaSessioneValida,
  eliminaSessione,
  eliminaSessioniScadute,
  eliminaSessioniAccount,
  contaSessioniAttive,
} from "@/lib/db/sessioni";
import { creaD1Mock } from "@/__tests__/helpers";
import type { Sessione, NuovaSessione } from "@/types";

function creaSessione(overrides: Partial<Sessione> = {}): Record<string, unknown> {
  return {
    id: "sessione-abc-123",
    id_account: 1,
    scade_il: "2026-02-01T00:00:00Z",
    creata_il: "2026-01-01T00:00:00Z",
    ...overrides,
  } as unknown as Record<string, unknown>;
}

function creaNuovaSessione(overrides: Partial<NuovaSessione> = {}): NuovaSessione {
  return {
    id: "nuova-sessione",
    id_account: 1,
    scade_il: "2026-02-01T00:00:00Z",
    ...overrides,
  };
}

describe("db/sessioni", () => {
  describe("inserisciSessione", () => {
    it("inserisce una nuova sessione", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await inserisciSessione(
        db,
        creaNuovaSessione({
          id: "abc",
          id_account: 5,
          scade_il: "2026-03-01",
        })
      );
      expect(queryLog[0]!.sql).toContain("INSERT INTO sessioni");
      expect(queryLog[0]!.params).toEqual(["abc", 5, "2026-03-01"]);
    });

    it("ritorna void (nessun valore)", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
      });
      const result = await inserisciSessione(db, creaNuovaSessione());
      expect(result).toBeUndefined();
    });
  });

  describe("trovaSessioneValida", () => {
    it("ritorna la sessione quando trovata e valida", async () => {
      const sessione = creaSessione();
      const db = creaD1Mock({ defaultFirst: sessione });
      const result = await trovaSessioneValida(db, "sessione-abc-123");
      expect(result).toEqual(sessione);
    });

    it("ritorna null quando non trovata", async () => {
      const db = creaD1Mock({ defaultFirst: null });
      const result = await trovaSessioneValida(db, "missing");
      expect(result).toBeNull();
    });

    it("usa clausola scade_il > datetime('now')", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultFirst: creaSessione(),
        queryLog,
      });
      await trovaSessioneValida(db, "abc");
      expect(queryLog[0]!.sql).toContain("scade_il > datetime('now')");
    });
  });

  describe("eliminaSessione", () => {
    it("esegue DELETE per id", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await eliminaSessione(db, "abc");
      expect(queryLog[0]!.sql).toContain("DELETE FROM sessioni");
      expect(queryLog[0]!.sql).toContain("WHERE id = ?");
      expect(queryLog[0]!.params).toEqual(["abc"]);
    });

    it("ritorna il numero di righe eliminate", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
      });
      const result = await eliminaSessione(db, "abc");
      expect(result).toBe(1);
    });

    it("ritorna 0 se la sessione non esiste", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
      });
      const result = await eliminaSessione(db, "inesistente");
      expect(result).toBe(0);
    });

    it("ritorna 0 se meta.changes è undefined", async () => {
      const db = creaD1Mock({
        defaultRun: {
          success: true,
          meta: { changes: undefined as unknown as number },
        },
      });
      const result = await eliminaSessione(db, "abc");
      expect(result).toBe(0);
    });
  });

  describe("eliminaSessioniScadute", () => {
    it("ritorna il numero di changes", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 5 } },
      });
      const result = await eliminaSessioniScadute(db);
      expect(result).toBe(5);
    });

    it("ritorna 0 se nessuna sessione scaduta", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
      });
      const result = await eliminaSessioniScadute(db);
      expect(result).toBe(0);
    });

    it("ritorna 0 se changes è undefined", async () => {
      const db = creaD1Mock({
        defaultRun: {
          success: true,
          meta: { changes: undefined as unknown as number },
        },
      });
      const result = await eliminaSessioniScadute(db);
      expect(result).toBe(0);
    });

    it("usa clausola scade_il <= datetime('now')", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
        queryLog,
      });
      await eliminaSessioniScadute(db);
      expect(queryLog[0]!.sql).toContain("scade_il <= datetime('now')");
    });
  });

  describe("eliminaSessioniAccount", () => {
    it("esegue DELETE per id_account", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 3 } },
        queryLog,
      });
      await eliminaSessioniAccount(db, 42);
      expect(queryLog[0]!.sql).toContain("DELETE FROM sessioni");
      expect(queryLog[0]!.sql).toContain("WHERE id_account = ?");
      expect(queryLog[0]!.params).toEqual([42]);
    });

    it("ritorna void", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
      });
      const result = await eliminaSessioniAccount(db, 1);
      expect(result).toBeUndefined();
    });
  });

  describe("contaSessioniAttive", () => {
    it("ritorna il conteggio dalle row", async () => {
      const db = creaD1Mock({
        defaultFirst: { conteggio: 7 },
      });
      const result = await contaSessioniAttive(db);
      expect(result).toBe(7);
    });

    it("ritorna 0 se riga mancante", async () => {
      const db = creaD1Mock({ defaultFirst: null });
      const result = await contaSessioniAttive(db);
      expect(result).toBe(0);
    });

    it("usa COUNT(*) con clausola scade_il > datetime('now')", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultFirst: { conteggio: 0 },
        queryLog,
      });
      await contaSessioniAttive(db);
      expect(queryLog[0]!.sql).toContain("COUNT(*)");
      expect(queryLog[0]!.sql).toContain("scade_il > datetime('now')");
    });
  });
});
