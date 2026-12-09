/*
  Test di integrazione per POST /api/auth/logout
*/

import { describe, it, expect, afterEach } from "vitest";
import { POST } from "@/pages/api/auth/logout";
import { NOME_COOKIE } from "@/lib/auth";
import {
  creaD1Mock,
  creaEnvMock,
  eseguiAPIRoute,
  verificaRispostaJSON,
} from "@/__tests__/helpers";

describe("POST /api/auth/logout", () => {
  it("logout con token valido ritorna 200 e cookie di eliminazione", async () => {
    const db = creaD1Mock({
      defaultRun: { success: true, meta: { changes: 1 } },
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/logout",
      cookies: { [NOME_COOKIE]: "token-test-123" },
      env: creaEnvMock({ DB: db }),
    });

    expect(risposta.status).toBe(200);
    const corpo = (await risposta.json()) as Record<string, unknown>;
    expect(corpo.ok).toBe(true);

    const cookie = risposta.headers.get("Set-Cookie");
    expect(cookie).toBeTruthy();
    expect(cookie).toContain(`${NOME_COOKIE}=`);
    expect(cookie).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Strict");
  });

  it("logout senza token è idempotente (200)", async () => {
    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/logout",
      // Nessun cookie
      env: creaEnvMock(),
    });

    await verificaRispostaJSON(risposta, 200, { ok: true });

    // Verifica che il cookie di eliminazione sia comunque restituito
    const cookie = risposta.headers.get("Set-Cookie");
    expect(cookie).toBeTruthy();
    expect(cookie).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  });

  it("logout con errore DB ritorna 200 (best-effort)", async () => {
    const db = creaD1Mock({
      errore: new Error("Connessione DB persa"),
    });

    const risposta = await eseguiAPIRoute(POST, {
      method: "POST",
      url: "https://test.local/api/auth/logout",
      cookies: { [NOME_COOKIE]: "token-test-123" },
      env: creaEnvMock({ DB: db }),
    });

    // L'errore DB è gestito best-effort: ritorna 200 comunque
    await verificaRispostaJSON(risposta, 200, { ok: true });
  });
});
