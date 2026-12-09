/*
  Test unitari per src/lib/auth/password-casuale.ts
  Copre: generaPasswordCasuale.
*/

import { describe, it, expect, vi, afterEach } from "vitest";
import { generaPasswordCasuale } from "@/lib/auth/password-casuale";

const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const CARATTERI_SPECIALI = "!@#$%^&*";

function isCarattereAmmesso(c: string): boolean {
  return ALFABETO.includes(c) || CARATTERI_SPECIALI.includes(c);
}

describe("password-casuale", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("generaPasswordCasuale", () => {
    it("genera una password di lunghezza default 16", () => {
      const pwd = generaPasswordCasuale();
      expect(pwd.length).toBe(16);
    });

    it("genera una password di lunghezza custom 32", () => {
      const pwd = generaPasswordCasuale(32);
      expect(pwd.length).toBe(32);
    });

    it("genera una password di lunghezza custom 8", () => {
      const pwd = generaPasswordCasuale(8);
      expect(pwd.length).toBe(8);
    });

    it("contiene solo caratteri dell'alfabeto ammesso o speciali", () => {
      const pwd = generaPasswordCasuale(50);
      for (const c of pwd) {
        expect(isCarattereAmmesso(c)).toBe(true);
      }
    });

    it("non contiene caratteri ambigui (0, O, l, 1, I)", () => {
      const pwd = generaPasswordCasuale(100);
      expect(pwd).not.toMatch(/[0Ol1I]/);
    });

    it("due chiamate successive producono password diverse", () => {
      const p1 = generaPasswordCasuale();
      const p2 = generaPasswordCasuale();
      expect(p1).not.toBe(p2);
    });

    it("lunghezza 1 viene forzata a 4 minimo", () => {
      const pwd = generaPasswordCasuale(1);
      expect(pwd.length).toBe(4);
      expect(pwd.length).toBeGreaterThanOrEqual(4);
    });

    it("lunghezza 2 viene forzata a 4 minimo", () => {
      const pwd = generaPasswordCasuale(2);
      expect(pwd.length).toBe(4);
    });

    it("se i byte sono tutti fuori range, rigenera ricorsivamente", () => {
      // Mocka crypto.getRandomValues: prima chiamata tutti 255 (rigettati),
      // seconda chiamata valori misti che coprono le tre classi richieste.
      let callCount = 0;
      vi.spyOn(crypto, "getRandomValues").mockImplementation(
        <T extends ArrayBufferView>(arr: T): T => {
          callCount++;
          const u8 = new Uint8Array(
            arr.buffer,
            arr.byteOffset,
            arr.byteLength
          );
          if (callCount === 1) {
            // Tutti fuori range (>= 220 = ALFABETO.length * 4)
            u8.fill(255);
          } else {
            // Valori che producono una base con maiuscola, minuscola e cifra.
            // Indice 0 = 'A' (maiuscola), 26 = 'a' (minuscola), 52 = '2' (cifra).
            // Impostiamo i byte in modo ciclico sui tre valori ammissibili 0, 26, 52.
            for (let i = 0; i < u8.length; i++) {
              u8[i] = (i % 3) * 26;
            }
          }
          return arr;
        }
      );

      const pwd = generaPasswordCasuale(8);
      expect(pwd.length).toBe(8);
      // Verifica che la ricorsione sia avvenuta (almeno 2 chiamate)
      expect(callCount).toBeGreaterThanOrEqual(2);
    });

    it("per lunghezza >= 4 contiene almeno una maiuscola, una minuscola, una cifra e un carattere speciale", () => {
      for (let i = 0; i < 50; i++) {
        const pwd = generaPasswordCasuale(16);
        expect(/[A-Z]/.test(pwd)).toBe(true);
        expect(/[a-z]/.test(pwd)).toBe(true);
        expect(/[0-9]/.test(pwd)).toBe(true);
        expect(/[!@#$%^&*]/.test(pwd)).toBe(true);
      }
    });

    it("per lunghezza >= 4 contiene esattamente un carattere speciale", () => {
      for (let i = 0; i < 50; i++) {
        const pwd = generaPasswordCasuale(16);
        const numSpeciali = (pwd.match(/[!@#$%^&*]/g) ?? []).length;
        expect(numSpeciali).toBe(1);
      }
    });

    it("per lunghezza 4 genera una password con le quattro classi", () => {
      const pwd = generaPasswordCasuale(4);
      expect(pwd.length).toBe(4);
      expect(/[A-Z]/.test(pwd)).toBe(true);
      expect(/[a-z]/.test(pwd)).toBe(true);
      expect(/[0-9]/.test(pwd)).toBe(true);
      expect(/[!@#$%^&*]/.test(pwd)).toBe(true);
    });
  });
});
