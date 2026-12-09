/*
  Test unitari per src/lib/db/media_uploads.ts
*/

import { describe, it, expect } from "vitest";
import {
  registraUploadMedia,
  verificaOwnershipChiave,
  eliminaUploadMedia,
} from "@/lib/db/media_uploads";
import { creaD1Mock } from "@/__tests__/helpers";

describe("media_uploads", () => {
  describe("registraUploadMedia", () => {
    it("registra upload con dati validi", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });

      await registraUploadMedia(db, {
        chiave_r2: "fotografie/2026/01/abc.webp",
        id_uploader: 1,
        categoria: "fotografia",
      });

      const insert = queryLog.find((q) => q.sql.toLowerCase().includes("insert into media_uploads"));
      expect(insert).toBeDefined();
      expect(insert?.params).toContain("fotografie/2026/01/abc.webp");
      expect(insert?.params).toContain(1);
      expect(insert?.params).toContain("fotografia");
    });

    it("propaga errori DB", async () => {
      const db = creaD1Mock({ errore: new Error("DB error") });
      await expect(
        registraUploadMedia(db, {
          chiave_r2: "fotografie/2026/01/abc.webp",
          id_uploader: 1,
          categoria: "fotografia",
        })
      ).rejects.toThrow("DB error");
    });
  });

  describe("verificaOwnershipChiave", () => {
    it("ritorna true se la chiave appartiene all'uploader con categoria corretta", async () => {
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
        ],
      });

      const ok = await verificaOwnershipChiave(db, "fotografie/2026/01/abc.webp", 1, "fotografia");
      expect(ok).toBe(true);
    });

    it("ritorna false se la chiave non esiste (first() ritorna null)", async () => {
      const db = creaD1Mock({ defaultFirst: null });
      const ok = await verificaOwnershipChiave(db, "fotografie/2026/01/inesistente.webp", 1, "fotografia");
      expect(ok).toBe(false);
    });

    it("propaga errori DB (l'endpoint fa .catch(() => false))", async () => {
      const db = creaD1Mock({ errore: new Error("DB error") });
      await expect(
        verificaOwnershipChiave(db, "fotografie/2026/01/abc.webp", 1, "fotografia")
      ).rejects.toThrow("DB error");
    });

    it("verifica parametri passati alla query", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "from media_uploads", risultato: [{ "1": 1 }] },
        ],
        queryLog,
      });

      await verificaOwnershipChiave(db, "loghi/2026/01/abc.webp", 5, "logo_gruppo");

      const select = queryLog.find((q) => q.sql.toLowerCase().includes("from media_uploads"));
      expect(select).toBeDefined();
      expect(select?.params).toContain("loghi/2026/01/abc.webp");
      expect(select?.params).toContain(5);
      expect(select?.params).toContain("logo_gruppo");
    });
  });

  describe("eliminaUploadMedia", () => {
    it("elimina record per chiave_r2", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });

      await eliminaUploadMedia(db, "fotografie/2026/01/abc.webp");

      const del = queryLog.find((q) => q.sql.toLowerCase().includes("delete from media_uploads"));
      expect(del).toBeDefined();
      expect(del?.params).toContain("fotografie/2026/01/abc.webp");
    });

    it("propaga errori DB", async () => {
      const db = creaD1Mock({ errore: new Error("DB error") });
      await expect(eliminaUploadMedia(db, "fotografie/2026/01/abc.webp")).rejects.toThrow("DB error");
    });
  });
});
