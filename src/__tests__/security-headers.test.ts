/*
  Test isolato degli header di sicurezza restituiti dal middleware.
  Verifica presenza e valore di ogni header su diverse tipologie di richiesta.
*/

import { describe, it, expect, vi } from "vitest";

vi.mock("astro:middleware", () => ({
  defineMiddleware: (fn: (...args: unknown[]) => unknown) => fn,
}));

import type { APIContext } from "astro";
import { onRequest as onRequestRaw } from "@/middleware";
import { creaEnvMock, creaRichiesta, type EnvMock } from "@/__tests__/helpers";

const onRequest = onRequestRaw as unknown as (
  context: APIContext,
  next: () => Promise<Response>
) => Promise<Response>;

const HOST = "test.local";

function creaContext(
  method: string = "GET",
  headers: Record<string, string> = {}
): APIContext {
  const env: EnvMock = creaEnvMock();
  const request = creaRichiesta({
    method,
    url: "https://test.local/api/test",
    headers: { Host: HOST, ...headers },
  });

  return {
    request,
    cookies: {
      get: () => null,
      getAll: () => [],
      set: () => {},
      delete: () => {},
      has: () => false,
    },
    url: new URL(request.url),
    params: {},
    locals: {
      runtime: { env },
      account: null,
    },
    site: new URL("https://test.local"),
    generator: "vitest",
    props: {},
    redirect: (path: string, status?: number) =>
      new Response(null, { status: status ?? 302, headers: { Location: path } }),
    response: new Response(),
    astro: {} as unknown,
  } as unknown as APIContext;
}

function creaNext() {
  return vi.fn(async () => new Response("OK", { status: 200 }));
}

describe("Security Headers - Verifica isolata", () => {
  it("CSP contiene 'self', script-src, style-src, img-src, font-src, connect-src", async () => {
    const res = await onRequest(creaContext(), creaNext());
    const csp = res.headers.get("Content-Security-Policy") ?? "";

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' https://challenges.cloudflare.com");
    expect(csp).not.toContain("script-src 'unsafe-inline'");
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).toContain("font-src 'self' data:");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-src 'self' https://challenges.cloudflare.com");
  });

  it("HSTS ha max-age=63072000 e includeSubDomains", async () => {
    const res = await onRequest(creaContext(), creaNext());
    const hsts = res.headers.get("Strict-Transport-Security") ?? "";
    expect(hsts).toBe("max-age=63072000; includeSubDomains");
  });

  it("X-Content-Type-Options è esattamente 'nosniff'", async () => {
    const res = await onRequest(creaContext(), creaNext());
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("X-Frame-Options è esattamente 'DENY'", async () => {
    const res = await onRequest(creaContext(), creaNext());
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("Referrer-Policy è 'strict-origin-when-cross-origin'", async () => {
    const res = await onRequest(creaContext(), creaNext());
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });

  it("Permissions-Policy disabilita camera, microphone, geolocation", async () => {
    const res = await onRequest(creaContext(), creaNext());
    const pp = res.headers.get("Permissions-Policy") ?? "";
    expect(pp).toBe("camera=(), microphone=(), geolocation=()");
  });

  it("header presenti su richiesta GET", async () => {
    const res = await onRequest(creaContext("GET"), creaNext());
    expect(res.headers.get("Content-Security-Policy")).toBeTruthy();
    expect(res.headers.get("Strict-Transport-Security")).toBeTruthy();
    expect(res.headers.get("X-Content-Type-Options")).toBeTruthy();
    expect(res.headers.get("X-Frame-Options")).toBeTruthy();
    expect(res.headers.get("Referrer-Policy")).toBeTruthy();
    expect(res.headers.get("Permissions-Policy")).toBeTruthy();
  });

  it("header presenti su richiesta POST con Origin valido", async () => {
    const res = await onRequest(
      creaContext("POST", { Origin: "https://test.local" }),
      creaNext()
    );
    expect(res.headers.get("Content-Security-Policy")).toBeTruthy();
    expect(res.headers.get("Strict-Transport-Security")).toBeTruthy();
  });

  it("header presenti su richiesta OPTIONS (preflight)", async () => {
    const res = await onRequest(creaContext("OPTIONS"), creaNext());
    expect(res.headers.get("Content-Security-Policy")).toBeTruthy();
  });

  it("header presenti su risposta 404 del next handler", async () => {
    const next = vi.fn(async () => new Response("Not Found", { status: 404 }));
    const res = await onRequest(creaContext("GET"), next);
    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Security-Policy")).toBeTruthy();
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("header presenti su risposta 500 del next handler", async () => {
    const next = vi.fn(async () => new Response("Internal Error", { status: 500 }));
    const res = await onRequest(creaContext("GET"), next);
    expect(res.status).toBe(500);
    expect(res.headers.get("Content-Security-Policy")).toBeTruthy();
  });
});
