/*
  Test unitari per src/lib/db/account.ts
  Copre: inserisciAccount, trovaAccountPerId, trovaAccountPerEmail,
  trovaAccountPubblicoPerId, trovaTuttiGliAccount, aggiornaAccount,
  aggiornaPassword, contaAccountPerRuolo.
*/

import { describe, it, expect } from "vitest";
import {
  inserisciAccount,
  trovaAccountPerId,
  trovaAccountPerEmail,
  trovaAccountPubblicoPerId,
  trovaTuttiGliAccount,
  aggiornaAccount,
  aggiornaPassword,
  contaAccountPerRuolo,
} from "@/lib/db/account";
import { creaD1Mock, type RigheMock } from "@/__tests__/helpers";
import type { Account, AccountPubblico, NuovoAccount } from "@/types";

function creaAccount(overrides: Partial<Account> = {}): Record<string, unknown> {
  return {
    id: 1,
    nome: "Mario",
    cognome: "Rossi",
    email: "mario@example.it",
    hash_password: "$argon2id$hash",
    ruolo: "moderatore_gruppo",
    id_gruppo: 1,
    stato: "attivo",
    creato_il: "2026-01-01T00:00:00Z",
    aggiornato_il: "2026-01-01T00:00:00Z",
    ...overrides,
  } as unknown as Record<string, unknown>;
}

function creaAccountPubblico(overrides: Partial<AccountPubblico> = {}): Record<string, unknown> {
  return {
    id: 1,
    nome: "Mario",
    cognome: "Rossi",
    email: "mario@example.it",
    ruolo: "moderatore_gruppo",
    id_gruppo: 1,
    stato: "attivo",
    creato_il: "2026-01-01T00:00:00Z",
    aggiornato_il: "2026-01-01T00:00:00Z",
    ...overrides,
  } as unknown as Record<string, unknown>;
}

function creaNuovoAccount(overrides: Partial<NuovoAccount> = {}): NuovoAccount {
  return {
    nome: "Mario",
    cognome: "Rossi",
    email: "mario@example.it",
    hash_password: "hash123",
    ruolo: "moderatore_gruppo",
    id_gruppo: 1,
    ...overrides,
  };
}

describe("db/account", () => {
  describe("inserisciAccount", () => {
    it("con id_gruppo non null ritorna l'ID generato", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 42 } },
      });
      const id = await inserisciAccount(db, creaNuovoAccount({ id_gruppo: 5 }));
      expect(id).toBe(42);
    });

    it("con id_gruppo null ritorna l'ID generato", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 7 } },
        queryLog,
      });
      // Costruiamo un NuovoAccount senza id_gruppo (campo opzionale)
      const dati: NuovoAccount = {
        nome: "Mario",
        cognome: "Rossi",
        email: "mario@example.it",
        hash_password: "hash123",
        ruolo: "moderatore_gruppo",
      };
      const id = await inserisciAccount(db, dati);
      expect(id).toBe(7);
      // L'ultimo parametro (id_gruppo) deve essere null
      const params = queryLog[0]!.params;
      expect(params[params.length - 1]).toBeNull();
    });

    it("con id_gruppo undefined lo passa come null", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1, last_row_id: 1 } },
        queryLog,
      });
      // Costruiamo un NuovoAccount senza id_gruppo
      const dati: NuovoAccount = {
        nome: "Mario",
        cognome: "Rossi",
        email: "mario@example.it",
        hash_password: "hash",
        ruolo: "moderatore_gruppo",
      };
      await inserisciAccount(db, dati);
      const params = queryLog[0]!.params;
      expect(params[params.length - 1]).toBeNull();
    });

    it("con last_row_id = 0 lancia errore", async () => {
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0, last_row_id: 0 } },
      });
      await expect(inserisciAccount(db, creaNuovoAccount())).rejects.toThrow(
        "Inserimento account fallito: nessun ID generato"
      );
    });
  });

  describe("trovaAccountPerId", () => {
    it("ritorna l'account quando trovato", async () => {
      const account = creaAccount({ id: 5 });
      const db = creaD1Mock({ defaultFirst: account });
      const result = await trovaAccountPerId(db, 5);
      expect(result).toEqual(account);
    });

    it("ritorna null quando non trovato", async () => {
      const db = creaD1Mock({ defaultFirst: null });
      const result = await trovaAccountPerId(db, 999);
      expect(result).toBeNull();
    });

    it("include l'hash_password nel risultato", async () => {
      const account = creaAccount({ hash_password: "$argon2id$secret" });
      const db = creaD1Mock({ defaultFirst: account });
      const result = await trovaAccountPerId(db, 1);
      expect(result?.hash_password).toBe("$argon2id$secret");
    });
  });

  describe("trovaAccountPerEmail", () => {
    it("ritorna l'account quando trovato", async () => {
      const account = creaAccount({ email: "test@example.it" });
      const db = creaD1Mock({ defaultFirst: account });
      const result = await trovaAccountPerEmail(db, "test@example.it");
      expect(result).toEqual(account);
    });

    it("ritorna null quando non trovato", async () => {
      const db = creaD1Mock({ defaultFirst: null });
      const result = await trovaAccountPerEmail(db, "missing@example.it");
      expect(result).toBeNull();
    });
  });

  describe("trovaAccountPubblicoPerId", () => {
    it("ritorna l'account pubblico senza hash_password", async () => {
      const accountPubblico = creaAccountPubblico({ id: 3 });
      const db = creaD1Mock({ defaultFirst: accountPubblico });
      const result = await trovaAccountPubblicoPerId(db, 3);
      expect(result).toEqual(accountPubblico);
      expect(result).not.toHaveProperty("hash_password");
    });

    it("ritorna null quando non trovato", async () => {
      const db = creaD1Mock({ defaultFirst: null });
      const result = await trovaAccountPubblicoPerId(db, 999);
      expect(result).toBeNull();
    });

    it("usa SELECT senza hash_password", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultFirst: creaAccountPubblico(),
        queryLog,
      });
      await trovaAccountPubblicoPerId(db, 1);
      expect(queryLog[0]!.sql).not.toContain("hash_password");
    });
  });

  describe("trovaTuttiGliAccount", () => {
    it("ritorna tutti gli account pubblici con totale", async () => {
      const accounts: RigheMock = [
        creaAccountPubblico({ id: 1 }),
        creaAccountPubblico({ id: 2 }),
      ];
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*) as totale", risultato: [{ totale: 2 }] },
          { pattern: "select id, nome, cognome", risultato: accounts },
        ],
      });
      const result = await trovaTuttiGliAccount(db);
      expect(result.account).toHaveLength(2);
      expect(result.totale).toBe(2);
    });

    it("non include hash_password nella query SELECT", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*) as totale", risultato: [{ totale: 0 }] },
          { pattern: "select id, nome, cognome", risultato: [] },
        ],
        queryLog,
      });
      await trovaTuttiGliAccount(db);
      // Cerca la query SELECT (non COUNT) e verifica che non includa hash_password
      const selectQuery = queryLog.find((q) => q.sql.includes("FROM account") && !q.sql.includes("COUNT"));
      expect(selectQuery).toBeDefined();
      expect(selectQuery!.sql).not.toContain("hash_password");
    });

    it("ritorna array vuoto se nessun account", async () => {
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*) as totale", risultato: [{ totale: 0 }] },
          { pattern: "select id, nome, cognome", risultato: [] },
        ],
      });
      const result = await trovaTuttiGliAccount(db);
      expect(result.account).toEqual([]);
      expect(result.totale).toBe(0);
    });

    it("applica paginazione con LIMIT e OFFSET", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*) as totale", risultato: [{ totale: 100 }] },
          { pattern: "select id, nome, cognome", risultato: [] },
        ],
        queryLog,
      });
      await trovaTuttiGliAccount(db, { pagina: 2, perPagina: 10 });
      const selectQuery = queryLog.find((q) => q.sql.includes("LIMIT"));
      expect(selectQuery).toBeDefined();
      // OFFSET = (2 - 1) * 10 = 10
      expect(selectQuery!.params).toContain(10); // perPagina
      expect(selectQuery!.params).toContain(10); // offset
    });

    it("applica filtro ricerca quando fornito", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        rispostePerPattern: [
          { pattern: "count(*) as totale", risultato: [{ totale: 1 }] },
          { pattern: "select id, nome, cognome", risultato: [] },
        ],
        queryLog,
      });
      await trovaTuttiGliAccount(db, { ricerca: "mario" });
      const selectQuery = queryLog.find((q) => q.sql.includes("LIKE"));
      expect(selectQuery).toBeDefined();
      expect(selectQuery!.sql).toContain("LOWER(email) LIKE");
    });
  });

  describe("aggiornaAccount", () => {
    it("con oggetto vuoto non fa nulla (early return)", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 0 } },
        queryLog,
      });
      await aggiornaAccount(db, 1, {});
      expect(queryLog).toHaveLength(0);
    });

    it("aggiorna solo il ruolo", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaAccount(db, 1, { ruolo: "super_admin" });
      expect(queryLog[0]!.sql).toContain("ruolo = ?");
      expect(queryLog[0]!.params).toContain("super_admin");
    });

    it("aggiorna stato", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaAccount(db, 1, { stato: "disattivato" });
      expect(queryLog[0]!.sql).toContain("stato = ?");
      expect(queryLog[0]!.params).toContain("disattivato");
    });

    it("aggiorna id_gruppo con valore null", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaAccount(db, 1, { id_gruppo: null });
      expect(queryLog[0]!.sql).toContain("id_gruppo = ?");
      expect(queryLog[0]!.params).toContain(null);
    });

    it("aggiorna id_gruppo con valore numerico", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaAccount(db, 1, { id_gruppo: 5 });
      expect(queryLog[0]!.params).toContain(5);
    });

    it("aggiorna tutti i campi insieme", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaAccount(db, 1, {
        ruolo: "referente_principale",
        id_gruppo: 3,
        stato: "attivo",
      });
      const sql = queryLog[0]!.sql;
      expect(sql).toContain("ruolo = ?");
      expect(sql).toContain("id_gruppo = ?");
      expect(sql).toContain("stato = ?");
      expect(sql).toContain("aggiornato_il = datetime('now')");
    });
  });

  describe("aggiornaPassword", () => {
    it("esegue UPDATE con hash e id", async () => {
      const queryLog: { sql: string; params: unknown[] }[] = [];
      const db = creaD1Mock({
        defaultRun: { success: true, meta: { changes: 1 } },
        queryLog,
      });
      await aggiornaPassword(db, 42, "nuovoHash");
      expect(queryLog[0]!.sql).toContain("UPDATE account");
      expect(queryLog[0]!.sql).toContain("hash_password = ?");
      expect(queryLog[0]!.params).toContain("nuovoHash");
      expect(queryLog[0]!.params).toContain(42);
    });
  });

  describe("contaAccountPerRuolo", () => {
    it("ritorna record con tutte le chiavi RuoloAccount", async () => {
      const righe: RigheMock = [
        { ruolo: "super_admin", conteggio: 1 },
        { ruolo: "referente_principale", conteggio: 3 },
        { ruolo: "moderatore_gruppo", conteggio: 10 },
      ];
      const db = creaD1Mock({ defaultAll: righe });
      const result = await contaAccountPerRuolo(db);
      expect(result.super_admin).toBe(1);
      expect(result.referente_principale).toBe(3);
      expect(result.moderatore_gruppo).toBe(10);
    });

    it("ritorna tutti zeri se nessun account", async () => {
      const db = creaD1Mock({ defaultAll: [] });
      const result = await contaAccountPerRuolo(db);
      expect(result.super_admin).toBe(0);
      expect(result.referente_principale).toBe(0);
      expect(result.moderatore_gruppo).toBe(0);
    });
  });
});
