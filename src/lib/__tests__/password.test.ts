/*
  Test unitari per src/lib/auth/password.ts
  Copre: hashPassword, verificaPassword.
*/

import { describe, it, expect } from "vitest";
import { hashPassword, verificaPassword } from "@/lib/auth/password";

describe("password", () => {
  describe("hashPassword", () => {
    it("produce una stringa con prefisso $argon2id$", async () => {
      const hash = await hashPassword("PasswordSicura123!");
      expect(hash).toMatch(/^\$argon2id\$/);
    });

    it("restituisce una stringa non vuota di lunghezza ragionevole", async () => {
      const hash = await hashPassword("PasswordSicura123!");
      expect(typeof hash).toBe("string");
      expect(hash.length).toBeGreaterThan(50);
    });

    it("due hash della stessa password sono diversi (salt random)", async () => {
      const h1 = await hashPassword("StessaPassword!");
      const h2 = await hashPassword("StessaPassword!");
      expect(h1).not.toBe(h2);
    });
  });

  describe("verificaPassword", () => {
    it("ritorna true per password corretta", async () => {
      const password = "PasswordCorretta123!";
      const hash = await hashPassword(password);
      const risultato = await verificaPassword(password, hash);
      expect(risultato).toBe(true);
    });

    it("ritorna false per password errata", async () => {
      const hash = await hashPassword("PasswordOriginale!");
      const risultato = await verificaPassword("PasswordSbagliata!", hash);
      expect(risultato).toBe(false);
    });

    it("ritorna false per hash malformato senza lanciare eccezioni", async () => {
      const risultato = await verificaPassword("Password", "hash-completamente-malformato");
      expect(risultato).toBe(false);
    });

    it("ritorna false per hash vuoto", async () => {
      const risultato = await verificaPassword("Password", "");
      expect(risultato).toBe(false);
    });

    it("ritorna false per hash con prefisso sbagliato", async () => {
      const risultato = await verificaPassword(
        "Password",
        "$argon2i$v=19$m=65536,t=3,p=1$YWJj$ZGVm"
      );
      expect(risultato).toBe(false);
    });
  });
});
