/*
  Middleware Astro per la verifica della sessione su ogni richiesta.
  Inoltre, se l'ambiente di build è impostato per GitHub Pages, fornisce un D1 mockato.
*/

import { defineMiddleware } from "astro:middleware";
import { leggiTokenSessione, hashTokenSessione } from "@/lib/auth";
import { trovaSessioneValida, eliminaSessione } from "@/lib/db";
import { getMockDataForQuery } from "@/lib/mock-db";
import type { AccountPubblico } from "@/types";

/*
  Calcola il prefisso BASE_URL per i redirect.
  Estratto in funzione separata per testabilità.
  Usa import.meta.env.BASE_URL (inlineato dal bundler) con fallback
  su process.env.ASTRO_BASE_URL per test.
*/
export function calcolaBaseUrl(): string {
  // In test, import.meta.env.BASE_URL è inlineato e non modificabile.
  // Per testare il ramo non-"/", usiamo process.env.ASTRO_BASE_URL come override.
  const baseUrl = process.env.ASTRO_BASE_URL ?? import.meta.env.BASE_URL;
  return baseUrl === "/" ? "" : baseUrl;
}

export const onRequest = defineMiddleware(async (context, next) => {
  context.locals.account = null;

  // Guard di sicurezza: se GITHUB_PAGES=true è attivo in produzione, il
  // middleware assegnerebbe automaticamente l'account super_admin fittizio
  // a tutte le richieste. Questa combinazione è una misconfigurazione
  // pericolosa (chiunque accedesse al sito sarebbe super_admin senza
  // credenziali). Rifiutiamo di avviare il Worker con un errore esplicito.
  // Il flag GITHUB_PAGES è legittimo solo per la build statica del sito
  // demo su GitHub Pages, dove AMBIENTE non è mai "produzione".
  const isGithubPages = process.env.GITHUB_PAGES === "true" || import.meta.env.GITHUB_PAGES === "true";
  const envEarly = context.locals.runtime?.env;
  if (isGithubPages && envEarly?.AMBIENTE === "produzione") {
    console.error("Configurazione non valida: GITHUB_PAGES=true non può essere combinato con AMBIENTE=produzione.");
    return new Response(
      JSON.stringify({
        errore: "Configurazione del servizio non valida",
        codice: "CONFIGURAZIONE_NON_VALIDA",
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  // Se stiamo compilando per GitHub Pages, iniettiamo le risposte mockate
  if (isGithubPages) {
    const mockD1 = {
      prepare(query: string) {
        return {
          bind(...args: any[]) {
            return {
              all() {
                return Promise.resolve({ results: getMockDataForQuery(query, args), success: true, meta: { changes: 0 } });
              },
              first() {
                return Promise.resolve(getMockDataForQuery(query, args)[0] || null);
              },
              run() {
                return Promise.resolve({ success: true, meta: { changes: 0, last_row_id: 1 } });
              }
            };
          },
          all() {
            return Promise.resolve({ results: getMockDataForQuery(query, []), success: true, meta: { changes: 0 } });
          },
          first() {
            return Promise.resolve(getMockDataForQuery(query, [])[0] || null);
          },
          run() {
            return Promise.resolve({ success: true, meta: { changes: 0, last_row_id: 1 } });
          }
        };
      },
      batch(statements: any[]) {
        return Promise.all(statements.map(s => s.all()));
      }
    };

    const mockR2 = {
      async put(_key: string, _value: any, _options?: any) {
        return Promise.resolve();
      },
      async get(_key: string) {
        return Promise.resolve({
          async text() {
            return Promise.resolve("verifica-pipeline-ok");
          },
          async arrayBuffer() {
            return Promise.resolve(new ArrayBuffer(0));
          }
        });
      }
    };

    context.locals.runtime = {
      env: {
        DB: mockD1,
        MEDIA: mockR2,
        AMBIENTE: "demo",
        SITO_DOMINIO: "https://astroabruzzo.it",
        CRON_SECRET: "mock",
        RESEND_API_KEY: "mock",
        EMAIL_MITTENTE: "mock",
        SUPER_ADMIN_EMAIL: "mock",
        TURNSTILE_SITE_KEY: "mock",
        TURNSTILE_SECRET_KEY: "mock"
      }
    } as unknown as App.Locals["runtime"];

    context.locals.account = {
      id: 999,
      nome: "Admin",
      cognome: "Demo",
      email: "admin@astroabruzzo.it",
      ruolo: "super_admin",
      // Invariante del sistema: i super_admin non hanno gruppo associato.
      // L'invariante è validata da /api/admin/account e applicata qui e
      // nel modulo require-auth per coerenza con il seed demo.
      id_gruppo: null,
      stato: "attivo",
      password_cambiata: 1,
      creato_il: "2026-06-23 12:00:00",
      aggiornato_il: "2026-06-23 12:00:00"
    };

    const response = await next();
    return response;
  }

  const env = context.locals.runtime?.env;

  if (env) {
    const token = leggiTokenSessione(context.request);
    if (token) {
      const db = env.DB as D1Database;
      try {
        // Hash del token prima del lookup: il DB salva SHA-256(token), non il token grezzo.
        // Questo previene l'uso diretto di token rubati in caso di leak del database.
        const tokenHash = await hashTokenSessione(token);
        const sessione = await trovaSessioneValida(db, tokenHash);
        if (sessione) {
          if (new Date(sessione.scade_il) <= new Date()) {
            await eliminaSessione(db, tokenHash).catch(() => {});
          } else {
            const rigaAccount = await db
              .prepare(
                `SELECT id, nome, cognome, email, ruolo, id_gruppo, stato, password_cambiata, creato_il, aggiornato_il
                 FROM account WHERE id = ? AND stato = 'attivo'`
              )
              .bind(sessione.id_account)
              .first<AccountPubblico>();

            if (rigaAccount) {
              // Rifiuta l'uso del demo admin noto in produzione: la migrazione
              // 0014 inserisce un account demo con hash documentato nel repo.
              // Se per errore la migrazione viene applicata al database di
              // produzione, l'account non deve essere utilizzabile. La sessione
              // viene invalidata per impedire accessi successivi.
              if (env.AMBIENTE === "produzione" && rigaAccount.id === 999) {
                console.error("Account demo id=999 rilevato in produzione: sessione invalidata.");
                await eliminaSessione(db, tokenHash).catch(() => {});
                context.locals.account = null;
              } else {
                context.locals.account = rigaAccount;

                // Cambio password obbligatorio al primo accesso:
                // se password_cambiata === 0, l'utente deve cambiare la password
                // prima di accedere a qualsiasi pagina (eccetto cambia-password,
                // logout e API). Redirect a /account/cambia-password.
                if (rigaAccount.password_cambiata === 0) {
                  const percorsoCorrente = context.url.pathname;
                  const base = calcolaBaseUrl();
                  const percorsoCambiaPassword = `${base}/account/cambia-password`;
                  const percorsoLogout = `${base}/login`;
                  // Permetti solo gli strettamente necessari al cambio password:
                  // la pagina cambia-password, la pagina di login, l'API di cambio
                  // password e l'API di logout. Qualsiasi altra rotta (incluse le
                  // API) viene bloccata per impedire bypass della policy.
                  const isCambiaPassword = percorsoCorrente === percorsoCambiaPassword;
                  const isLogin = percorsoCorrente === percorsoLogout;
                  const isApiCambiaPassword = percorsoCorrente === `${base}/api/account/cambia-password`;
                  const isApiLogout = percorsoCorrente === `${base}/api/auth/logout`;
                  if (!isCambiaPassword && !isLogin && !isApiCambiaPassword && !isApiLogout) {
                    return context.redirect(percorsoCambiaPassword, 302);
                  }
                }
              }
            } else {
              await eliminaSessione(db, tokenHash).catch(() => {});
            }
          }
        }
      } catch (errore) {
        console.error("Errore middleware autenticazione:", errore);
      }
    }
  }

  // Protezione CSRF: verifica Origin/Referer sui metodi state-changing
  // come difesa aggiuntiva oltre al cookie SameSite=Strict.
  // La verifica avviene PRIMA di next() per bloccare la richiesta
  // prima che raggiunga l'endpoint.
  // I cron endpoint sono invocati da scheduler esterni con solo header
  // Authorization Bearer (nessun Origin/Referer): sono esclusi dalla
  // verifica CSRF e si affidano al confronto a tempo costante del secret.
  const metodiStateChanging = ["POST", "PUT", "PATCH", "DELETE"];
  const base = calcolaBaseUrl();
  const percorsoCorrenteCsrf = context.url.pathname;
  const isCronEndpoint = percorsoCorrenteCsrf.startsWith(`${base}/api/cron/`);
  if (metodiStateChanging.includes(context.request.method) && !isCronEndpoint) {
    const origin = context.request.headers.get("Origin");
    const referer = context.request.headers.get("Referer");
    // Usiamo context.url.host come fonte autorevole per l'host atteso invece
    // dell'header Host, che è client-controllabile e teoricamente
    // manipolabile da un proxy upstream. context.url è costruito dal runtime
    // a partire dalla richiesta, e il suo host rispecchia l'URL pubblico del
    // Worker come esposto dal runtime Cloudflare.
    const host = context.url.host;

    // Se entrambi assenti, blocca (i browser moderni inviano Origin su POST)
    if (!origin && !referer) {
      return new Response(
        JSON.stringify({ errore: "Richiesta non autorizzata: header Origin mancante", codice: "CSRF_ORIGIN_MANCANTE" }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      );
    }

    // Verifica che Origin o Referer corrisponda al host corrente.
    // new URL() può lanciare su valori non validi (es. la stringa "null"
    // inviata da alcune richieste cross-origin o da client non standard):
    // in tal caso trattiamo l'header come non attendibile (403).
    let urlOrigin: URL | null = null;
    let urlReferer: URL | null = null;
    try {
      urlOrigin = origin ? new URL(origin) : null;
    } catch {
      return new Response(
        JSON.stringify({ errore: "Richiesta non autorizzata: origine non valida", codice: "CSRF_ORIGIN_NON_VALIDO" }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      );
    }
    try {
      urlReferer = referer ? new URL(referer) : null;
    } catch {
      return new Response(
        JSON.stringify({ errore: "Richiesta non autorizzata: referer non valido", codice: "CSRF_REFERER_NON_VALIDO" }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      );
    }

    if (urlOrigin && urlOrigin.host !== host) {
      return new Response(
        JSON.stringify({ errore: "Richiesta non autorizzata: origine non valida", codice: "CSRF_ORIGIN_NON_VALIDO" }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      );
    }

    if (urlReferer && urlReferer.host !== host) {
      return new Response(
        JSON.stringify({ errore: "Richiesta non autorizzata: referer non valido", codice: "CSRF_REFERER_NON_VALIDO" }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      );
    }
  }

  const response = await next();

  // Aggiunta degli header di sicurezza
  // script-src non include 'unsafe-inline': tutti gli script client-side
  // sono bundle esterni gestiti da Astro/Svelte. I valori dinamici lato
  // client vengono passati tramite attributi data- letti da script esterni.
  response.headers.set(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self' https://challenges.cloudflare.com"
  );
  response.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

  return response;
});
