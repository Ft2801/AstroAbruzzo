/*
  Test di copertura per i file index.ts di auth e db (re-exports).
  Questi test verificano che i file indice riesportino correttamente
  tutte le funzioni dei sottomoduli.
*/

import { describe, it, expect } from "vitest";

// Importa dal file indice auth
import {
  hashPassword,
  verificaPassword,
  generaTokenSessione,
  calcolaScadenzaSessione,
  costruisciCookieSessione,
  costruisciCookieEliminazione,
  leggiTokenSessione,
  NOME_COOKIE,
  secondiRimanentiDiBlocco,
  registraTentativoFallito,
  azzeraContatoreTentativi,
  pulisciVociScadute,
  requireAuth,
  ottieniAccountDaLocals,
  haRuolo,
  generaPasswordCasuale,
} from "@/lib/auth";

// Importa dal file indice db
import {
  inserisciGruppo,
  trovaPerId,
  trovaGruppiApprovati,
  trovaGruppiPerStato,
  aggiornaGruppo,
  approvaGruppoAtomico,
  rifiutaGruppoAtomico,
  contaGruppiPerStato,
  inserisciAccount,
  trovaAccountPerId,
  trovaAccountPerEmail,
  trovaAccountPubblicoPerId,
  trovaTuttiGliAccount,
  aggiornaAccount,
  aggiornaPassword,
  contaAccountPerRuolo,
  inserisciSessione,
  trovaSessioneValida,
  eliminaSessione,
  eliminaSessioniScadute,
  eliminaSessioniAccount,
  contaSessioniAttive,
  inserisciEvento,
  trovaEventoPerId,
  trovaEventiApprovatiPerMese,
  trovaEventiApprovatiFuturi,
  trovaEventiInAttesa,
  aggiornaStatoEventoAtomico,
  aggiornaEvento,
  contaEventiPerStato,
  inserisciArticolo,
  trovaArticoloPerId,
  trovaArticoliApprovati,
  trovaUltimiArticoliGruppo,
  aggiornaArticolo,
  approvaArticoloAtomico,
  rifiutaArticoloAtomico,
  contaArticoliPerStato,
  inserisciFotografia,
  trovaFotografiaPerId,
  trovaFotografieApprovate,
  trovaUltimeFotografieGruppo,
  aggiornaFotografia,
  approvaFotografiaAtomico,
  rifiutaFotografiaAtomico,
  contaFotografiePerStato,
  trovaFotografieInAttesa,
  inserisciImmagineInline,
  trovaImmaginiPerArticolo,
  eliminaImmagineInline,
  inserisciLogModerazione,
  trovaLogPerEntita,
  trovaLogPerModeratore,
  contaLogPerTipoEntita,
} from "@/lib/db";

describe("index re-exports", () => {
  describe("auth/index.ts", () => {
    it("riesporta hashPassword e verificaPassword come funzioni", () => {
      expect(typeof hashPassword).toBe("function");
      expect(typeof verificaPassword).toBe("function");
    });

    it("riesporta funzioni di sessione", () => {
      expect(typeof generaTokenSessione).toBe("function");
      expect(typeof calcolaScadenzaSessione).toBe("function");
      expect(typeof costruisciCookieSessione).toBe("function");
      expect(typeof costruisciCookieEliminazione).toBe("function");
      expect(typeof leggiTokenSessione).toBe("function");
      expect(NOME_COOKIE).toBe("sessione_id");
    });

    it("riesporta funzioni di rate-limiter", () => {
      expect(typeof secondiRimanentiDiBlocco).toBe("function");
      expect(typeof registraTentativoFallito).toBe("function");
      expect(typeof azzeraContatoreTentativi).toBe("function");
      expect(typeof pulisciVociScadute).toBe("function");
    });

    it("riesporta funzioni di require-auth", () => {
      expect(typeof requireAuth).toBe("function");
      expect(typeof ottieniAccountDaLocals).toBe("function");
      expect(typeof haRuolo).toBe("function");
    });

    it("riesporta generaPasswordCasuale", () => {
      expect(typeof generaPasswordCasuale).toBe("function");
    });

    it("le funzioni riesportate funzionano", () => {
      const token = generaTokenSessione();
      expect(token).toMatch(/^[0-9a-f]{64}$/);

      const cookie = costruisciCookieEliminazione();
      expect(cookie).toContain("sessione_id=");

      const pwd = generaPasswordCasuale(8);
      expect(pwd.length).toBe(8);
    });
  });

  describe("db/index.ts", () => {
    it("riesporta tutte le funzioni di gruppi", () => {
      expect(typeof inserisciGruppo).toBe("function");
      expect(typeof trovaPerId).toBe("function");
      expect(typeof trovaGruppiApprovati).toBe("function");
      expect(typeof trovaGruppiPerStato).toBe("function");
      expect(typeof aggiornaGruppo).toBe("function");
      expect(typeof approvaGruppoAtomico).toBe("function");
      expect(typeof rifiutaGruppoAtomico).toBe("function");
      expect(typeof contaGruppiPerStato).toBe("function");
    });

    it("riesporta tutte le funzioni di account", () => {
      expect(typeof inserisciAccount).toBe("function");
      expect(typeof trovaAccountPerId).toBe("function");
      expect(typeof trovaAccountPerEmail).toBe("function");
      expect(typeof trovaAccountPubblicoPerId).toBe("function");
      expect(typeof trovaTuttiGliAccount).toBe("function");
      expect(typeof aggiornaAccount).toBe("function");
      expect(typeof aggiornaPassword).toBe("function");
      expect(typeof contaAccountPerRuolo).toBe("function");
    });

    it("riesporta tutte le funzioni di sessioni", () => {
      expect(typeof inserisciSessione).toBe("function");
      expect(typeof trovaSessioneValida).toBe("function");
      expect(typeof eliminaSessione).toBe("function");
      expect(typeof eliminaSessioniScadute).toBe("function");
      expect(typeof eliminaSessioniAccount).toBe("function");
      expect(typeof contaSessioniAttive).toBe("function");
    });

    it("riesporta tutte le funzioni di eventi", () => {
      expect(typeof inserisciEvento).toBe("function");
      expect(typeof trovaEventoPerId).toBe("function");
      expect(typeof trovaEventiApprovatiPerMese).toBe("function");
      expect(typeof trovaEventiApprovatiFuturi).toBe("function");
      expect(typeof trovaEventiInAttesa).toBe("function");
      expect(typeof aggiornaStatoEventoAtomico).toBe("function");
      expect(typeof aggiornaEvento).toBe("function");
      expect(typeof contaEventiPerStato).toBe("function");
    });

    it("riesporta tutte le funzioni di articoli", () => {
      expect(typeof inserisciArticolo).toBe("function");
      expect(typeof trovaArticoloPerId).toBe("function");
      expect(typeof trovaArticoliApprovati).toBe("function");
      expect(typeof trovaUltimiArticoliGruppo).toBe("function");
      expect(typeof aggiornaArticolo).toBe("function");
      expect(typeof approvaArticoloAtomico).toBe("function");
      expect(typeof rifiutaArticoloAtomico).toBe("function");
      expect(typeof contaArticoliPerStato).toBe("function");
    });

    it("riesporta tutte le funzioni di fotografie", () => {
      expect(typeof inserisciFotografia).toBe("function");
      expect(typeof trovaFotografiaPerId).toBe("function");
      expect(typeof trovaFotografieApprovate).toBe("function");
      expect(typeof trovaUltimeFotografieGruppo).toBe("function");
      expect(typeof aggiornaFotografia).toBe("function");
      expect(typeof approvaFotografiaAtomico).toBe("function");
      expect(typeof rifiutaFotografiaAtomico).toBe("function");
      expect(typeof contaFotografiePerStato).toBe("function");
      expect(typeof trovaFotografieInAttesa).toBe("function");
    });

    it("riesporta tutte le funzioni di immagini_inline", () => {
      expect(typeof inserisciImmagineInline).toBe("function");
      expect(typeof trovaImmaginiPerArticolo).toBe("function");
      expect(typeof eliminaImmagineInline).toBe("function");
    });

    it("riesporta tutte le funzioni di log_moderazione", () => {
      expect(typeof inserisciLogModerazione).toBe("function");
      expect(typeof trovaLogPerEntita).toBe("function");
      expect(typeof trovaLogPerModeratore).toBe("function");
      expect(typeof contaLogPerTipoEntita).toBe("function");
    });
  });
});
