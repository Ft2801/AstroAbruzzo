/*
  Test unitari per i tipi in src/types/
  Copre: parseDatiAcquisizione, GERARCHIA_RUOLI, AZIONI_MODERAZIONE, PREFISSI_R2.
*/

import { describe, it, expect } from "vitest";
import {
  parseDatiAcquisizione,
  GERARCHIA_RUOLI,
  AZIONI_MODERAZIONE,
  PREFISSI_R2,
} from "@/types";

describe("types", () => {
  describe("parseDatiAcquisizione", () => {
    it("ritorna null per input null", () => {
      expect(parseDatiAcquisizione(null)).toBeNull();
    });

    it("ritorna null per stringa vuota", () => {
      expect(parseDatiAcquisizione("")).toBeNull();
    });

    it("ritorna null per stringa di soli spazi", () => {
      expect(parseDatiAcquisizione("   ")).toBeNull();
    });

    it("ritorna null per JSON non valido", () => {
      expect(parseDatiAcquisizione("invalid json")).toBeNull();
    });

    it("ritorna null per array JSON (non oggetto)", () => {
      expect(parseDatiAcquisizione("[1,2,3]")).toBeNull();
    });

    it("ritorna null per primitiva JSON (numero)", () => {
      expect(parseDatiAcquisizione("42")).toBeNull();
    });

    it("ritorna null per primitiva JSON (stringa)", () => {
      expect(parseDatiAcquisizione('"hello"')).toBeNull();
    });

    it("ritorna null per JSON null esplicito", () => {
      expect(parseDatiAcquisizione("null")).toBeNull();
    });

    it("ritorna l'oggetto per JSON valido", () => {
      const result = parseDatiAcquisizione('{"strumento":"telescopio"}');
      expect(result).not.toBeNull();
      expect(result?.strumento).toBe("telescopio");
    });

    it("ritorna l'oggetto completo con tutti i campi", () => {
      const json = JSON.stringify({
        strumento: "Celestron 8",
        data_ripresa: "2026-01-15",
        luogo_ripresa: "Pescara",
        focale: "2000mm",
        tempo_esposizione: "120s",
        iso: "800",
        numero_scatti: 30,
        sensore: "ASI294MC",
        filtri: "UHC",
        elaborazione: "PixInsight",
      });
      const result = parseDatiAcquisizione(json);
      expect(result).not.toBeNull();
      expect(result?.strumento).toBe("Celestron 8");
      expect(result?.numero_scatti).toBe(30);
      expect(result?.elaborazione).toBe("PixInsight");
    });

    it("ritorna oggetto vuoto per JSON vuoto", () => {
      const result = parseDatiAcquisizione("{}");
      expect(result).toEqual({});
    });
  });

  describe("GERARCHIA_RUOLI", () => {
    it("ha i valori corretti per i tre ruoli", () => {
      expect(GERARCHIA_RUOLI.super_admin).toBe(3);
      expect(GERARCHIA_RUOLI.referente_principale).toBe(2);
      expect(GERARCHIA_RUOLI.moderatore_gruppo).toBe(1);
    });

    it("ha esattamente 3 chiavi", () => {
      expect(Object.keys(GERARCHIA_RUOLI)).toHaveLength(3);
    });
  });

  describe("AZIONI_MODERAZIONE", () => {
    it("definisce GRUPPO_APPROVATO", () => {
      expect(AZIONI_MODERAZIONE.GRUPPO_APPROVATO).toBe("gruppo_approvato");
    });

    it("definisce GRUPPO_RIFIUTATO", () => {
      expect(AZIONI_MODERAZIONE.GRUPPO_RIFIUTATO).toBe("gruppo_rifiutato");
    });

    it("definisce GRUPPO_SOSPESO", () => {
      expect(AZIONI_MODERAZIONE.GRUPPO_SOSPESO).toBe("gruppo_sospeso");
    });

    it("definisce EVENTO_APPROVATO", () => {
      expect(AZIONI_MODERAZIONE.EVENTO_APPROVATO).toBe("evento_approvato");
    });

    it("definisce EVENTO_RIFIUTATO", () => {
      expect(AZIONI_MODERAZIONE.EVENTO_RIFIUTATO).toBe("evento_rifiutato");
    });

    it("definisce ARTICOLO_APPROVATO", () => {
      expect(AZIONI_MODERAZIONE.ARTICOLO_APPROVATO).toBe("articolo_approvato");
    });

    it("definisce ARTICOLO_RIFIUTATO", () => {
      expect(AZIONI_MODERAZIONE.ARTICOLO_RIFIUTATO).toBe("articolo_rifiutato");
    });

    it("definisce FOTOGRAFIA_APPROVATA", () => {
      expect(AZIONI_MODERAZIONE.FOTOGRAFIA_APPROVATA).toBe("fotografia_approvata");
    });

    it("definisce FOTOGRAFIA_RIFIUTATA", () => {
      expect(AZIONI_MODERAZIONE.FOTOGRAFIA_RIFIUTATA).toBe("fotografia_rifiutata");
    });

    it("definisce ACCOUNT_DISATTIVATO", () => {
      expect(AZIONI_MODERAZIONE.ACCOUNT_DISATTIVATO).toBe("account_disattivato");
    });

    it("definisce ACCOUNT_RIATTIVATO", () => {
      expect(AZIONI_MODERAZIONE.ACCOUNT_RIATTIVATO).toBe("account_riattivato");
    });
  });

  describe("PREFISSI_R2", () => {
    it("mappa logo_gruppo a 'loghi/'", () => {
      expect(PREFISSI_R2.logo_gruppo).toBe("loghi/");
    });

    it("mappa fotografia a 'fotografie/'", () => {
      expect(PREFISSI_R2.fotografia).toBe("fotografie/");
    });

    it("mappa immagine_inline a 'inline/'", () => {
      expect(PREFISSI_R2.immagine_inline).toBe("inline/");
    });

    it("ha esattamente 3 chiavi", () => {
      expect(Object.keys(PREFISSI_R2)).toHaveLength(3);
    });
  });
});
