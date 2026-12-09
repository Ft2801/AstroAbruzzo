import { describe, it, expect } from "vitest";
import { estraiSnippet } from "@/lib/snippet";

describe("snippet", () => {
  describe("estraiSnippet", () => {
    it("testo più corto della lunghezza max ritorna intero", () => {
      expect(estraiSnippet("testo corto", 200)).toBe("testo corto");
    });

    it("testo più lungo viene troncato con ...", () => {
      const testo = "a".repeat(300);
      const risultato = estraiSnippet(testo, 200);
      expect(risultato.endsWith("...")).toBe(true);
    });

    it("rimuove segnaposto immagine", () => {
      const testo = "testo [[immagine:foto.webp|didascalia]] altro";
      const risultato = estraiSnippet(testo, 200);
      expect(risultato).not.toContain("[[immagine:");
      expect(risultato).toContain("testo");
      expect(risultato).toContain("altro");
    });

    it("non-stringa ritorna vuota", () => {
      expect(estraiSnippet(null as unknown as string, 200)).toBe("");
    });

    it("tronca all'ultimo spazio se presente nel 20% finale", () => {
      const prefisso = "a".repeat(190);
      const suffisso = "world hello test";
      const testo = `${prefisso} ${suffisso}`;
      const risultato = estraiSnippet(testo, 200);
      expect(risultato.endsWith("...")).toBe(true);
      expect(risultato).not.toContain("test");
    });

    it("tronca senza tagliare parola quando lo spazio è in posizione alta", () => {
      const testo = "parola1 parola2 parola3 parola4 parola5 parola6 parola7 parola8 parola9 parola10 parola11 parola12";
      const risultato = estraiSnippet(testo, 50);
      expect(risultato.endsWith("...")).toBe(true);
      const senzaPuntini = risultato.slice(0, -3);
      expect(senzaPuntini.endsWith(" ")).toBe(false);
    });
  });
});
