/*
  Test unitari per src/lib/articoli/rendering.ts
  Copre: rendiCorpoArticolo, estraiChiaviR2DalCorpo, generaEstratto,
  validaChiaviInline.
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  rendiCorpoArticolo,
  estraiChiaviR2DalCorpo,
  generaEstratto,
  validaChiaviInline,
} from "@/lib/articoli/rendering";

describe("rendering", () => {
  describe("rendiCorpoArticolo", () => {
    it("testo semplice senza segnaposto produce <p> con testo escapato", () => {
      const html = rendiCorpoArticolo("Testo semplice");
      expect(html).toContain("<p class=\"articolo-paragrafo\">Testo semplice</p>");
    });

    it("segnaposto immagine con didascalia produce <figure> con <img> e <figcaption>", () => {
      const html = rendiCorpoArticolo(
        "[[immagine:inline/2026/01/foto.webp|Nebulosa del Granchio]]"
      );
      expect(html).toContain("<figure");
      expect(html).toContain("<img");
      expect(html).toContain('alt="Nebulosa del Granchio"');
      expect(html).toContain("<figcaption");
      expect(html).toContain("Nebulosa del Granchio");
      expect(html).toContain("/media/inline/2026/01/foto.webp");
    });

    it("segaposto senza didascalia produce <figure> con alt default", () => {
      const html = rendiCorpoArticolo(
        "[[immagine:inline/2026/01/foto.webp]]"
      );
      expect(html).toContain("<figure");
      expect(html).toContain("<img");
      expect(html).toContain('alt="Immagine articolo"');
      // Nessun figcaption quando manca la didascalia
      expect(html).not.toContain("<figcaption");
    });

    it("testo con HTML malevolo viene escapato nel output", () => {
      const html = rendiCorpoArticolo("<script>alert(1)</script>");
      expect(html).not.toContain("<script>");
      expect(html).toContain("&lt;script&gt;");
      expect(html).toContain("&lt;/script&gt;");
    });

    it("testo con doppio a-capo crea più paragrafi", () => {
      const html = rendiCorpoArticolo("Primo paragrafo\n\nSecondo paragrafo");
      expect(html).toContain("<p class=\"articolo-paragrafo\">Primo paragrafo</p>");
      expect(html).toContain("<p class=\"articolo-paragrafo\">Secondo paragrafo</p>");
    });

    it("singolo a-capo diventa <br>", () => {
      const html = rendiCorpoArticolo("Riga 1\nRiga 2");
      expect(html).toContain("Riga 1<br>Riga 2");
    });

    it("testo vuoto ritorna stringa vuota", () => {
      const html = rendiCorpoArticolo("");
      expect(html).toBe("");
    });

    it("testo con solo spazi ritorna stringa vuota", () => {
      const html = rendiCorpoArticolo("   ");
      expect(html).toBe("");
    });

    it("mischia testo e segnaposto", () => {
      const html = rendiCorpoArticolo(
        "Ecco la foto:\n[[immagine:inline/2026/01/foto.webp|Didascalia]]\nFine."
      );
      expect(html).toContain("Ecco la foto");
      expect(html).toContain("<figure");
      expect(html).toContain("Fine.");
    });

    it("didascalia con parentesi quadra singola ] viene preservata", () => {
      const html = rendiCorpoArticolo(
        "[[immagine:inline/2026/01/foto.webp|Testo [nota] dentro]]"
      );
      expect(html).toContain("Testo [nota] dentro");
    });

    it("chiave con / iniziale usa BASE_URL senza /media/", () => {
      const html = rendiCorpoArticolo(
        "[[immagine:/percorso/assoluto/foto.jpg|Didascalia]]"
      );
      expect(html).toContain('src="/percorso/assoluto/foto.jpg"');
    });

    it("escape caratteri speciali HTML in testo e didascalia", () => {
      const html = rendiCorpoArticolo(
        'Testo "con" apici & <tag>'
      );
      expect(html).toContain("&quot;");
      expect(html).toContain("&amp;");
      expect(html).toContain("&lt;");
      expect(html).toContain("&gt;");
    });
  });

  describe("estraiChiaviR2DalCorpo", () => {
    it("ritorna array vuoto se nessun segnaposto", () => {
      const chiavi = estraiChiaviR2DalCorpo("Testo senza immagini");
      expect(chiavi).toEqual([]);
    });

    it("estae una chiave con didascalia", () => {
      const chiavi = estraiChiaviR2DalCorpo(
        "[[immagine:inline/2026/01/foto.webp|Didascalia test]]"
      );
      expect(chiavi).toHaveLength(1);
      expect(chiavi[0]!.chiaveR2).toBe("inline/2026/01/foto.webp");
      expect(chiavi[0]!.didascalia).toBe("Didascalia test");
    });

    it("estae una chiave senza didascalia (didascalia = null)", () => {
      const chiavi = estraiChiaviR2DalCorpo(
        "[[immagine:inline/2026/01/foto.webp]]"
      );
      expect(chiavi).toHaveLength(1);
      expect(chiavi[0]!.chiaveR2).toBe("inline/2026/01/foto.webp");
      expect(chiavi[0]!.didascalia).toBeNull();
    });

    it("estae più chiavi dal corpo", () => {
      const corpo =
        "[[immagine:inline/2026/01/a.webp|A]] testo [[immagine:inline/2026/01/b.webp|B]]";
      const chiavi = estraiChiaviR2DalCorpo(corpo);
      expect(chiavi).toHaveLength(2);
      expect(chiavi[0]!.chiaveR2).toBe("inline/2026/01/a.webp");
      expect(chiavi[1]!.chiaveR2).toBe("inline/2026/01/b.webp");
    });

    it("didascalia vuota diventa null", () => {
      const chiavi = estraiChiaviR2DalCorpo(
        "[[immagine:inline/2026/01/foto.webp|   ]]"
      );
      expect(chiavi).toHaveLength(1);
      expect(chiavi[0]!.didascalia).toBeNull();
    });

    it("chiave con spazi attorno viene trimmata", () => {
      const chiavi = estraiChiaviR2DalCorpo(
        "[[immagine:  inline/2026/01/foto.webp  |Didascalia]]"
      );
      expect(chiavi[0]!.chiaveR2).toBe("inline/2026/01/foto.webp");
    });
  });

  describe("generaEstratto", () => {
    it("testo più corto della lunghezza massima ritorna intero", () => {
      const estratto = generaEstratto("Testo breve", 200);
      expect(estratto).toBe("Testo breve");
    });

    it("tronca senza spezzare parole aggiungendo ...", () => {
      const testo = "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod";
      const estratto = generaEstratto(testo, 30);
      expect(estratto).toMatch(/\.\.\.$/);
      // Non deve contenere parole troncate (ultimo carattere prima di ... non è lettera che continua)
      expect(estratto.length).toBeLessThan(testo.length);
    });

    it("rimuove i segnaposto immagine", () => {
      const testo = "Testo [[immagine:inline/2026/01/foto.webp|Didascalia]] continua qui";
      const estratto = generaEstratto(testo, 200);
      expect(estratto).not.toContain("[[immagine:");
      expect(estratto).toContain("Testo");
      expect(estratto).toContain("continua qui");
    });

    it("lunghezza default 200", () => {
      const testo = "a".repeat(150) + " " + "b".repeat(100);
      const estratto = generaEstratto(testo);
      // L'estratto è più corto del testo originale
      expect(estratto.length).toBeLessThan(testo.length);
      expect(estratto).toMatch(/\.\.\.$/);
    });

    it("se ultimo spazio è troppo lontano, tronca direttamente", () => {
      // Testo senza spazi:ultimoSpazio = -1, quindi tronca direttamente
      const testo = "a".repeat(300);
      const estratto = generaEstratto(testo, 100);
      expect(estratto).toBe("a".repeat(100) + "...");
    });

    it("testo vuoto ritorna stringa vuota", () => {
      const estratto = generaEstratto("", 200);
      expect(estratto).toBe("");
    });

    it("testo con solo segnaposto ritorna stringa vuota", () => {
      const estratto = generaEstratto(
        "[[immagine:inline/2026/01/foto.webp|Didascalia]]",
        200
      );
      expect(estratto).toBe("");
    });
  });

  describe("validaChiaviInline", () => {
    it("ritorna ok: true per corpo senza segnaposto", () => {
      const result = validaChiaviInline("Testo senza immagini");
      expect(result.ok).toBe(true);
    });

    it("ritorna ok: true per chiavi valide", () => {
      const result = validaChiaviInline(
        "[[immagine:inline/2026/01/foto.webp|Didascalia]]"
      );
      expect(result.ok).toBe(true);
    });

    it("ritorna ok: true per chiavi con estensioni diverse (jpg, png, gif)", () => {
      const result = validaChiaviInline(
        "[[immagine:inline/2026/01/a.jpg]] testo [[immagine:inline/2026/01/b.png]] testo [[immagine:inline/2026/01/c.gif]]"
      );
      expect(result.ok).toBe(true);
    });

    it("ritorna ok: false per chiave con http://", () => {
      const result = validaChiaviInline(
        "[[immagine:http://example.com/foto.jpg|Didascalia]]"
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.chiaveInvalida).toBe("http://example.com/foto.jpg");
      }
    });

    it("ritorna ok: false per chiave con data:", () => {
      const result = validaChiaviInline(
        "[[immagine:data:image/png;base64,abc]]"
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.chiaveInvalida).toBe("data:image/png;base64,abc");
      }
    });

    it("ritorna ok: false per chiave con javascript:", () => {
      const result = validaChiaviInline(
        "[[immagine:javascript:alert(1)]]"
      );
      expect(result.ok).toBe(false);
    });

    it("ritorna ok: false per estensione non ammessa (.svg)", () => {
      const result = validaChiaviInline(
        "[[immagine:inline/2026/01/foto.svg|Didascalia]]"
      );
      expect(result.ok).toBe(false);
    });

    it("ritorna ok: false per estensione non ammessa (.txt)", () => {
      const result = validaChiaviInline(
        "[[immagine:inline/2026/01/foto.txt]]"
      );
      expect(result.ok).toBe(false);
    });

    it("ritorna ok: false per chiave con path traversal", () => {
      const result = validaChiaviInline(
        "[[immagine:../inline/2026/01/foto.webp]]"
      );
      expect(result.ok).toBe(false);
    });

    it("ritorna la prima chiave invalida trovata", () => {
      const result = validaChiaviInline(
        "[[immagine:inline/2026/01/ok.webp]] testo [[immagine:javascript:alert(1)]]"
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.chiaveInvalida).toBe("javascript:alert(1)");
      }
    });
  });

  // -------------------------------------------------------------------------
  // Copertura rami addizionali: BASE_URL custom, paragrafi vuoti dopo split
  // -------------------------------------------------------------------------

  describe("rendiCorpoArticolo - rami BASE_URL e paragrafi vuoti", () => {
    let baseUrlOriginale: string;

    beforeEach(() => {
      // Salva il BASE_URL originale (polyfilled a "/" in setup-tests.ts)
      baseUrlOriginale = (import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL;
    });

    afterEach(() => {
      // Ripristina sempre il BASE_URL originale per non inquinare gli altri test
      // vi.stubEnv crea un binding che va ripristinato con vi.unstubAllEnvs o assegnando il valore originale
      vi.stubEnv("BASE_URL", baseUrlOriginale);
    });

    it("paragrafo vuoto (solo spazi) tra due paragrafi non produce <p> vuoto (branch line 97)", () => {
      // La regex interna split(/\n\n+/) produce ["para1", "   ", "para2"].
      // Per il paragrafo "   ", righeEscapate.trim() è stringa vuota:
      // il branch `if (!contenuto) return ""` viene così attivato.
      const html = rendiCorpoArticolo("para1\n\n   \n\npara2");
      // Il risultato deve contenere esattamente 2 paragrafi (para1 e para2),
      // e NON un terzo paragrafo vuoto.
      const countP = (html.match(/<p class="articolo-paragrafo">/g) ?? []).length;
      expect(countP).toBe(2);
      expect(html).toContain("<p class=\"articolo-paragrafo\">para1</p>");
      expect(html).toContain("<p class=\"articolo-paragrafo\">para2</p>");
    });

    it("paragrafo vuoto in coda non produce <p> vuoto", () => {
      // testo con paragrafo vuoto in coda: attiva ancora il branch `if (!contenuto) return ""`
      const html = rendiCorpoArticolo("para1\n\n   ");
      expect(html).toContain("<p class=\"articolo-paragrafo\">para1</p>");
      const countP = (html.match(/<p class="articolo-paragrafo">/g) ?? []).length;
      expect(countP).toBe(1);
    });

    it("chiave con / iniziale usa BASE_URL custom (non '/') - branch line 115", () => {
      // Imposta BASE_URL non "/": il helper normalizza il prefisso.
      // per il caso /assoluto (startsWith '/').
      vi.stubEnv("BASE_URL", "/subpath/");
      const html = rendiCorpoArticolo(
        "[[immagine:/percorso/assoluto/foto.jpg|Didascalia]]"
      );
      // Il src deve essere prefissato con il BASE_URL custom, senza doppi slash.
      expect(html).toContain('src="/subpath/percorso/assoluto/foto.jpg"');
    });

    it("chiave relativa usa BASE_URL custom (non '/') con /media/ - branch line 115", () => {
      // Imposta BASE_URL non "/": il helper normalizza il prefisso.
      vi.stubEnv("BASE_URL", "/subpath/");
      const html = rendiCorpoArticolo(
        "[[immagine:inline/2026/01/foto.webp|Didascalia]]"
      );
      // Il src deve essere prefissato con il BASE_URL custom + /media/.
      expect(html).toContain('src="/subpath/media/inline/2026/01/foto.webp"');
    });
  });
});
