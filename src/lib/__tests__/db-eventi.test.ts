/*
  Test unitari per src/lib/db/eventi.ts
  Copre: inserisciEvento, trovaEventoPerId, trovaEventiApprovatiPerMese,
  aggiornaStatoEventoAtomico, aggiornaEvento, contaEventiPerStato.
*/

import { describe, it, expect } from "vitest";
import {
  inserisciEvento,
  trovaEventoPerId,
  trovaEventiApprovatiPerMese,
  trovaEventiApprovatiFuturi,
  trovaEventiInAttesa,
  aggiornaStatoEventoAtomico,
  aggiornaEvento,
  contaEventiPerStato,
} from "@/lib/db/eventi";
import { creaD1Mock, type RigheMock } from "@/__tests__/helpers";
import type { Evento, EventoConGruppo, NuovoEvento } from "@/types";

function creaEvento(overrides: Partial<Evento> = {}): Record<string, unknown> {
  return {
    id: 1,
    titolo: "Evento Test",
    descrizione: "Descrizione",
    data_inizio: "2026-01-15T20:00:00Z",
    data_fine: null,
    luogo: "Pescara",
    categoria: "osservazione",
    id_gruppo_organizzatore: 1,
    id_creatore: 1,
    stato_moderazione: "approvato",
    creato_il: "2026-01-01T00:00:00Z",
    aggiornato_il: "2026-01-01T00:00:00Z",
    ...overrides,
  } as unknown as Record<string, unknown>;
}

function creaEventoConGruppo(
  overrides: Partial<EventoConGruppo> = {}
): Record<string, unknown> {
  return {
    ...creaEvento(),
    nome_gruppo: "Gruppo",
    ...overrides,
  } as unknown as Record<string, unknown>;
}

function creaNuovoEvento(overrides: Partial<NuovoEvento> = {}): NuovoEvento {
  return {
    titolo: "Titolo",
    descrizione: "Descrizione",
    data_inizio: "2026-01-15T20:00:00Z",
    luogo: "Pescara",
    categoria: "osservazione",
    id_creatore: 1,
    ...overrides,
  };
}

describe("db/eventi", () => {
  describe("inserisciEvento", () => {
    it("ritorna l'ID generato", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
      });
      const id = await inserisciEvento(db, creaNuovoEvento());
      expect(id).toBe(42);
    });

    it("con last_row_id = 0 lancia errore", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0, last_row_id: 0 } },
      });
      await expect(inserisciEvento(db, creaNuovoEvento())).rejects.toThrow(
        "Inserimento evento fallito: nessun ID generato"
      );
    });

    it("con data_fine null passa null come parametro", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });
      // Costruiamo un NuovoEvento senza data_fine e id_gruppo_organizzatore
      const dati: NuovoEvento = {
        titolo: "Titolo",
        descrizione: "Descrizione",
        data_inizio: "2026-01-15T20:00:00Z",
        luogo: "Pescara",
        categoria: "osservazione",
        id_creatore: 1,
      };
      await inserisciEvento(db, dati);
      const params = queryLog[0]!.params;
      // data_fine e id_gruppo_organizzatore devono essere null
      expect(params).toContain(null);
    });

    it("passa tutti i parametri alla query", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });
      await inserisciEvento(
        db,
        creaNuovoEvento({
          titolo: "T",
          descrizione: "D",
          data_inizio: "2026-01-01",
          data_fine: "2026-01-02",
          luogo: "L",
          categoria: "corso",
          id_gruppo_organizzatore: 5,
          id_creatore: 7,
        })
      );
      expect(queryLog[0]!.params).toEqual([
        "T",
        "D",
        "2026-01-01",
        "2026-01-02",
        "L",
        "corso",
        5,
        7,
      ]);
    });
  });

  describe("trovaEventoPerId", () => {
    it("ritorna l'evento quando trovato", async () => {
      const evento = creaEvento({ id: 5 });
      const db = creaD1Mock({ defaultFirst: evento });
      const result = await trovaEventoPerId(db, 5);
      expect(result).toEqual(evento);
    });

    it("ritorna null quando non trovato", async () => {
      const db = creaD1Mock({ defaultFirst: null });
      const result = await trovaEventoPerId(db, 999);
      expect(result).toBeNull();
    });
  });

  describe("trovaEventiApprovatiPerMese", () => {
    it("ritorna gli eventi del mese", async () => {
      const eventi: RigheMock = [creaEventoConGruppo({ id: 1 })];
      const db = creaD1Mock({ defaultAll: eventi });
      const result = await trovaEventiApprovatiPerMese(db, 2026, 1);
      expect(result).toHaveLength(1);
    });

    it("passa inizio mese e primo giorno del mese successivo come parametri (gennaio)", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaEventiApprovatiPerMese(db, 2026, 1);
      expect(queryLog[0]!.params).toEqual(["2026-01-01", "2026-02-01"]);
    });

    it("passa inizio mese e primo giorno del mese successivo come parametri (dicembre, roll anno)", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaEventiApprovatiPerMese(db, 2026, 12);
      expect(queryLog[0]!.params).toEqual(["2026-12-01", "2027-01-01"]);
    });

    it("pad mese con zero per mesi < 10", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaEventiApprovatiPerMese(db, 2026, 3);
      expect(queryLog[0]!.params).toEqual(["2026-03-01", "2026-04-01"]);
    });

    it("usa bound esclusivo sul fine mese per gestire eventi del giorno 31", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaEventiApprovatiPerMese(db, 2026, 3);
      const sql = queryLog[0]!.sql.toLowerCase();
      expect(sql).toContain("data_inizio >= ?");
      expect(sql).toContain("data_inizio < ?");
      expect(sql).not.toContain("data_inizio <= ?");
    });

    it("ritorna array vuoto se nessun evento", async () => {
      const db = creaD1Mock({ defaultAll: [] });
      const result = await trovaEventiApprovatiPerMese(db, 2026, 1);
      expect(result).toEqual([]);
    });
  });

  describe("trovaEventiApprovatiFuturi", () => {
    it("ritorna gli eventi futuri", async () => {
      const eventi: RigheMock = [creaEventoConGruppo({ id: 1 })];
      const db = creaD1Mock({ defaultAll: eventi });
      const result = await trovaEventiApprovatiFuturi(db, "2026-01-01");
      expect(result).toHaveLength(1);
    });

    it("passa data e limite come parametri", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaEventiApprovatiFuturi(db, "2026-01-01", 8);
      expect(queryLog[0]!.params).toEqual(["2026-01-01", 8]);
    });

    it("usa limite default 4", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaEventiApprovatiFuturi(db, "2026-01-01");
      expect(queryLog[0]!.params).toEqual(["2026-01-01", 4]);
    });
  });

  describe("trovaEventiInAttesa", () => {
    it("senza filtro ritorna tutti gli eventi in attesa", async () => {
      const eventi: RigheMock = [creaEventoConGruppo({ id: 1, stato_moderazione: "in_attesa" })];
      const db = creaD1Mock({ defaultAll: eventi });
      const result = await trovaEventiInAttesa(db);
      expect(result).toHaveLength(1);
    });

    it("con filtro gruppo passa il parametro", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaEventiInAttesa(db, 7);
      expect(queryLog).toHaveLength(1);
      expect(queryLog[0]!.params).toEqual([7]);
    });

    it("senza filtro gruppo non passa parametri", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaEventiInAttesa(db);
      expect(queryLog).toHaveLength(1);
      expect(queryLog[0]!.params).toEqual([]);
    });

    it("con filtro 0 (undefined deve distinguere)", async () => {
      // idGruppoFiltro = 0 è diverso da undefined
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({ defaultAll: [], queryLog });
      await trovaEventiInAttesa(db, 0);
      // 0 è un numero valido, deve passare per il ramo con filtro
      expect(queryLog[0]!.params).toEqual([0]);
    });
  });


  describe("aggiornaStatoEventoAtomico", () => {
    it("ritorna true quando changes = 1", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
      });
      const result = await aggiornaStatoEventoAtomico(db, 1, "approvato");
      expect(result).toBe(true);
    });

    it("ritorna false quando changes = 0", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
      });
      const result = await aggiornaStatoEventoAtomico(db, 1, "rifiutato");
      expect(result).toBe(false);
    });

    it("ritorna false quando changes è undefined", async () => {
      const db = creaD1Mock({
        defaultRun: {
          success: true,
          meta: { changes: undefined as unknown as number },
        },
      });
      const result = await aggiornaStatoEventoAtomico(db, 1, "approvato");
      expect(result).toBe(false);
    });

    it("passa stato e id come parametri", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaStatoEventoAtomico(db, 42, "approvato");
      expect(queryLog[0]!.params).toEqual(["approvato", 42]);
    });

    it("include WHERE stato_moderazione = 'in_attesa'", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaStatoEventoAtomico(db, 1, "approvato");
      expect(queryLog[0]!.sql).toContain("stato_moderazione = 'in_attesa'");
    });
  });

  describe("aggiornaEvento", () => {
    it("con oggetto vuoto non fa nulla (early return)", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
        queryLog,
      });
      await aggiornaEvento(db, 1, {});
      expect(queryLog).toHaveLength(0);
    });

    it("aggiorna solo il titolo", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaEvento(db, 1, { titolo: "Nuovo" });
      expect(queryLog[0]!.sql).toContain("titolo = ?");
      expect(queryLog[0]!.params).toContain("Nuovo");
    });

    it("aggiorna data_fine con null", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaEvento(db, 1, { data_fine: null });
      expect(queryLog[0]!.sql).toContain("data_fine = ?");
      expect(queryLog[0]!.params).toContain(null);
    });

    it("aggiorna id_gruppo_organizzatore con null", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaEvento(db, 1, { id_gruppo_organizzatore: null });
      expect(queryLog[0]!.sql).toContain("id_gruppo_organizzatore = ?");
      expect(queryLog[0]!.params).toContain(null);
    });

    it("aggiorna tutti i campi insieme", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaEvento(db, 1, {
        titolo: "T",
        descrizione: "D",
        data_inizio: "2026-01-01",
        data_fine: "2026-01-02",
        luogo: "L",
        categoria: "corso",
        id_gruppo_organizzatore: 5,
        stato_moderazione: "approvato",
      });
      const sql = queryLog[0]!.sql;
      expect(sql).toContain("titolo = ?");
      expect(sql).toContain("descrizione = ?");
      expect(sql).toContain("data_inizio = ?");
      expect(sql).toContain("data_fine = ?");
      expect(sql).toContain("luogo = ?");
      expect(sql).toContain("categoria = ?");
      expect(sql).toContain("id_gruppo_organizzatore = ?");
      expect(sql).toContain("stato_moderazione = ?");
      expect(sql).toContain("aggiornato_il = datetime('now')");
    });
  });

  describe("contaEventiPerStato", () => {
    it("ritorna record con tutte le chiavi StatoModerazione", async () => {
      const righe: RigheMock = [
        { stato_moderazione: "in_attesa", conteggio: 3 },
        { stato_moderazione: "approvato", conteggio: 10 },
        { stato_moderazione: "rifiutato", conteggio: 2 },
      ];
      const db = creaD1Mock({ defaultAll: righe });
      const result = await contaEventiPerStato(db);
      expect(result.in_attesa).toBe(3);
      expect(result.approvato).toBe(10);
      expect(result.rifiutato).toBe(2);
    });

    it("ritorna tutti zeri se nessun evento", async () => {
      const db = creaD1Mock({ defaultAll: [] });
      const result = await contaEventiPerStato(db);
      expect(result.in_attesa).toBe(0);
      expect(result.approvato).toBe(0);
      expect(result.rifiutato).toBe(0);
    });
  });
});
