/*
  Helper requireAuth: verifica la sessione e il ruolo minimo richiesto.
  
  Uso nelle pagine Astro (frontmatter):
    const account = requireAuth(Astro.locals);
    // oppure con ruolo minimo:
    const account = requireAuth(Astro.locals, "super_admin");
  
  Se la sessione non è valida, lancia un redirect a /login.
  Se il ruolo non è sufficiente, lancia una risposta 403.
  
  Il throw di Response è il meccanismo Astro per redirect e risposte
  dai frontmatter delle pagine.
*/

import type { AccountPubblico, RuoloAccount } from "@/types";
import { GERARCHIA_RUOLI } from "@/types";

/*
  Calcola il prefisso base per i redirect rimuovendo l'eventuale slash
  finale da BASE_URL. Astro imposta BASE_URL a "/" di default, ma quando
  la build viene pubblicata con un base path (es. "/AstroAbruzzo/"), il
  trailing slash genererebbe URL con doppio slash ("/AstroAbruzzo//login")
  se concatenato direttamente. Questa utility normalizza il valore una
  volta sola e lo rende sicuro da interpolare con path che iniziano per "/".
*/
function calcolaBaseUrl(): string {
  const baseUrl = import.meta.env.BASE_URL;
  if (!baseUrl || baseUrl === "/") return "";
  return baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
}

/*
  Verifica che l'account in locals abbia almeno il ruolo richiesto.
  Lancia redirect o 403 se la verifica fallisce.
  Restituisce l'account verificato se tutto è ok.
*/
export function requireAuth(
  locals: App.Locals,
  ruoloMinimo?: RuoloAccount
): AccountPubblico {
  // Bypass per la build statica su GitHub Pages: iniettiamo un account
  // super_admin fittizio per consentire la navigazione della demo.
  // Default-deny: il bypass si attiva SOLO se AMBIENTE è esplicitamente
  // impostato a un valore non-produzione (sviluppo o demo). Se AMBIENTE
  // è assente o impostato a "produzione", il bypass NON si attiva: questo
  // previene che una misconfigurazione (GITHUB_PAGES=true in produzione
  // senza AMBIENTE impostato) conceda super_admin a chiunque.
  const isGithubPages =
    process.env.GITHUB_PAGES === "true" || import.meta.env.GITHUB_PAGES === "true";
  if (isGithubPages) {
    const ambienteMock = (locals.runtime?.env as unknown as Record<string, string> | undefined)?.AMBIENTE;
    if (ambienteMock === "sviluppo" || ambienteMock === "demo") {
      return {
        id: 999,
        nome: "Admin",
        cognome: "Demo",
        email: "admin@astroabruzzo.it",
        ruolo: "super_admin",
        // id_gruppo null per coerenza con l'invariante del sistema:
        // i super_admin non hanno gruppo associato. Vedi middleware.ts.
        id_gruppo: null,
        stato: "attivo",
        password_cambiata: 1,
        creato_il: "2026-06-23 12:00:00",
        aggiornato_il: "2026-06-23 12:00:00",
      };
    }
  }
  const account = locals.account;

  if (!account) {
    throw new Response(null, {
      status: 302,
      headers: {
        Location: `${calcolaBaseUrl()}/login`,
      },
    });
  }

  if (account.stato === "disattivato") {
    throw new Response(null, {
      status: 302,
      headers: {
        Location: `${calcolaBaseUrl()}/login?motivo=account_disattivato`,
      },
    });
  }

  if (ruoloMinimo !== undefined) {
    const livelloRichiesto = GERARCHIA_RUOLI[ruoloMinimo];
    const livelloAccount = GERARCHIA_RUOLI[account.ruolo];

    if (livelloAccount < livelloRichiesto) {
      throw new Response(
        JSON.stringify({
          errore: "Permessi insufficienti",
          codice: "PERMESSI_INSUFFICIENTI",
        }),
        {
          status: 403,
          headers: { "Content-Type": "application/json" },
        }
      );
    }
  }

  return account;
}

/*
  Versione per gli endpoint API: non lancia redirect ma restituisce null.
  Usata negli endpoint POST/PATCH dove il redirect non ha senso.
*/
export function ottieniAccountDaLocals(
  locals: App.Locals
): AccountPubblico | null {
  const account = locals.account;
  if (!account || account.stato === "disattivato") return null;
  return account;
}

/*
  Verifica se l'account ha almeno il ruolo richiesto senza lanciare.
  Usata per logica condizionale nelle pagine.
*/
export function haRuolo(
  account: AccountPubblico,
  ruoloMinimo: RuoloAccount
): boolean {
  return GERARCHIA_RUOLI[account.ruolo] >= GERARCHIA_RUOLI[ruoloMinimo];
}
