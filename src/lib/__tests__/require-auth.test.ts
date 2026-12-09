/*
  Test unitari per src/lib/auth/require-auth.ts
  Copre: requireAuth, ottieniAccountDaLocals, haRuolo.
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  requireAuth,
  ottieniAccountDaLocals,
  haRuolo,
} from "@/lib/auth/require-auth";
import { creaAccountMock } from "@/__tests__/helpers";
import type { AccountPubblico } from "@/types";

describe("require-auth", () => {
  let originalGithubPages: string | undefined;

  beforeEach(() => {
    originalGithubPages = (import.meta as any).env?.GITHUB_PAGES;
    if ((import.meta as any).env) {
      (import.meta as any).env.GITHUB_PAGES = "false";
    }
    // process.env.GITHUB_PAGES non è impostato in test: ok
    delete (process as any).env?.GITHUB_PAGES;
  });

  afterEach(() => {
    if ((import.meta as any).env) {
      (import.meta as any).env.GITHUB_PAGES = originalGithubPages ?? "false";
    }
  });

  describe("requireAuth", () => {
    it("senza account lancia Response 302 redirect a /login", () => {
      expect(() =>
        requireAuth({ account: null } as unknown as App.Locals)
      ).toThrow(Response);

      try {
        requireAuth({ account: null } as unknown as App.Locals);
      } catch (e) {
        const response = e as Response;
        expect(response.status).toBe(302);
        expect(response.headers.get("Location")).toBe("/login");
      }
    });

    it("con account disattivato lancia redirect a /login?motivo=account_disattivato", () => {
      const account = creaAccountMock({ stato: "disattivato" });
      expect(() =>
        requireAuth({ account } as unknown as App.Locals)
      ).toThrow(Response);

      try {
        requireAuth({ account } as unknown as App.Locals);
      } catch (e) {
        const response = e as Response;
        expect(response.status).toBe(302);
        expect(response.headers.get("Location")).toBe(
          "/login?motivo=account_disattivato"
        );
      }
    });

    it("con ruolo insufficiente lancia Response 403 JSON", () => {
      const account = creaAccountMock({ ruolo: "moderatore_gruppo" });
      expect(() =>
        requireAuth(
          { account } as unknown as App.Locals,
          "super_admin"
        )
      ).toThrow(Response);

      try {
        requireAuth(
          { account } as unknown as App.Locals,
          "super_admin"
        );
      } catch (e) {
        const response = e as Response;
        expect(response.status).toBe(403);
        expect(response.headers.get("Content-Type")).toBe("application/json");
      }
    });

    it("con ruolo insufficiente il body JSON contiene errore e codice", async () => {
      const account = creaAccountMock({ ruolo: "moderatore_gruppo" });
      try {
        requireAuth({ account } as unknown as App.Locals, "referente_principale");
        throw new Error("dovrebbe lanciare");
      } catch (e) {
        const response = e as Response;
        const body = (await response.json()) as { errore: string; codice: string };
        expect(body.errore).toBe("Permessi insufficienti");
        expect(body.codice).toBe("PERMESSI_INSUFFICIENTI");
      }
    });

    it("con ruolo corretto ritorna l'account", () => {
      const account = creaAccountMock({ ruolo: "super_admin" });
      const result = requireAuth(
        { account } as unknown as App.Locals,
        "super_admin"
      );
      expect(result).toEqual(account);
    });

    it("senza ruolo minimo richiesto ritorna l'account se autenticato", () => {
      const account = creaAccountMock({ ruolo: "moderatore_gruppo" });
      const result = requireAuth({ account } as unknown as App.Locals);
      expect(result).toEqual(account);
    });

    it("super_admin soddisfa tutti i ruoli minimi", () => {
      const account = creaAccountMock({ ruolo: "super_admin" });
      expect(
        requireAuth({ account } as unknown as App.Locals, "referente_principale")
      ).toEqual(account);
      expect(
        requireAuth({ account } as unknown as App.Locals, "moderatore_gruppo")
      ).toEqual(account);
    });

    it("referente_principale non soddisfa super_admin ma soddisfa moderatore_gruppo", () => {
      const account = creaAccountMock({ ruolo: "referente_principale" });

      // Soddisfa moderatore_gruppo
      expect(
        requireAuth({ account } as unknown as App.Locals, "moderatore_gruppo")
      ).toEqual(account);

      // Non soddisfa super_admin
      expect(() =>
        requireAuth({ account } as unknown as App.Locals, "super_admin")
      ).toThrow(Response);
    });

    it("in modalità GitHub Pages ritorna account demo (branch GITHUB_PAGES)", () => {
      // Imposta GITHUB_PAGES = "true" tramite vi.stubEnv
      vi.stubEnv("GITHUB_PAGES", "true");

      const account = requireAuth({
        account: null,
        runtime: {
          env: {
            AMBIENTE: "demo",
          },
        },
      } as unknown as App.Locals);
      expect(account.id).toBe(999);
      expect(account.nome).toBe("Admin");
      expect(account.cognome).toBe("Demo");
      expect(account.email).toBe("admin@astroabruzzo.it");
      expect(account.ruolo).toBe("super_admin");
      expect(account.id_gruppo).toBeNull();
      expect(account.stato).toBe("attivo");
    });

    it("in modalità GitHub Pages ritorna account demo anche con ruolo richiesto", () => {
      vi.stubEnv("GITHUB_PAGES", "true");

      const account = requireAuth(
        {
          account: null,
          runtime: {
            env: {
              AMBIENTE: "demo",
            },
          },
        } as unknown as App.Locals,
        "super_admin"
      );
      expect(account.id).toBe(999);
    });
  });

  // -------------------------------------------------------------------------
  // Copertura rami BASE_URL custom (linee 47 e 56)
  // -------------------------------------------------------------------------

  describe("requireAuth - BASE_URL custom per redirect", () => {
    let baseUrlOriginale: string;

    beforeEach(() => {
      baseUrlOriginale = (import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL;
    });

    afterEach(() => {
      // Ripristina il BASE_URL originale per non inquinare gli altri test
      vi.stubEnv("BASE_URL", baseUrlOriginale);
    });

    it("senza account lancia redirect a /login prefissato con BASE_URL custom (line 47)", () => {
      vi.stubEnv("BASE_URL", "/subpath/");

      try {
        requireAuth({ account: null } as unknown as App.Locals);
        throw new Error("dovrebbe lanciare Response");
      } catch (e) {
        const response = e as Response;
        expect(response.status).toBe(302);
        // Il redirect deve includere il BASE_URL custom normalizzato
        // (senza slash finale, per evitare doppi slash nell'URL).
        expect(response.headers.get("Location")).toBe("/subpath/login");
      }
    });

    it("account disattivato lancia redirect a /login?motivo=... prefissato con BASE_URL custom (line 56)", () => {
      vi.stubEnv("BASE_URL", "/subpath/");
      const account = creaAccountMock({ stato: "disattivato" });

      try {
        requireAuth({ account } as unknown as App.Locals);
        throw new Error("dovrebbe lanciare Response");
      } catch (e) {
        const response = e as Response;
        expect(response.status).toBe(302);
        expect(response.headers.get("Location")).toBe(
          "/subpath/login?motivo=account_disattivato"
        );
      }
    });
  });

  describe("ottieniAccountDaLocals", () => {
    it("ritorna l'account se presente e attivo", () => {
      const account = creaAccountMock();
      const result = ottieniAccountDaLocals({
        account,
      } as unknown as App.Locals);
      expect(result).toEqual(account);
    });

    it("ritorna null se account manca", () => {
      expect(
        ottieniAccountDaLocals({ account: null } as unknown as App.Locals)
      ).toBeNull();
    });

    it("ritorna null se account disattivato", () => {
      const account = creaAccountMock({ stato: "disattivato" });
      expect(
        ottieniAccountDaLocals({ account } as unknown as App.Locals)
      ).toBeNull();
    });
  });

  describe("haRuolo", () => {
    it("ritorna true se account ha ruolo >= richiesto (uguale)", () => {
      const account: AccountPubblico = creaAccountMock({ ruolo: "super_admin" });
      expect(haRuolo(account, "super_admin")).toBe(true);
    });

    it("ritorna true se account ha ruolo > richiesto", () => {
      const account: AccountPubblico = creaAccountMock({ ruolo: "super_admin" });
      expect(haRuolo(account, "moderatore_gruppo")).toBe(true);
    });

    it("ritorna false se account ha ruolo < richiesto", () => {
      const account: AccountPubblico = creaAccountMock({
        ruolo: "moderatore_gruppo",
      });
      expect(haRuolo(account, "super_admin")).toBe(false);
    });

    it("referente_principale soddisfa moderatore_gruppo ma non super_admin", () => {
      const account: AccountPubblico = creaAccountMock({
        ruolo: "referente_principale",
      });
      expect(haRuolo(account, "moderatore_gruppo")).toBe(true);
      expect(haRuolo(account, "referente_principale")).toBe(true);
      expect(haRuolo(account, "super_admin")).toBe(false);
    });
  });
});
