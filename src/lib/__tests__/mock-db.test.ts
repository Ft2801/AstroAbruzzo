/*
  Test unitari per src/lib/mock-db.ts

  Copre tutte le branche di getMockDataForQuery:
  - _test_connessione
  - from gruppi (con e senza WHERE id = ?, con id 1 e id diverso)
  - from account
  - from articoli (con e senza count(*))
  - from fotografie (con e senza count(*))
  - from eventi (con e senza count(*))
  - from log_moderazione
  - query sconosciuta (ritorna [])
*/

import { describe, it, expect } from "vitest";
import { getMockDataForQuery } from "@/lib/mock-db";

describe("mock-db - getMockDataForQuery", () => {
  describe("_test_connessione", () => {
    it("ritorna riga con valore 'verifica-fase-0-ok' per query _test_connessione", () => {
      const result = getMockDataForQuery("SELECT valore FROM _test_connessione", []);
      expect(result).toHaveLength(1);
      expect(result[0]).toEqual({ valore: "verifica-fase-0-ok" });
    });

    it("match case-insensitive per _test_connessione", () => {
      const result = getMockDataForQuery("select 1 from _TEST_CONNESSIONE", []);
      expect(result).toHaveLength(1);
      expect(result[0]?.valore).toBe("verifica-fase-0-ok");
    });
  });

  describe("from gruppi", () => {
    it("con WHERE id = ? e args[0]=1 ritorna gruppo Astrofili Aquilani", () => {
      const result = getMockDataForQuery(
        "SELECT * FROM gruppi WHERE id = ?",
        [1]
      );
      expect(result).toHaveLength(1);
      expect(result[0]?.id).toBe(1);
      expect(result[0]?.nome).toBe("Associazione Astrofili Aquilani");
      expect(result[0]?.tipo).toBe("associazione");
      expect(result[0]?.comune).toBe("L'Aquila");
      expect(result[0]?.provincia).toBe("AQ");
      expect(result[0]?.logo_chiave_r2).toBe("/img/mock/foto1.jpg");
    });

    it("con WHERE id = ? e args[0]=2 ritorna Osservatorio Astronomico d'Abruzzo", () => {
      const result = getMockDataForQuery(
        "SELECT * FROM gruppi WHERE id = ?",
        [2]
      );
      expect(result).toHaveLength(1);
      expect(result[0]?.id).toBe(2);
      expect(result[0]?.nome).toBe("Osservatorio Astronomico d'Abruzzo");
      expect(result[0]?.tipo).toBe("osservatorio");
      expect(result[0]?.comune).toBe("Teramo");
      expect(result[0]?.provincia).toBe("TE");
      expect(result[0]?.logo_chiave_r2).toBe("/img/mock/foto2.jpg");
    });

    it("con WHERE id = ? e args[0] falsy (0/undefined) ritorna gruppo id=1 (fallback)", () => {
      // const id = args[0] || 1; - se args[0] è falsy, usa 1
      const result = getMockDataForQuery(
        "SELECT * FROM gruppi WHERE id = ?",
        [0]
      );
      expect(result).toHaveLength(1);
      expect(result[0]?.id).toBe(1);
      expect(result[0]?.nome).toBe("Associazione Astrofili Aquilani");
    });

    it("con WHERE id = ? ma args vuoto ritorna gruppo id=1 (fallback)", () => {
      const result = getMockDataForQuery(
        "SELECT * FROM gruppi WHERE id = ?",
        []
      );
      expect(result).toHaveLength(1);
      expect(result[0]?.id).toBe(1);
    });

    it("senza WHERE ritorna array di 2 gruppi approvati", () => {
      const result = getMockDataForQuery(
        "SELECT * FROM gruppi WHERE stato = 'approvato' ORDER BY nome",
        []
      );
      expect(result).toHaveLength(2);
      expect(result[0]?.id).toBe(1);
      expect(result[1]?.id).toBe(2);
      expect(result[0]?.nome).toBe("Associazione Astrofili Aquilani");
      expect(result[1]?.nome).toBe("Osservatorio Astronomico d'Abruzzo");
    });
  });

  describe("from account", () => {
    it("ritorna singolo account demo super_admin con id_gruppo null (invariante super_admin)", () => {
      const result = getMockDataForQuery("SELECT * FROM account WHERE id = ?", [999]);
      expect(result).toHaveLength(1);
      // Il mock comprende tutti i campi dell'interfaccia Account per garantire
      // coerenza con lo schema reale (inclusi hash_password, password_cambiata,
      // creato_il e aggiornato_il introdotti dalla migrazione 0012).
      expect(result[0]).toEqual({
        id: 999,
        nome: "Admin",
        cognome: "Demo",
        email: "admin@astroabruzzo.it",
        hash_password: expect.any(String),
        ruolo: "super_admin",
        // Invariante del sistema: i super_admin non hanno gruppo associato.
        id_gruppo: null,
        stato: "attivo",
        password_cambiata: 1,
        creato_il: expect.any(String),
        aggiornato_il: expect.any(String),
      });
    });
  });

  describe("from articoli", () => {
    it("con COUNT(*) ritorna [{ totale: 2 }]", () => {
      const result = getMockDataForQuery(
        "SELECT COUNT(*) as totale FROM articoli WHERE stato_moderazione = 'approvato'",
        []
      );
      expect(result).toEqual([{ totale: 2 }]);
    });

    it("senza COUNT(*) ritorna array di 2 articoli approvati", () => {
      const result = getMockDataForQuery(
        "SELECT * FROM articoli WHERE stato_moderazione = 'approvato' ORDER BY pubblicato_il DESC",
        []
      );
      expect(result).toHaveLength(2);
      expect(result[0]?.id).toBe(1);
      expect(result[0]?.titolo).toContain("congiunzione planetaria");
      expect(result[0]?.stato_moderazione).toBe("approvato");
      expect(result[1]?.id).toBe(2);
      expect(result[1]?.titolo).toContain("Guida fotografica");
      // Il corpo include un segnaposto immagine con chiave statica per GitHub Pages
      expect(result[0]?.corpo).toContain("[[immagine:");
    });
  });

  describe("from fotografie", () => {
    it("con COUNT(*) ritorna [{ totale: 2 }]", () => {
      const result = getMockDataForQuery(
        "SELECT COUNT(*) as totale FROM fotografie WHERE stato_moderazione = 'approvato'",
        []
      );
      expect(result).toEqual([{ totale: 2 }]);
    });

    it("senza COUNT(*) ritorna array di 2 fotografie approvate", () => {
      const result = getMockDataForQuery(
        "SELECT * FROM fotografie WHERE stato_moderazione = 'approvato'",
        []
      );
      expect(result).toHaveLength(2);
      expect(result[0]?.id).toBe(1);
      expect(result[0]?.titolo).toContain("Nebulosa di Orione");
      expect(result[0]?.chiave_r2).toBe("/img/mock/foto5.jpg");
      expect(result[1]?.id).toBe(2);
      expect(result[1]?.titolo).toBe("Via Lattea sul Gran Sasso");
      // dati_acquisizione_json è una stringa JSON valida
      expect(typeof result[0]?.dati_acquisizione_json).toBe("string");
      const dati = JSON.parse(result[0]?.dati_acquisizione_json as string);
      expect(dati.strumento).toBeDefined();
    });
  });

  describe("from eventi", () => {
    it("con COUNT(*) ritorna [{ totale: 2 }]", () => {
      const result = getMockDataForQuery(
        "SELECT COUNT(*) as totale FROM eventi WHERE stato_moderazione = 'approvato'",
        []
      );
      expect(result).toEqual([{ totale: 2 }]);
    });

    it("senza COUNT(*) ritorna array di 2 eventi approvati", () => {
      const result = getMockDataForQuery(
        "SELECT * FROM eventi WHERE stato_moderazione = 'approvato' ORDER BY data_inizio",
        []
      );
      expect(result).toHaveLength(2);
      expect(result[0]?.id).toBe(1);
      expect(result[0]?.titolo).toContain("Serata osservativa");
      expect(result[0]?.categoria).toBe("osservazione");
      expect(result[1]?.id).toBe(2);
      expect(result[1]?.categoria).toBe("conferenza");
    });
  });

  describe("from log_moderazione", () => {
    it("ritorna array con una voce di log di approvazione", () => {
      const result = getMockDataForQuery(
        "SELECT * FROM log_moderazione WHERE id_moderatore = ? ORDER BY creato_il DESC",
        [999]
      );
      expect(result).toHaveLength(1);
      expect(result[0]?.id_moderatore).toBe(999);
      expect(result[0]?.azione).toBe("account_approvato");
      expect(result[0]?.nota).toContain("Account verificato");
    });
  });

  describe("query sconosciuta", () => {
    it("ritorna array vuoto per query non riconosciuta", () => {
      const result = getMockDataForQuery(
        "SELECT * FROM tabella_inesistente",
        []
      );
      expect(result).toEqual([]);
    });

    it("ritorna array vuoto per query vuota", () => {
      const result = getMockDataForQuery("", []);
      expect(result).toEqual([]);
    });
  });
});
