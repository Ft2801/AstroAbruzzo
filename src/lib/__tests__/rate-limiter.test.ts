/*
  Test unitari per src/lib/auth/rate-limiter.ts
  Copre: secondiRimanentiDiBlocco, registraTentativoFallito,
  azzeraContatoreTentativi, pulisciVociScadute.
*/

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  secondiRimanentiDiBlocco,
  registraTentativoFallito,
  azzeraContatoreTentativi,
  pulisciVociScadute,
} from "@/lib/auth/rate-limiter";

const IP_TEST = "192.168.1.100";

describe("rate-limiter", () => {
  beforeEach(() => {
    // Pulisce lo stato globale della Map prima di ogni test
    azzeraContatoreTentativi(IP_TEST);
    azzeraContatoreTentativi("10.0.0.1");
    azzeraContatoreTentativi("10.0.0.2");
    azzeraContatoreTentativi("10.0.0.3");
  });

  describe("secondiRimanentiDiBlocco", () => {
    it("ritorna 0 per IP non bloccato (mai visto)", () => {
      expect(secondiRimanentiDiBlocco("1.2.3.4")).toBe(0);
    });

    it("ritorna 0 per IP con tentativi ma non bloccato", () => {
      registraTentativoFallito(IP_TEST);
      expect(secondiRimanentiDiBlocco(IP_TEST)).toBe(0);
    });
  });

  describe("registraTentativoFallito + blocco", () => {
    it("dopo 5 tentativi falliti l'IP è bloccato", () => {
      for (let i = 0; i < 5; i++) {
        registraTentativoFallito(IP_TEST);
      }
      expect(secondiRimanentiDiBlocco(IP_TEST)).toBeGreaterThan(0);
    });

    it("dopo 4 tentativi l'IP non è ancora bloccato", () => {
      for (let i = 0; i < 4; i++) {
        registraTentativoFallito(IP_TEST);
      }
      expect(secondiRimanentiDiBlocco(IP_TEST)).toBe(0);
    });

    it("secondiRimanentiDiBlocco ritorna numero positivo quando bloccato", () => {
      for (let i = 0; i < 5; i++) {
        registraTentativoFallito(IP_TEST);
      }
      const secondi = secondiRimanentiDiBlocco(IP_TEST);
      expect(secondi).toBeGreaterThan(0);
      // 15 minuti = 900 secondi
      expect(secondi).toBeLessThanOrEqual(900);
    });

    it("IP diversi hanno contatori indipendenti", () => {
      for (let i = 0; i < 5; i++) {
        registraTentativoFallito("10.0.0.1");
      }
      registraTentativoFallito("10.0.0.2");
      expect(secondiRimanentiDiBlocco("10.0.0.1")).toBeGreaterThan(0);
      expect(secondiRimanentiDiBlocco("10.0.0.2")).toBe(0);
    });
  });

  describe("azzeraContatoreTentativi", () => {
    it("sblocca l'IP dopo blocco", () => {
      for (let i = 0; i < 5; i++) {
        registraTentativoFallito(IP_TEST);
      }
      expect(secondiRimanentiDiBlocco(IP_TEST)).toBeGreaterThan(0);

      azzeraContatoreTentativi(IP_TEST);
      expect(secondiRimanentiDiBlocco(IP_TEST)).toBe(0);
    });

    it("non lancia se l'IP non era presente", () => {
      expect(() => azzeraContatoreTentativi("1.2.3.4")).not.toThrow();
    });

    it("resetta il conteggio: dopo azzeramento servono di nuovo 5 tentativi", () => {
      // Primo blocco
      for (let i = 0; i < 5; i++) {
        registraTentativoFallito(IP_TEST);
      }
      expect(secondiRimanentiDiBlocco(IP_TEST)).toBeGreaterThan(0);

      // Sblocco
      azzeraContatoreTentativi(IP_TEST);

      // 4 tentativi non devono più bloccare
      for (let i = 0; i < 4; i++) {
        registraTentativoFallito(IP_TEST);
      }
      expect(secondiRimanentiDiBlocco(IP_TEST)).toBe(0);
    });
  });

  describe("scadenza finestra temporale", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("reset del conteggio dopo finestra temporale scaduta (> 15 min)", () => {
      const ora = new Date("2026-01-01T12:00:00Z").getTime();
      vi.setSystemTime(ora);

      // 4 tentativi nella prima finestra
      for (let i = 0; i < 4; i++) {
        registraTentativoFallito(IP_TEST);
      }
      expect(secondiRimanentiDiBlocco(IP_TEST)).toBe(0);

      // Avanziamo di 16 minuti
      vi.setSystemTime(ora + 16 * 60 * 1000);

      // Un nuovo tentativo: deve ricominciare da 1, non bloccarsi a 5
      for (let i = 0; i < 4; i++) {
        registraTentativoFallito(IP_TEST);
      }
      expect(secondiRimanentiDiBlocco(IP_TEST)).toBe(0);
    });

    it("dopo 15 minuti (mocka Date.now), il blocco scade", () => {
      const ora = new Date("2026-01-01T12:00:00Z").getTime();
      vi.setSystemTime(ora);

      for (let i = 0; i < 5; i++) {
        registraTentativoFallito(IP_TEST);
      }
      expect(secondiRimanentiDiBlocco(IP_TEST)).toBeGreaterThan(0);

      // Avanza di 16 minuti
      vi.setSystemTime(ora + 16 * 60 * 1000);
      expect(secondiRimanentiDiBlocco(IP_TEST)).toBe(0);
    });
  });

  describe("pulisciVociScadute", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("rimuove le voci con blocco scaduto", () => {
      const ora = new Date("2026-01-01T12:00:00Z").getTime();
      vi.setSystemTime(ora);

      for (let i = 0; i < 5; i++) {
        registraTentativoFallito("10.0.0.1");
      }
      // Verifica che esista
      expect(secondiRimanentiDiBlocco("10.0.0.1")).toBeGreaterThan(0);

      // Avanza di 16 minuti
      vi.setSystemTime(ora + 16 * 60 * 1000);

      pulisciVociScadute();

      // Ora l'IP non è più bloccato e la voce è stata rimossa
      expect(secondiRimanentiDiBlocco("10.0.0.1")).toBe(0);
    });

    it("rimuove le voci con finestra temporale scaduta (non bloccate)", () => {
      const ora = new Date("2026-01-01T12:00:00Z").getTime();
      vi.setSystemTime(ora);

      registraTentativoFallito("10.0.0.2");

      // Avanza di 16 minuti
      vi.setSystemTime(ora + 16 * 60 * 1000);

      // La voce è ancora presente ma scaduta: pulisciVociScadute deve rimuoverla
      pulisciVociScadute();

      // Verifica indiretta: dopo pulizia, la voce non c'è più.
      // Chiamando registraTentativoFallito deve ricominciare da 1.
      registraTentativoFallito("10.0.0.2");
      for (let i = 0; i < 3; i++) {
        registraTentativoFallito("10.0.0.2");
      }
      // Totale 4 tentativi: non deve essere bloccato
      expect(secondiRimanentiDiBlocco("10.0.0.2")).toBe(0);
    });

    it("non rimuove le voci ancora valide", () => {
      const ora = new Date("2026-01-01T12:00:00Z").getTime();
      vi.setSystemTime(ora);

      for (let i = 0; i < 5; i++) {
        registraTentativoFallito("10.0.0.3");
      }

      // Avanza solo 1 minuto: il blocco è ancora attivo
      vi.setSystemTime(ora + 60 * 1000);

      pulisciVociScadute();

      // La voce è ancora bloccata
      expect(secondiRimanentiDiBlocco("10.0.0.3")).toBeGreaterThan(0);
    });

    it("non lancia se la Map è vuota", () => {
      expect(() => pulisciVociScadute()).not.toThrow();
    });
  });
});
