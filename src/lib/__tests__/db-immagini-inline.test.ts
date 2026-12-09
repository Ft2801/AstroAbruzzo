/*
  Test unitari per src/lib/db/immagini_inline.ts
  Copre: inserisciImmagineInline, trovaImmaginiPerArticolo, eliminaImmagineInline.
*/

import { describe, it, expect } from "vitest";
import {
  inserisciImmagineInline,
  trovaImmaginiPerArticolo,
  eliminaImmagineInline,
} from "@/lib/db/immagini_inline";
import { creaD1Mock, type RigheMock } from "@/__tests__/helpers";
import type {
  ImmagineInline,
  NuovaImmagineInline,
} from "@/types";

function creaImmagine(overrides: Partial<ImmagineInline> = {}): Record<string, unknown> {
  return {
    id: 1,
    id_articolo: 1,
    chiave_r2: "inline/2026/01/uuid.webp",
    didascalia: null,
    creata_il: "2026-01-01T00:00:00Z",
    ...overrides,
  } as unknown as Record<string, unknown>;
}

function creaNuovaImmagine(
  overrides: Partial<NuovaImmagineInline> = {}
): NuovaImmagineInline {
  return {
    id_articolo: 1,
    chiave_r2: "inline/2026/01/uuid.webp",
    ...overrides,
  };
}

describe("db/immagini_inline", () => {
  describe("inserisciImmagineInline", () => {
    it("ritorna l'ID generato", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
      });
      const id = await inserisciImmagineInline(db, creaNuovaImmagine());
      expect(id).toBe(42);
    });

    it("con last_row_id = 0 lancia errore", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0, last_row_id: 0 } },
      });
      await expect(
        inserisciImmagineInline(db, creaNuovaImmagine())
      ).rejects.toThrow(
        "Inserimento immagine inline fallito: nessun ID generato"
      );
    });

    it("con didascalia passa la didascalia come parametro", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });
      await inserisciImmagineInline(
        db,
        creaNuovaImmagine({
          id_articolo: 5,
          chiave_r2: "inline/2026/01/abc.webp",
          didascalia: "Didascalia test",
        })
      );
      expect(queryLog[0]!.params).toEqual([
        5,
        "inline/2026/01/abc.webp",
        "Didascalia test",
      ]);
    });

    it("senza didascalia passa null", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });
      // Costruiamo una NuovaImmagineInline senza didascalia
      const dati: NuovaImmagineInline = {
        id_articolo: 1,
        chiave_r2: "inline/2026/01/uuid.webp",
      };
      await inserisciImmagineInline(db, dati);
      expect(queryLog[0]!.params).toContain(null);
    });

    it("con didascalia = null passa null", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });
      await inserisciImmagineInline(
        db,
        creaNuovaImmagine({ didascalia: null })
      );
      expect(queryLog[0]!.params).toContain(null);
    });
  });

  describe("trovaImmaginiPerArticolo", () => {
    it("ritorna le immagini dell'articolo", async () => {
      const immagini: RigheMock = [
        creaImmagine({ id: 1, id_articolo: 5 }),
        creaImmagine({ id: 2, id_articolo: 5 }),
      ];
      const db = creaD1Mock({ defaultAll: immagini });
      const result = await trovaImmaginiPerArticolo(db, 5);
      expect(result).toHaveLength(2);
    });

    it("ritorna array vuoto se nessuna immagine", async () => {
      const db = creaD1Mock({ defaultAll: [] });
      const result = await trovaImmaginiPerArticolo(db, 999);
      expect(result).toEqual([]);
    });

    it("passa id_articolo come parametro", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaImmaginiPerArticolo(db, 42);
      expect(queryLog[0]!.params).toEqual([42]);
    });

    it("ordina per creata_il ASC", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaImmaginiPerArticolo(db, 1);
      expect(queryLog[0]!.sql).toContain("ORDER BY creata_il ASC");
    });
  });

  describe("eliminaImmagineInline", () => {
    it("esegue DELETE per id", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await eliminaImmagineInline(db, 5);
      expect(queryLog[0]!.sql).toContain("DELETE FROM immagini_inline");
      expect(queryLog[0]!.sql).toContain("WHERE id = ?");
      expect(queryLog[0]!.params).toEqual([5]);
    });

    it("ritorna void", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
      });
      const result = await eliminaImmagineInline(db, 1);
      expect(result).toBeUndefined();
    });
  });
});
