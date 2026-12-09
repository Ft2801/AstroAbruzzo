/*
  Test unitari per src/lib/turnstile.ts
  Copre: verificaTurnstile con vari scenari (config, token, fetch mock).
*/

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { verificaTurnstile } from "@/lib/turnstile";

describe("turnstile", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("verificaTurnstile", () => {
    it("secret key vuota ritorna errore di configurazione", async () => {
      const risultato = await verificaTurnstile("", "tokenValido");
      expect(risultato.ok).toBe(false);
      expect(risultato.errore).toBe("Configurazione anti-bot non disponibile");
    });

    it("secret key solo spazi ritorna errore di configurazione", async () => {
      const risultato = await verificaTurnstile("   ", "tokenValido");
      expect(risultato.ok).toBe(false);
      expect(risultato.errore).toBe("Configurazione anti-bot non disponibile");
    });

    it("token vuoto ritorna errore token mancante", async () => {
      const risultato = await verificaTurnstile("secretKey", "");
      expect(risultato.ok).toBe(false);
      expect(risultato.errore).toBe("Token anti-bot mancante");
    });

    it("token solo spazi ritorna errore token mancante", async () => {
      const risultato = await verificaTurnstile("secretKey", "   ");
      expect(risultato.ok).toBe(false);
      expect(risultato.errore).toBe("Token anti-bot mancante");
    });

    it("mock fetch con success: true ritorna ok: true", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      });

      const risultato = await verificaTurnstile("secretKey", "tokenValido");
      expect(risultato.ok).toBe(true);
      expect(risultato.errore).toBeUndefined();
    });

    it("mock fetch con success: true e ip passa remoteip nel corpo", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      });

      await verificaTurnstile("secretKey", "tokenValido", "1.2.3.4");

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const callArgs = fetchMock.mock.calls[0]!;
      const body = callArgs[1].body;
      expect(body).toContain("remoteip=1.2.3.4");
    });

    it("mock fetch con success: false ritorna ok: false con errore", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({
          success: false,
          "error-codes": ["invalid-input-response"],
        }),
      });

      const risultato = await verificaTurnstile("secretKey", "tokenInvalido");
      expect(risultato.ok).toBe(false);
      expect(risultato.errore).toBe("Verifica anti-bot fallita. Riprova.");
    });

    it("mock fetch con success: false senza error-codes non lancia", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ success: false }),
      });

      const risultato = await verificaTurnstile("secretKey", "tokenInvalido");
      expect(risultato.ok).toBe(false);
      expect(risultato.errore).toBe("Verifica anti-bot fallita. Riprova.");
    });

    it("mock fetch che lancia errore di rete ritorna ok: false", async () => {
      fetchMock.mockRejectedValue(new Error("Network error"));

      const risultato = await verificaTurnstile("secretKey", "tokenValido");
      expect(risultato.ok).toBe(false);
      expect(risultato.errore).toBe(
        "Errore di rete durante la verifica anti-bot"
      );
    });

    it("mock fetch che lancia generico (non Error) ritorna errore di rete", async () => {
      fetchMock.mockRejectedValue("qualcosa di strano");

      const risultato = await verificaTurnstile("secretKey", "tokenValido");
      expect(risultato.ok).toBe(false);
      // Per turnstile.ts, qualsiasi errore di catch ritorna lo stesso messaggio
      expect(risultato.errore).toBe("Errore di rete durante la verifica anti-bot");
    });

    it("mock fetch con HTTP 500 ritorna errore generico", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 500,
      });

      const risultato = await verificaTurnstile("secretKey", "tokenValido");
      expect(risultato.ok).toBe(false);
      expect(risultato.errore).toBe("Errore durante la verifica anti-bot");
    });

    it("mock fetch con HTTP 429 ritorna errore generico", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 429,
      });

      const risultato = await verificaTurnstile("secretKey", "tokenValido");
      expect(risultato.ok).toBe(false);
      expect(risultato.errore).toBe("Errore durante la verifica anti-bot");
    });

    it("usa metodo POST con Content-Type corretto", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ success: true }),
      });

      await verificaTurnstile("secretKey", "tokenValido");

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [, options] = fetchMock.mock.calls[0]!;
      expect(options.method).toBe("POST");
      expect(options.headers["Content-Type"]).toBe(
        "application/x-www-form-urlencoded"
      );
    });
  });
});
