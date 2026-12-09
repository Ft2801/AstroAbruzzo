/*
  Endpoint POST /api/auth/login

  Riceve email e password, verifica le credenziali, crea una sessione,
  imposta il cookie e restituisce il ruolo dell'utente.

  Rate limiting: max 5 tentativi falliti per IP in 15 minuti.
  Il rate limiter è in memoria (per-istanza Worker): vedi il commento
  in src/lib/auth/rate-limiter.ts per i limiti architetturali.

  Scelta di design: il login NON richiede Cloudflare Turnstile. L'attacco
  brute-force è già mitigato dal rate limiter in-memory (5 tentativi/15 min
  per IP con blocco di 15 minuti al superamento), che è sufficiente per
  impedire enumeration delle password su singolo IP. Turnstile è riservato
  ai form pubblici senza autenticazione (es. iscrizione gruppo) dove non
  esiste un contesto di sessione e nessun altro meccanismo di limitazione
  è applicabile.

  Risposte:
  - 200: { ruolo: string } + Set-Cookie
  - 400: { errore: string, codice: string } - dati mancanti
  - 401: { errore: string, codice: string } - credenziali errate
  - 429: { errore: string, codice: string, riprova_tra_secondi: number } - rate limit
  - 500: errore interno
*/

import type { APIRoute } from "astro";
import {
  verificaPassword,
  generaTokenSessione,
  hashTokenSessione,
  calcolaScadenzaSessione,
  costruisciCookieSessione,
  secondiRimanentiDiBlocco,
  registraTentativoFallito,
  azzeraContatoreTentativi,
  pulisciVociScadute,
  HASH_DEMO_ADMIN_NOTO,
} from "@/lib/auth";
import { trovaAccountPerEmail, inserisciSessione, eliminaSessioniAccount } from "@/lib/db";

/*
  Lunghezza massima della password accettata in input. Limite di difesa
  contro DoS su Argon2id: l'algoritmo elabora l'intera password, quindi
  un input molto lungo (es. 100MB) può causare memory exhaustion nel
  Worker prima ancora dell'hashing. 1024 byte sono ampiamente sufficienti
  per qualsiasi password reale.
*/
const LUNGHEZZA_MAX_PASSWORD = 128;

function rispostaErrore(
  stato: number,
  messaggio: string,
  codice: string,
  extra?: Record<string, unknown>
): Response {
  return new Response(
    JSON.stringify({ errore: messaggio, codice, ...extra }),
    {
      status: stato,
      headers: { "Content-Type": "application/json" },
    }
  );
}

export const POST: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime?.env;
  if (!env) {
    return rispostaErrore(503, "Servizio non disponibile", "RUNTIME_NON_DISPONIBILE");
  }

  // Pulizia voci scadute nella Map del rate limiter (manutenzione leggera)
  pulisciVociScadute();

  // Determina l'IP del client
  // CF-Connecting-IP è l'header impostato da Cloudflare con l'IP reale
  const ip =
    request.headers.get("CF-Connecting-IP") ??
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
    "sconosciuto";

  // Verifica rate limiting
  const secondiBloccato = secondiRimanentiDiBlocco(ip);
  if (secondiBloccato > 0) {
    return rispostaErrore(
      429,
      `Troppi tentativi falliti. Riprova tra ${secondiBloccato} secondi.`,
      "RATE_LIMIT_SUPERATO",
      { riprova_tra_secondi: secondiBloccato }
    );
  }

  // Validazione Content-Type: l'endpoint accetta solo application/json.
  // request.json() parsa il body indipendentemente dall'header Content-Type,
  // quindi un controllo esplicito è necessario come difesa in profondità.
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return rispostaErrore(400, "Content-Type non valido", "CONTENT_TYPE_NON_VALIDO");
  }

  // Leggi il corpo della richiesta
  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return rispostaErrore(400, "Corpo della richiesta non valido", "JSON_NON_VALIDO");
  }

  if (typeof corpo !== "object" || corpo === null) {
    return rispostaErrore(400, "Corpo della richiesta non valido", "CORPO_NON_VALIDO");
  }

  const { email, password } = corpo as Record<string, unknown>;

  if (typeof email !== "string" || email.trim() === "") {
    return rispostaErrore(400, "Email mancante", "EMAIL_MANCANTE");
  }

  // Limite superiore di lunghezza per l'email (RFC 5321: 254 caratteri).
  // Previene invio di stringhe enormi alla query D1.
  if (email.length > 254) {
    return rispostaErrore(400, "Email troppo lunga", "EMAIL_TROPPO_LUNGA");
  }

  if (typeof password !== "string" || password === "") {
    return rispostaErrore(400, "Password mancante", "PASSWORD_MANCANTE");
  }

  // Limite superiore di lunghezza per prevenire DoS su Argon2id.
  if (password.length > LUNGHEZZA_MAX_PASSWORD) {
    return rispostaErrore(400, "Password troppo lunga", "PASSWORD_TROPPO_LUNGA");
  }

  const emailNormalizzata = email.trim().toLowerCase();

  const db = env.DB as D1Database;

  // Cerca l'account nel database
  const account = await trovaAccountPerEmail(db, emailNormalizzata);

  // Rifiuta il login con il demo admin noto in produzione: la migrazione
  // 0014 inserisce un account demo (id=999) con hash documentato nel repo.
  // In produzione l'account non deve essere utilizzabile, anche se la
  // migrazione è stata applicata per errore.
  //
  // Il controllo avviene dopo la verifica Argon2 per evitare un oracolo di
  // timing: se ritornassimo subito 401 senza eseguire Argon2, un attaccante
  // potrebbe distinguere l'account demo (risposta rapida) da un account
  // inesistente (risposta lenta dopo Argon2 sul hash fittizio). Eseguendo
  // sempre la verifica, i tempi di risposta sono uniformi.
  const isDemoAdminInProduzione =
    env.AMBIENTE === "produzione" &&
    account?.id === 999 &&
    account.hash_password === HASH_DEMO_ADMIN_NOTO;

  // Verifica password anche se l'account non esiste (timing attack mitigation).
  // Se l'account non esiste usiamo un hash Argon2id valido (stesso formato di
  // un hash reale: salt 16 byte, output 32 byte) per mantenere tempi di
  // risposta uniformi e non rivelare se l'email è registrata o meno.
  const HASH_FITTIZIO =
    "$argon2id$v=19$m=65536,t=3,p=1$olMvkPgzQIHRtZ77QoKEXQ$DW+ClYL8lPT5YiUVegNQX9txtNimG1mGs9cGj0ZJIXM";

  const hashDaVerificare = account?.hash_password ?? HASH_FITTIZIO;
  const passwordCorretta = await verificaPassword(password, hashDaVerificare);

  if (isDemoAdminInProduzione) {
    registraTentativoFallito(ip);
    console.error("Tentativo di login con account demo id=999 in produzione bloccato.");
    return rispostaErrore(401, "Credenziali non valide", "CREDENZIALI_NON_VALIDE");
  }

  if (!account || !passwordCorretta) {
    registraTentativoFallito(ip);
    return rispostaErrore(401, "Credenziali non valide", "CREDENZIALI_NON_VALIDE");
  }

  if (account.stato === "disattivato") {
    // Account disattivato: registriamo comunque il tentativo nel rate limiter
    // per evitare che un attaccante possa usare la distinzione tra "credenziali
    // errate" e "account disattivato" come oracolo per enumerare account
    // disattivati senza essere soggetto al rate limiting. La risposta ritorna
    // lo stesso codice e lo stesso messaggio delle credenziali errate, in modo
    // da non rivelare al client se l'account esiste ed è disattivato oppure se
    // la password è semplicemente sbagliata. Il log server-side mantiene
    // traccia dell'evento per eventuale telemetria interna.
    registraTentativoFallito(ip);
    console.error(`Login su account disattivato id=${account.id} bloccato.`);
    return rispostaErrore(401, "Credenziali non valide", "CREDENZIALI_NON_VALIDE");
  }

  // Login riuscito: azzera il contatore di tentativi falliti
  azzeraContatoreTentativi(ip);

  // Session rotation: invalida tutte le sessioni precedenti dell'account
  // per prevenire session fixation (un cookie rubato prima del login
  // non è più valido dopo il login).
  await eliminaSessioniAccount(db, account.id).catch(() => {
    // Best-effort: non bloccare il login se la pulizia fallisce
  });

  // Crea la nuova sessione
  // Il token grezzo va al client nel cookie; nel DB salviamo SHA-256(token)
  // per prevenire uso diretto in caso di leak del database.
  const token = generaTokenSessione();
  const tokenHash = await hashTokenSessione(token);
  const scadenza = calcolaScadenzaSessione();

  try {
    await inserisciSessione(db, {
      id: tokenHash,
      id_account: account.id,
      scade_il: scadenza,
    });
  } catch (errore) {
    console.error("Errore creazione sessione:", errore);
    return rispostaErrore(500, "Errore interno durante il login", "ERRORE_SESSIONE");
  }

  // Costruisci il cookie con il token grezzo (non l'hash)
  const valoreCookie = costruisciCookieSessione(token, scadenza);

  return new Response(
    JSON.stringify({ ruolo: account.ruolo }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Set-Cookie": valoreCookie,
      },
    }
  );
};
