/*
  Test unitari per src/lib/db/gruppi.ts
  Copre: inserisciGruppo, trovaPerId, trovaGruppiApprovati, trovaGruppiPerStato,
  aggiornaGruppo, approvaGruppoAtomico, rifiutaGruppoAtomico, contaGruppiPerStato.
*/

import { describe, it, expect } from "vitest";
import {
  inserisciGruppo,
  trovaPerId,
  trovaGruppiApprovati,
  trovaGruppiPerStato,
  aggiornaGruppo,
  approvaGruppoAtomico,
  rifiutaGruppoAtomico,
  contaGruppiPerStato,
} from "@/lib/db/gruppi";
import { creaD1Mock, type RigheMock } from "@/__tests__/helpers";
import type { Gruppo, NuovoGruppo } from "@/types";

function creaGruppoMock(overrides: Partial<Gruppo> = {}): Record<string, unknown> {
  return {
    id: 1,
    nome: "Gruppo Test",
    tipo: "associazione",
    anno_fondazione: 2000,
    comune: "Pescara",
    provincia: "PE",
    indirizzo: null,
    sito_web: null,
    email: "test@example.it",
    telefono: null,
    social_json: null,
    descrizione: "Descrizione",
    logo_chiave_r2: null,
    stato: "approvato",
    data_iscrizione: "2026-01-01T00:00:00Z",
    aggiornato_il: "2026-01-01T00:00:00Z",
    ...overrides,
  } as unknown as Record<string, unknown>;
}

function creaNuovoGruppo(overrides: Partial<NuovoGruppo> = {}): NuovoGruppo {
  return {
    nome: "Nuovo Gruppo",
    tipo: "associazione",
    anno_fondazione: 2020,
    comune: "Pescara",
    provincia: "PE",
    email: "nuovo@example.it",
    ...overrides,
  };
}

describe("db/gruppi", () => {
  describe("inserisciGruppo", () => {
    it("con dati validi ritorna l'ID generato", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
      });

      const id = await inserisciGruppo(db, creaNuovoGruppo());
      expect(id).toBe(42);
    });

    it("con last_row_id = 0 lancia errore", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0, last_row_id: 0 } },
      });

      await expect(inserisciGruppo(db, creaNuovoGruppo())).rejects.toThrow(
        "Inserimento gruppo fallito: nessun ID generato"
      );
    });

    it("passa i campi opzionali come null quando mancanti", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });

      // Costruiamo un NuovoGruppo senza i campi opzionali
      const datiMinimal: NuovoGruppo = {
        nome: "Nuovo Gruppo",
        tipo: "associazione",
        comune: "Pescara",
        provincia: "PE",
        email: "nuovo@example.it",
      };
      await inserisciGruppo(db, datiMinimal);

      expect(queryLog).toHaveLength(1);
      const params = queryLog[0]!.params;
      // Dovrebbe aver messo null per i campi opzionali mancanti
      expect(params).toContain(null);
    });
  });

  describe("trovaPerId", () => {
    it("ritorna il gruppo quando trovato", async () => {
      const gruppo = creaGruppoMock({ id: 5 });
      const db = creaD1Mock({
        defaultFirst: gruppo,
      });

      const result = await trovaPerId(db, 5);
      expect(result).toEqual(gruppo);
    });

    it("ritorna null quando non trovato", async () => {
      const db = creaD1Mock({ defaultFirst: null });

      const result = await trovaPerId(db, 999);
      expect(result).toBeNull();
    });
  });

  describe("trovaGruppiApprovati", () => {
    it("senza filtri ritorna tutti i gruppi approvati", async () => {
      const gruppi: RigheMock = [
        creaGruppoMock({ id: 1, nome: "A" }),
        creaGruppoMock({ id: 2, nome: "B" }),
      ];
      const db = creaD1Mock({ defaultAll: gruppi });

      const result = await trovaGruppiApprovati(db);
      expect(result).toHaveLength(2);
      expect(result[0]!.nome).toBe("A");
    });

    it("con filtro provincia passa il parametro alla query", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultAll: [],
        queryLog,
      });

      await trovaGruppiApprovati(db, { provincia: "PE" });
      expect(queryLog).toHaveLength(1);
      expect(queryLog[0]!.params).toContain("PE");
    });

    it("con filtro tipo passa il parametro alla query", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultAll: [],
        queryLog,
      });

      await trovaGruppiApprovati(db, { tipo: "osservatorio" });
      expect(queryLog).toHaveLength(1);
      expect(queryLog[0]!.params).toContain("osservatorio");
    });

    it("con entrambi i filtri passa entrambi i parametri", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultAll: [],
        queryLog,
      });

      await trovaGruppiApprovati(db, {
        provincia: "PE",
        tipo: "osservatorio",
      });
      expect(queryLog[0]!.params).toContain("PE");
      expect(queryLog[0]!.params).toContain("osservatorio");
    });

    it("ritorna array vuoto se nessun gruppo trovato", async () => {
      const db = creaD1Mock({ defaultAll: [] });
      const result = await trovaGruppiApprovati(db);
      expect(result).toEqual([]);
    });
  });

  describe("trovaGruppiPerStato", () => {
    it("ritorna i gruppi filtrati per stato", async () => {
      const gruppi: RigheMock = [
        creaGruppoMock({ id: 1, stato: "in_attesa" }),
      ];
      const db = creaD1Mock({ defaultAll: gruppi });

      const result = await trovaGruppiPerStato(db, "in_attesa");
      expect(result).toHaveLength(1);
    });

    it("passa lo stato come parametro", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });

      await trovaGruppiPerStato(db, "approvato");
      expect(queryLog[0]!.params).toContain("approvato");
    });
  });

  describe("aggiornaGruppo", () => {
    it("con oggetto vuoto non fa nulla (early return)", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
        queryLog,
      });

      await aggiornaGruppo(db, 1, {});
      expect(queryLog).toHaveLength(0);
    });

    it("aggiorna solo il nome", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });

      await aggiornaGruppo(db, 1, { nome: "Nuovo Nome" });
      expect(queryLog).toHaveLength(1);
      expect(queryLog[0]!.sql).toContain("nome = ?");
      expect(queryLog[0]!.params).toContain("Nuovo Nome");
    });

    it("aggiorna solo i campi specificati", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });

      await aggiornaGruppo(db, 1, {
        stato: "approvato",
        email: "nuovo@example.it",
      });
      expect(queryLog[0]!.sql).toContain("stato = ?");
      expect(queryLog[0]!.sql).toContain("email = ?");
      expect(queryLog[0]!.params).toContain("approvato");
      expect(queryLog[0]!.params).toContain("nuovo@example.it");
    });

    it("aggiorna tutti i campi quando tutti sono specificati", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });

      await aggiornaGruppo(db, 1, {
        nome: "Nome",
        tipo: "osservatorio",
        anno_fondazione: 1999,
        comune: "Comune",
        provincia: "PR",
        indirizzo: "Indirizzo",
        sito_web: "https://sito.it",
        email: "email@es.it",
        telefono: "123",
        social_json: "{}",
        descrizione: "Desc",
        logo_chiave_r2: "loghi/2026/01/x.png",
        stato: "approvato",
      });

      const sql = queryLog[0]!.sql;
      expect(sql).toContain("nome = ?");
      expect(sql).toContain("tipo = ?");
      expect(sql).toContain("anno_fondazione = ?");
      expect(sql).toContain("comune = ?");
      expect(sql).toContain("provincia = ?");
      expect(sql).toContain("indirizzo = ?");
      expect(sql).toContain("sito_web = ?");
      expect(sql).toContain("email = ?");
      expect(sql).toContain("telefono = ?");
      expect(sql).toContain("social_json = ?");
      expect(sql).toContain("descrizione = ?");
      expect(sql).toContain("logo_chiave_r2 = ?");
      expect(sql).toContain("stato = ?");
      expect(sql).toContain("aggiornato_il = datetime('now')");
    });

    it("passa null per campi nullable impostati a null", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });

      await aggiornaGruppo(db, 1, {
        anno_fondazione: null,
        indirizzo: null,
        sito_web: null,
        telefono: null,
        social_json: null,
        descrizione: null,
        logo_chiave_r2: null,
      });
      const params = queryLog[0]!.params;
      // Tutti i campi nullable devono essere null
      expect(params.filter((p) => p === null).length).toBeGreaterThanOrEqual(7);
    });

    it("aggiunge sempre aggiornato_il e id ai parametri", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });

      await aggiornaGruppo(db, 42, { nome: "X" });
      const params = queryLog[0]!.params;
      // L'ultimo parametro deve essere l'id
      expect(params[params.length - 1]).toBe(42);
      expect(queryLog[0]!.sql).toContain("WHERE id = ?");
    });
  });

  describe("approvaGruppoAtomico", () => {
    it("ritorna true quando changes = 1", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
      });
      const result = await approvaGruppoAtomico(db, 1);
      expect(result).toBe(true);
    });

    it("ritorna false quando changes = 0 (già moderato)", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
      });
      const result = await approvaGruppoAtomico(db, 1);
      expect(result).toBe(false);
    });

    it("ritorna false quando changes è undefined", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: undefined as unknown as number } },
      });
      const result = await approvaGruppoAtomico(db, 1);
      expect(result).toBe(false);
    });
  });

  describe("rifiutaGruppoAtomico", () => {
    it("ritorna true quando changes = 1", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
      });
      const result = await rifiutaGruppoAtomico(db, 1);
      expect(result).toBe(true);
    });

    it("ritorna false quando changes = 0", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
      });
      const result = await rifiutaGruppoAtomico(db, 1);
      expect(result).toBe(false);
    });

    it("ritorna false quando changes è undefined", async () => {
      const db = creaD1Mock({
        defaultRun: {
          success: true,
          meta: { changes: undefined as unknown as number },
        },
      });
      const result = await rifiutaGruppoAtomico(db, 1);
      expect(result).toBe(false);
    });
  });

  describe("contaGruppiPerStato", () => {
    it("ritorna record con tutte le chiavi StatoGruppo", async () => {
      const righe: RigheMock = [
        { stato: "in_attesa", conteggio: 3 },
        { stato: "approvato", conteggio: 10 },
        { stato: "rifiutato", conteggio: 2 },
      ];
      const db = creaD1Mock({ defaultAll: righe });

      const result = await contaGruppiPerStato(db);
      expect(result.in_attesa).toBe(3);
      expect(result.approvato).toBe(10);
      expect(result.rifiutato).toBe(2);
      expect(result.sospeso).toBe(0);
    });

    it("ritorna tutti zeri se nessun gruppo", async () => {
      const db = creaD1Mock({ defaultAll: [] });
      const result = await contaGruppiPerStato(db);
      expect(result.in_attesa).toBe(0);
      expect(result.approvato).toBe(0);
      expect(result.sospeso).toBe(0);
      expect(result.rifiutato).toBe(0);
    });
  });
});
