/*
  Test unitari per src/lib/email.ts
  Copre: tutti i template email + inviaEmail (con mock fetch).
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  inviaEmail,
  templateNuovaIscrizione,
  templateGruppoApprovato,
  templateGruppoRifiutato,
  templateEventoInAttesa,
  templateEventoApprovato,
  templateEventoRifiutato,
  templateFotografiaInAttesa,
  templateFotografiaApprovata,
  templateFotografiaRifiutata,
  templateArticoloInAttesa,
  templateArticoloApprovato,
  templateArticoloRifiutato,
  templateModificaAccount,
  templateNuovoAccount,
} from "@/lib/email";

describe("email", () => {
  describe("templateNuovaIscrizione", () => {
    it("ritorna oggetto, corpo, corpoTesto", () => {
      const result = templateNuovaIscrizione({
        nome: "Gruppo Test",
        tipo: "associazione",
        comune: "Pescara",
        provincia: "PE",
        email: "test@example.it",
        idGruppo: 42,
      });
      expect(result.oggetto).toContain("Gruppo Test");
      expect(result.corpo).toContain("Gruppo Test");
      expect(result.corpo).toContain("Pescara");
      expect(result.corpoTesto).toContain("Gruppo Test");
      expect(result.corpoTesto).toContain("PE");
    });

    it("escapa HTML nel corpo ma preserva raw in corpoTesto", () => {
      const result = templateNuovaIscrizione({
        nome: "<script>alert('xss')</script>",
        tipo: "associazione",
        comune: "Pescara",
        provincia: "PE",
        email: "test@example.it",
        idGruppo: 1,
      });
      expect(result.corpo).not.toContain("<script>");
      expect(result.corpo).toContain("&lt;script&gt;");
      // corpoTesto preserva raw
      expect(result.corpoTesto).toContain("<script>alert('xss')</script>");
    });
  });

  describe("templateGruppoApprovato", () => {
    it("ritorna oggetto, corpo, corpoTesto", () => {
      const result = templateGruppoApprovato({ nome: "AstroPescara", id: 7 });
      expect(result.oggetto).toContain("approvato");
      expect(result.corpo).toContain("AstroPescara");
      expect(result.corpo).toContain("/gruppi/7");
      expect(result.corpoTesto).toContain("AstroPescara");
      expect(result.corpoTesto).toContain("/gruppi/7");
    });
  });

  describe("templateGruppoRifiutato", () => {
    it("con nota null non include motivazione", () => {
      const result = templateGruppoRifiutato({ nome: "Gruppo", nota: null });
      expect(result.corpo).not.toContain("Motivazione:");
      expect(result.corpoTesto).not.toContain("Motivazione:");
      expect(result.corpo).toContain("non è stata approvata");
    });

    it("con nota non-null include motivazione", () => {
      const result = templateGruppoRifiutato({
        nome: "Gruppo",
        nota: "Documentazione incompleta",
      });
      expect(result.corpo).toContain("Motivazione:");
      expect(result.corpo).toContain("Documentazione incompleta");
      expect(result.corpoTesto).toContain("Motivazione: Documentazione incompleta");
    });

    it("escapa HTML nella nota", () => {
      const result = templateGruppoRifiutato({
        nome: "Gruppo",
        nota: "<b>nota</b>",
      });
      expect(result.corpo).toContain("&lt;b&gt;nota&lt;/b&gt;");
      // corpoTesto preserva raw
      expect(result.corpoTesto).toContain("<b>nota</b>");
    });
  });

  describe("templateEventoInAttesa", () => {
    it("ritorna oggetto, corpo, corpoTesto", () => {
      const result = templateEventoInAttesa({
        titolo: "Osservazione Luna",
        nomeCreatore: "Mario Rossi",
      });
      expect(result.oggetto).toContain("Osservazione Luna");
      expect(result.corpo).toContain("Mario Rossi");
      expect(result.corpo).toContain("Osservazione Luna");
      expect(result.corpoTesto).toContain("Mario Rossi");
    });

    it("escapa HTML nel titolo e nel nome creatore", () => {
      const result = templateEventoInAttesa({
        titolo: "<b>titolo</b>",
        nomeCreatore: "<i>nome</i>",
      });
      expect(result.corpo).toContain("&lt;b&gt;titolo&lt;/b&gt;");
      expect(result.corpo).toContain("&lt;i&gt;nome&lt;/i&gt;");
    });
  });

  describe("templateEventoApprovato", () => {
    it("ritorna oggetto, corpo, corpoTesto", () => {
      const result = templateEventoApprovato({ titolo: "Evento", id: 10 });
      expect(result.oggetto).toContain("Evento");
      expect(result.corpo).toContain("/calendario/10");
      expect(result.corpoTesto).toContain("/calendario/10");
    });
  });

  describe("templateEventoRifiutato", () => {
    it("con nota null non include motivazione", () => {
      const result = templateEventoRifiutato({ titolo: "Evento", nota: null });
      expect(result.corpo).not.toContain("Motivazione:");
    });

    it("con nota non-null include motivazione", () => {
      const result = templateEventoRifiutato({
        titolo: "Evento",
        nota: "Non pertinente",
      });
      expect(result.corpo).toContain("Motivazione:");
      expect(result.corpo).toContain("Non pertinente");
    });
  });

  describe("templateFotografiaInAttesa", () => {
    it("ritorna oggetto, corpo, corpoTesto", () => {
      const result = templateFotografiaInAttesa({
        titolo: "Galassia Andromeda",
        nomeAutore: "Luigi Bianchi",
      });
      expect(result.oggetto).toContain("Galassia Andromeda");
      expect(result.corpo).toContain("Luigi Bianchi");
      expect(result.corpoTesto).toContain("Galassia Andromeda");
    });
  });

  describe("templateFotografiaApprovata", () => {
    it("ritorna oggetto, corpo, corpoTesto", () => {
      const result = templateFotografiaApprovata({
        titolo: "Foto",
        id: 99,
      });
      expect(result.oggetto).toContain("Foto");
      expect(result.corpo).toContain("/galleria/99");
      expect(result.corpoTesto).toContain("/galleria/99");
    });
  });

  describe("templateFotografiaRifiutata", () => {
    it("con nota null non include motivazione", () => {
      const result = templateFotografiaRifiutata({ titolo: "Foto", nota: null });
      expect(result.corpo).not.toContain("Motivazione:");
    });

    it("con nota non-null include motivazione", () => {
      const result = templateFotografiaRifiutata({
        titolo: "Foto",
        nota: "Qualità insufficiente",
      });
      expect(result.corpo).toContain("Motivazione:");
      expect(result.corpo).toContain("Qualità insufficiente");
    });
  });

  describe("templateArticoloInAttesa", () => {
    it("ritorna oggetto, corpo, corpoTesto", () => {
      const result = templateArticoloInAttesa({
        titolo: "L'osservazione del mese",
        nomeAutore: "Anna Verdi",
      });
      expect(result.oggetto).toContain("L'osservazione del mese");
      expect(result.corpo).toContain("Anna Verdi");
      expect(result.corpoTesto).toContain("L'osservazione del mese");
    });
  });

  describe("templateArticoloApprovato", () => {
    it("ritorna oggetto, corpo, corpoTesto", () => {
      const result = templateArticoloApprovato({ titolo: "Articolo", id: 5 });
      expect(result.oggetto).toContain("Articolo");
      expect(result.corpo).toContain("/articoli/5");
      expect(result.corpoTesto).toContain("/articoli/5");
    });
  });

  describe("templateArticoloRifiutato", () => {
    it("con nota null non include motivazione", () => {
      const result = templateArticoloRifiutato({ titolo: "Articolo", nota: null });
      expect(result.corpo).not.toContain("Motivazione:");
    });

    it("con nota non-null include motivazione", () => {
      const result = templateArticoloRifiutato({
        titolo: "Articolo",
        nota: "Contenuto inappropriato",
      });
      expect(result.corpo).toContain("Motivazione:");
      expect(result.corpo).toContain("Contenuto inappropriato");
    });
  });

  describe("templateNuovoAccount", () => {
    it("mappa ruolo super_admin a 'Super Amministratore'", () => {
      const result = templateNuovoAccount({
        nome: "Mario",
        cognome: "Rossi",
        email: "mario@example.it",
        passwordIniziale: "TempPass123",
        ruolo: "super_admin",
      });
      expect(result.corpo).toContain("Super Amministratore");
      expect(result.corpoTesto).toContain("Super Amministratore");
    });

    it("mappa ruolo referente_principale a 'Referente Principale'", () => {
      const result = templateNuovoAccount({
        nome: "Mario",
        cognome: "Rossi",
        email: "mario@example.it",
        passwordIniziale: "TempPass123",
        ruolo: "referente_principale",
      });
      expect(result.corpo).toContain("Referente Principale");
      expect(result.corpoTesto).toContain("Referente Principale");
    });

    it("mappa ruolo moderatore_gruppo a 'Moderatore Gruppo'", () => {
      const result = templateNuovoAccount({
        nome: "Mario",
        cognome: "Rossi",
        email: "mario@example.it",
        passwordIniziale: "TempPass123",
        ruolo: "moderatore_gruppo",
      });
      expect(result.corpo).toContain("Moderatore Gruppo");
      expect(result.corpoTesto).toContain("Moderatore Gruppo");
    });

    it("escapa HTML in nome e cognome nel corpo", () => {
      const result = templateNuovoAccount({
        nome: "<script>",
        cognome: "<b>",
        email: "mario@example.it",
        passwordIniziale: "pass",
        ruolo: "super_admin",
      });
      expect(result.corpo).toContain("&lt;script&gt;");
      expect(result.corpo).toContain("&lt;b&gt;");
      expect(result.corpoTesto).toContain("<script>");
      expect(result.corpoTesto).toContain("<b>");
    });
  });

  describe("templateModificaAccount", () => {
    it("ritorna oggetto, corpo, corpoTesto con valori", () => {
      const result = templateModificaAccount({
        nome: "Mario",
        cognome: "Rossi",
        modifica: "Ruolo cambiato in moderatore_gruppo",
      });
      expect(result.oggetto).toBe("Aggiornamento sul tuo account - AstroAbruzzo");
      expect(result.corpo).toContain("Mario");
      expect(result.corpo).toContain("Rossi");
      expect(result.corpo).toContain("Ruolo cambiato in moderatore_gruppo");
      expect(result.corpoTesto).toContain("Mario Rossi");
      expect(result.corpoTesto).toContain("Ruolo cambiato in moderatore_gruppo");
    });

    it("escapa HTML nella modifica", () => {
      const result = templateModificaAccount({
        nome: "Mario",
        cognome: "Rossi",
        modifica: "<b>bold</b>",
      });
      expect(result.corpo).toContain("&lt;b&gt;bold&lt;/b&gt;");
      expect(result.corpoTesto).toContain("<b>bold</b>");
    });
  });

  // -------------------------------------------------------------------------
  // Copertura ramo escapaHtml(null|undefined) - line 26
  // ------------------------------------------------------------------------- 

  describe("escapaHtml con valori null/undefined (copertura ramo line 26)", () => {
    it("templateNuovaIscrizione con nome null non include 'null' nel corpo HTML", () => {
      // escapaHtml(null) ritorna "" (ramo `if (testo == null) return ""`)
      const result = templateNuovaIscrizione({
        nome: null as unknown as string,
        tipo: "associazione",
        comune: "Pescara",
        provincia: "PE",
        email: "test@example.it",
        idGruppo: 1,
      });
      // L'HTML non deve contenere la stringa "null"
      expect(result.corpo).not.toContain("null");
      // L'HTML deve avere una cella vuota per il nome (escapaHtml(null) === "")
      expect(result.corpo).toContain("<td></td>");
    });

    it("templateGruppoApprovato con nome undefined non include 'undefined' nel corpo HTML", () => {
      // escapaHtml(undefined) ritorna "" (ramo `if (testo == null) return ""`)
      const result = templateGruppoApprovato({
        nome: undefined as unknown as string,
        id: 7,
      });
      // L'HTML non deve contenere "undefined"
      expect(result.corpo).not.toContain("undefined");
    });
  });

  describe("sanificaPerEmailHeader - troncamento oltre 200 caratteri", () => {
    it("oggetto lungo oltre 200 caratteri viene troncato con ellissi", () => {
      const titoloLungo = "a".repeat(250);
      const result = templateArticoloInAttesa({
        titolo: titoloLungo,
        nomeAutore: "Autore",
      });
      expect(result.oggetto.length).toBeLessThanOrEqual(200);
      expect(result.oggetto.endsWith("...")).toBe(true);
    });

    it("oggetto con CRLF viene normalizzato", () => {
      const result = templateArticoloInAttesa({
        titolo: "riga1\r\nriga2\nriga3",
        nomeAutore: "Autore",
      });
      expect(result.oggetto).not.toContain("\r");
      expect(result.oggetto).not.toContain("\n");
    });
  });


    it("accetta dominio con schema https valido", async () => {
      
      const { templateGruppoApprovato } = await import("@/lib/email");
      const result = templateGruppoApprovato({ nome: "Gruppo", id: 7 }, "https://custom.example.it");
      expect(result.corpo).toContain("https://custom.example.it/gruppi/7");
      expect(result.corpoTesto).toContain("https://custom.example.it/gruppi/7");
    });

    it("accetta dominio con schema http valido", async () => {
      
      const { templateGruppoApprovato } = await import("@/lib/email");
      const result = templateGruppoApprovato({ nome: "Gruppo", id: 7 }, "http://localhost:4321");
      expect(result.corpo).toContain("http://localhost:4321/gruppi/7");
    });

    it("ricade sul default per dominio senza schema valido", async () => {
      
      const { templateGruppoApprovato } = await import("@/lib/email");
      const result = templateGruppoApprovato({ nome: "Gruppo", id: 7 }, "javascript:alert(1)");
      expect(result.corpo).toContain("https://astroabruzzo.it/gruppi/7");
      expect(result.corpo).not.toContain("javascript:");
    });
  });

  describe("validaDominio - parametro dominioBase esplicito", () => {
    it("accetta dominioBase https://... ritornandolo come dominio", () => {
      // Cover branch: dominio.startsWith("https://") === true → ritorna dominio
      const result = templateGruppoApprovato(
        { nome: "Gruppo", id: 7 },
        "https://custom.dominio.it"
      );
      expect(result.corpo).toContain("https://custom.dominio.it/gruppi/7");
      expect(result.corpoTesto).toContain("https://custom.dominio.it/gruppi/7");
    });

    it("accetta dominioBase http://... ritornandolo come dominio", () => {
      // Cover branch: dominio.startsWith("http://") === true → ritorna dominio
      const result = templateGruppoApprovato(
        { nome: "Gruppo", id: 7 },
        "http://localhost:4321"
      );
      expect(result.corpo).toContain("http://localhost:4321/gruppi/7");
      expect(result.corpoTesto).toContain("http://localhost:4321/gruppi/7");
    });

    it("ricade sul DOMINIO_BASE per dominioBase non valido (senza schema)", () => {
      // Cover branch: dominio non inizia con http(s):// → ritorna DOMINIO_BASE
      const result = templateGruppoApprovato(
        { nome: "Gruppo", id: 7 },
        "ftp://esempio.it"
      );
      expect(result.corpo).toContain("https://astroabruzzo.it/gruppi/7");
      expect(result.corpo).not.toContain("ftp://");
    });

    it("ricade sul DOMINIO_BASE per dominioBase javascript:", () => {
      // Cover branch: dominio non inizia con http(s):// → ritorna DOMINIO_BASE
      const result = templateGruppoApprovato(
        { nome: "Gruppo", id: 7 },
        "javascript:alert(1)"
      );
      expect(result.corpo).not.toContain("javascript:");
      expect(result.corpo).toContain("https://astroabruzzo.it/gruppi/7");
    });
  });

  describe("inviaEmail", () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it("con RESEND_API_KEY vuota ritorna errore", async () => {
      const result = await inviaEmail(
        { RESEND_API_KEY: "", EMAIL_MITTENTE: "from@example.it" },
        {
          destinatario: "to@example.it",
          oggetto: "Oggetto",
          corpo: "<p>corpo</p>",
        }
      );
      expect(result.ok).toBe(false);
      expect(result.errore).toBe("API key non configurata");
    });

    it("con RESEND_API_KEY solo spazi ritorna errore", async () => {
      const result = await inviaEmail(
        { RESEND_API_KEY: "   ", EMAIL_MITTENTE: "from@example.it" },
        {
          destinatario: "to@example.it",
          oggetto: "Oggetto",
          corpo: "<p>corpo</p>",
        }
      );
      expect(result.ok).toBe(false);
      expect(result.errore).toBe("API key non configurata");
    });

    it("con EMAIL_MITTENTE vuota ritorna errore", async () => {
      const result = await inviaEmail(
        { RESEND_API_KEY: "re_xxx", EMAIL_MITTENTE: "" },
        {
          destinatario: "to@example.it",
          oggetto: "Oggetto",
          corpo: "<p>corpo</p>",
        }
      );
      expect(result.ok).toBe(false);
      expect(result.errore).toBe("Mittente non configurato");
    });

    it("con EMAIL_MITTENTE solo spazi ritorna errore", async () => {
      const result = await inviaEmail(
        { RESEND_API_KEY: "re_xxx", EMAIL_MITTENTE: "   " },
        {
          destinatario: "to@example.it",
          oggetto: "Oggetto",
          corpo: "<p>corpo</p>",
        }
      );
      expect(result.ok).toBe(false);
      expect(result.errore).toBe("Mittente non configurato");
    });

    it("con fetch mock success ritorna ok: true con id", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ id: "email-id-123" }),
      });

      const result = await inviaEmail(
        { RESEND_API_KEY: "re_xxx", EMAIL_MITTENTE: "from@example.it" },
        {
          destinatario: "to@example.it",
          oggetto: "Oggetto",
          corpo: "<p>corpo</p>",
        }
      );
      expect(result.ok).toBe(true);
      expect(result.id).toBe("email-id-123");
    });

    it("con fetch mock success ma senza id ritorna ok: true senza id", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({}),
      });

      const result = await inviaEmail(
        { RESEND_API_KEY: "re_xxx", EMAIL_MITTENTE: "from@example.it" },
        {
          destinatario: "to@example.it",
          oggetto: "Oggetto",
          corpo: "<p>corpo</p>",
        }
      );
      expect(result.ok).toBe(true);
      expect(result.id).toBeUndefined();
    });

    it("con fetch mock HTTP 4xx ritorna ok: false con errore", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 422,
        text: async () => "validation error",
      });

      const result = await inviaEmail(
        { RESEND_API_KEY: "re_xxx", EMAIL_MITTENTE: "from@example.it" },
        {
          destinatario: "to@example.it",
          oggetto: "Oggetto",
          corpo: "<p>corpo</p>",
        }
      );
      expect(result.ok).toBe(false);
      expect(result.errore).toBe("Errore API Resend: 422");
    });

    it("con fetch mock HTTP 5xx ritorna ok: false con errore", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => "internal",
      });

      const result = await inviaEmail(
        { RESEND_API_KEY: "re_xxx", EMAIL_MITTENTE: "from@example.it" },
        {
          destinatario: "to@example.it",
          oggetto: "Oggetto",
          corpo: "<p>corpo</p>",
        }
      );
      expect(result.ok).toBe(false);
      expect(result.errore).toBe("Errore API Resend: 500");
    });

    it("con fetch che lancia errore di rete ritorna ok: false", async () => {
      fetchMock.mockRejectedValue(new Error("Network failure"));

      const result = await inviaEmail(
        { RESEND_API_KEY: "re_xxx", EMAIL_MITTENTE: "from@example.it" },
        {
          destinatario: "to@example.it",
          oggetto: "Oggetto",
          corpo: "<p>corpo</p>",
        }
      );
      expect(result.ok).toBe(false);
      expect(result.errore).toBe("Network failure");
    });

    it("con fetch che lancia generico (non Error) ritorna 'Errore di rete'", async () => {
      fetchMock.mockRejectedValue("errore strano");

      const result = await inviaEmail(
        { RESEND_API_KEY: "re_xxx", EMAIL_MITTENTE: "from@example.it" },
        {
          destinatario: "to@example.it",
          oggetto: "Oggetto",
          corpo: "<p>corpo</p>",
        }
      );
      expect(result.ok).toBe(false);
      expect(result.errore).toBe("Errore di rete");
    });

    it("include corpoTesto nel body quando presente", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ id: "id" }),
      });

      await inviaEmail(
        { RESEND_API_KEY: "re_xxx", EMAIL_MITTENTE: "from@example.it" },
        {
          destinatario: "to@example.it",
          oggetto: "Oggetto",
          corpo: "<p>corpo</p>",
          corpoTesto: "testo plain",
        }
      );

      const [, options] = fetchMock.mock.calls[0]!;
      const body = JSON.parse(options.body);
      expect(body.text).toBe("testo plain");
    });

    it("non include corpoTesto nel body quando assente", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ id: "id" }),
      });

      await inviaEmail(
        { RESEND_API_KEY: "re_xxx", EMAIL_MITTENTE: "from@example.it" },
        {
          destinatario: "to@example.it",
          oggetto: "Oggetto",
          corpo: "<p>corpo</p>",
        }
      );

      const [, options] = fetchMock.mock.calls[0]!;
      const body = JSON.parse(options.body);
      expect(body.text).toBeUndefined();
    });

    it("usa Authorization header con Bearer", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ id: "id" }),
      });

      await inviaEmail(
        { RESEND_API_KEY: "re_xxx", EMAIL_MITTENTE: "from@example.it" },
        {
          destinatario: "to@example.it",
          oggetto: "Oggetto",
          corpo: "<p>corpo</p>",
        }
      );

      const [, options] = fetchMock.mock.calls[0]!;
      expect(options.headers.Authorization).toBe("Bearer re_xxx");
    });
  });
