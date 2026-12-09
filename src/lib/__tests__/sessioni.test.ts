/*
  Test unitari per src/lib/auth/sessioni.ts
  Copre: generaTokenSessione, calcolaScadenzaSessione,
  costruisciCookieSessione, costruisciCookieEliminazione,
  leggiTokenSessione, NOME_COOKIE.
*/

import { describe, it, expect } from "vitest";
import {
  generaTokenSessione,
  calcolaScadenzaSessione,
  costruisciCookieSessione,
  costruisciCookieEliminazione,
  leggiTokenSessione,
  NOME_COOKIE,
} from "@/lib/auth/sessioni";

describe("sessioni", () => {
  describe("generaTokenSessione", () => {
    it("produce una stringa hex di 64 caratteri", () => {
      const token = generaTokenSessione();
      expect(token).toMatch(/^[0-9a-f]{64}$/);
    });

    it("due chiamate successive producono token diversi", () => {
      const t1 = generaTokenSessione();
      const t2 = generaTokenSessione();
      expect(t1).not.toBe(t2);
    });

    it("è lungo esattamente 64 caratteri", () => {
      const token = generaTokenSessione();
      expect(token.length).toBe(64);
    });
  });

  describe("calcolaScadenzaSessione", () => {
    it("ritorna una stringa ISO valida", () => {
      const scadenza = calcolaScadenzaSessione();
      const data = new Date(scadenza);
      expect(data.toString()).not.toBe("Invalid Date");
    });

    it("ritorna una data futura di circa 30 giorni", () => {
      const prima = Date.now();
      const scadenza = calcolaScadenzaSessione();
      const dopo = Date.now();
      // calcolaScadenzaSessione restituisce una stringa in formato UTC senza Z (es. "YYYY-MM-DD HH:MM:SS").
      // Per evitare che new Date() la interpreti nella timezone locale della macchina dei test (es. GMT+2),
      // sostituiamo lo spazio con 'T' e aggiungiamo 'Z' per forzare il parsing come UTC.
      const dataScadenza = new Date(scadenza.replace(" ", "T") + "Z").getTime();
      const ms30Giorni = 30 * 24 * 60 * 60 * 1000;
      // Margine di tolleranza: ±10 secondi
      const margine = 10000;
      expect(dataScadenza).toBeGreaterThan(prima + ms30Giorni - margine);
      expect(dataScadenza).toBeLessThan(dopo + ms30Giorni + margine);
    });

    it("usa il formato SQLite 'YYYY-MM-DD HH:MM:SS' compatibile con datetime('now')", () => {
      // Il formato deve essere confrontabile lessicalmente con datetime('now')
      // di SQLite, quindi non deve contenere 'T' o 'Z' o millisecondi.
      const scadenza = calcolaScadenzaSessione();
      // Formato: YYYY-MM-DD HH:MM:SS (19 caratteri)
      expect(scadenza).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
      expect(scadenza).not.toContain("T");
      expect(scadenza).not.toContain("Z");
      expect(scadenza).not.toContain(".");
    });
  });

  describe("costruisciCookieSessione", () => {
    const token = "abc123def456";
    const scadenza = new Date(Date.now() + 1000 * 60 * 60).toISOString();

    it("contiene il token", () => {
      const cookie = costruisciCookieSessione(token, scadenza);
      expect(cookie).toContain(`${NOME_COOKIE}=${token}`);
    });

    it("contiene il flag HttpOnly", () => {
      const cookie = costruisciCookieSessione(token, scadenza);
      expect(cookie).toContain("HttpOnly");
    });

    it("contiene il flag Secure", () => {
      const cookie = costruisciCookieSessione(token, scadenza);
      expect(cookie).toContain("Secure");
    });

    it("contiene SameSite=Strict", () => {
      const cookie = costruisciCookieSessione(token, scadenza);
      expect(cookie).toContain("SameSite=Strict");
    });

    it("contiene Path=/", () => {
      const cookie = costruisciCookieSessione(token, scadenza);
      expect(cookie).toContain("Path=/");
    });

    it("contiene Expires con data di scadenza", () => {
      const cookie = costruisciCookieSessione(token, scadenza);
      expect(cookie).toContain("Expires=");
    });
  });

  describe("costruisciCookieEliminazione", () => {
    it("contiene il nome cookie vuoto", () => {
      const cookie = costruisciCookieEliminazione();
      expect(cookie).toContain(`${NOME_COOKIE}=`);
    });

    it("ha Expires nel passato (1970)", () => {
      const cookie = costruisciCookieEliminazione();
      expect(cookie).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    });

    it("contiene i flag di sicurezza HttpOnly, Secure, SameSite=Strict, Path=/", () => {
      const cookie = costruisciCookieEliminazione();
      expect(cookie).toContain("HttpOnly");
      expect(cookie).toContain("Secure");
      expect(cookie).toContain("SameSite=Strict");
      expect(cookie).toContain("Path=/");
    });
  });

  describe("leggiTokenSessione", () => {
    it("estrae il token da un cookie singolo", () => {
      const request = new Request("https://test.local/", {
        headers: { cookie: `${NOME_COOKIE}=token123` },
      });
      expect(leggiTokenSessione(request)).toBe("token123");
    });

    it("estrae il token da un cookie con più coppie", () => {
      const request = new Request("https://test.local/", {
        headers: {
          cookie: `altro=foo; ${NOME_COOKIE}=abcDEF456; terzo=bar`,
        },
      });
      expect(leggiTokenSessione(request)).toBe("abcDEF456");
    });

    it("estrae il token con spazi attorno alle coppie", () => {
      const request = new Request("https://test.local/", {
        headers: { cookie: ` ${NOME_COOKIE}=valoreConSpazi ` },
      });
      expect(leggiTokenSessione(request)).toBe("valoreConSpazi");
    });

    it("gestisce token contenente caratteri '='", () => {
      const request = new Request("https://test.local/", {
        headers: { cookie: `${NOME_COOKIE}=abc=def=ghi` },
      });
      expect(leggiTokenSessione(request)).toBe("abc=def=ghi");
    });

    it("ritorna null se cookie mancante", () => {
      const request = new Request("https://test.local/");
      expect(leggiTokenSessione(request)).toBeNull();
    });

    it("ritorna null se cookie presente con nome diverso", () => {
      const request = new Request("https://test.local/", {
        headers: { cookie: "altro_cookie=valore" },
      });
      expect(leggiTokenSessione(request)).toBeNull();
    });

    it("ritorna null se il cookie sessione è vuoto", () => {
      const request = new Request("https://test.local/", {
        headers: { cookie: `${NOME_COOKIE}=` },
      });
      expect(leggiTokenSessione(request)).toBeNull();
    });
  });

  describe("NOME_COOKIE", () => {
    it("ha il valore atteso", () => {
      expect(NOME_COOKIE).toBe("sessione_id");
    });
  });
});
