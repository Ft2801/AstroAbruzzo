/*
  Endpoint POST /api/account/cambia-password
  
  Accessibile all'account autenticato su sé stesso.
  Richiede la password attuale per conferma.
  
  Risposte:
  - 200: { ok: true }
  - 400: dati mancanti o password troppo corta
  - 401: non autenticato o password attuale errata
  - 500: errore interno
*/

import type { APIRoute } from "astro";
import {
  ottieniAccountDaLocals,
  hashPassword,
  verificaPassword,
  leggiTokenSessione,
  hashTokenSessione,
  calcolaScadenzaSessione,
  secondiRimanentiDiBlocco,
  registraTentativoFallito,
  azzeraContatoreTentativi,
  pulisciVociScadute,
} from "@/lib/auth";
import {
  trovaAccountPerId,
  aggiornaPassword,
  eliminaSessioniAccount,
  inserisciSessione,
} from "@/lib/db";

/*
  Lunghezza massima della password attuale accettata in input. Limite di
  difesa contro DoS su Argon2id: l'algoritmo elabora l'intera password,
  quindi un input molto lungo può causare memory exhaustion nel Worker.
  Coerente con il limite applicato all'endpoint di login (128 caratteri):
  la password attuale viene verificata tramite Argon2id allo stesso modo
  della password al login, quindi deve avere lo stesso limite superiore.
*/
const LUNGHEZZA_MAX_PASSWORD_ATTUALE = 128;

function rispostaErrore(stato: number, messaggio: string, codice: string): Response {
  return new Response(JSON.stringify({ errore: messaggio, codice }), {
    status: stato,
    headers: { "Content-Type": "application/json" },
  });
}

export const POST: APIRoute = async ({ request, locals }) => {
  const account = ottieniAccountDaLocals(locals);
  if (!account) {
    return rispostaErrore(401, "Autenticazione richiesta", "NON_AUTENTICATO");
  }

  const env = locals.runtime?.env;
  if (!env) {
    return rispostaErrore(503, "Servizio non disponibile", "RUNTIME_NON_DISPONIBILE");
  }

  // Pulizia voci scadute nella Map del rate limiter (manutenzione leggera)
  pulisciVociScadute();

  // Determina l'IP del client per il rate limiting (5 tentativi / 15 minuti)
  const ip =
    request.headers.get("CF-Connecting-IP") ??
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
    "sconosciuto";

  const secondiBloccato = secondiRimanentiDiBlocco(ip);
  if (secondiBloccato > 0) {
    return rispostaErrore(
      429,
      `Troppi tentativi falliti. Riprova tra ${secondiBloccato} secondi.`,
      "RATE_LIMIT_SUPERATO"
    );
  }

  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return rispostaErrore(400, "Corpo della richiesta non valido", "JSON_NON_VALIDO");
  }

  if (typeof corpo !== "object" || corpo === null) {
    return rispostaErrore(400, "Corpo della richiesta non valido", "CORPO_NON_VALIDO");
  }

  const { password_attuale, password_nuova } = corpo as Record<string, unknown>;

  if (typeof password_attuale !== "string" || password_attuale === "") {
    return rispostaErrore(400, "Password attuale mancante", "PASSWORD_ATTUALE_MANCANTE");
  }

  // Limite superiore di lunghezza per prevenire DoS su Argon2id durante
  // la verifica della password attuale.
  if (password_attuale.length > LUNGHEZZA_MAX_PASSWORD_ATTUALE) {
    return rispostaErrore(400, "Password attuale troppo lunga", "PASSWORD_ATTUALE_TROPPO_LUNGA");
  }

  if (typeof password_nuova !== "string" || password_nuova === "") {
    return rispostaErrore(400, "Nuova password mancante", "PASSWORD_NUOVA_MANCANTE");
  }

  if (password_nuova.length < 8) {
    return rispostaErrore(400, "La nuova password deve essere di almeno 8 caratteri", "PASSWORD_TROPPO_CORTA");
  }

  if (password_nuova.length > 128) {
    return rispostaErrore(400, "La nuova password è troppo lunga (massimo 128 caratteri)", "PASSWORD_TROPPO_LUNGA");
  }

  // Validazione complessità password: almeno una maiuscola, una minuscola,
  // una cifra e un carattere speciale
  if (!/[A-Z]/.test(password_nuova)) {
    return rispostaErrore(400, "La password deve contenere almeno una lettera maiuscola", "PASSWORD_SENZA_MAIUSCOLA");
  }
  if (!/[a-z]/.test(password_nuova)) {
    return rispostaErrore(400, "La password deve contenere almeno una lettera minuscola", "PASSWORD_SENZA_MINUSCOLA");
  }
  if (!/[0-9]/.test(password_nuova)) {
    return rispostaErrore(400, "La password deve contenere almeno una cifra", "PASSWORD_SENZA_CIFRA");
  }
  if (!/[^A-Za-z0-9]/.test(password_nuova)) {
    return rispostaErrore(400, "La password deve contenere almeno un carattere speciale", "PASSWORD_SENZA_SPECIALE");
  }

  // La nuova password non deve essere uguale a quella attuale
  if (password_attuale === password_nuova) {
    return rispostaErrore(400, "La nuova password non può essere uguale a quella attuale", "PASSWORD_IDENTICA");
  }

  const db = env.DB as D1Database;

  // Carica l'account completo (con hash_password) per la verifica
  const accountCompleto = await trovaAccountPerId(db, account.id);
  if (!accountCompleto) {
    return rispostaErrore(401, "Account non trovato", "ACCOUNT_NON_TROVATO");
  }

  const passwordCorretta = await verificaPassword(password_attuale, accountCompleto.hash_password);
  if (!passwordCorretta) {
    registraTentativoFallito(ip);
    return rispostaErrore(401, "Password attuale non corretta", "PASSWORD_ATTUALE_ERRATA");
  }

  const nuovoHash = await hashPassword(password_nuova);

  try {
    await aggiornaPassword(db, account.id, nuovoHash);
  } catch (errore) {
    console.error("Errore aggiornamento password:", errore);
    return rispostaErrore(500, "Errore durante l'aggiornamento della password", "ERRORE_AGGIORNAMENTO");
  }

  // Cambio password riuscito: azzera il contatore dei tentativi falliti.
  // Spostato dopo l'aggiornamento effettivo della password per evitare che
  // un fallimento del DB lasci il contatore azzerato consentendo ulteriori
  // tentativi senza rate limiting.
  azzeraContatoreTentativi(ip);

  // Invalida tutte le sessioni esistenti (eccetto quella corrente) per forzare re-login
  // degli altri dispositivi. Questo previene che un cookie rubato resti valido.
  // La cancellazione delle sessioni è gestita in modalità best-effort: se fallisce
  // per un errore transitorio del DB, la password è comunque stata aggiornata e
  // l'utente viene informato con un avviso. Le sessioni precedenti scadranno
  // naturalmente alla loro scadenza (30 giorni).
  const tokenCorrente = leggiTokenSessione(request);
  let avvisoSessioni: string | undefined;
  try {
    await eliminaSessioniAccount(db, account.id);
  } catch (errore) {
    console.error("Errore eliminazione sessioni dopo cambio password:", errore);
    avvisoSessioni =
      "La password è stata aggiornata ma non è stato possibile invalidare le sessioni esistenti sugli altri dispositivi. Riprova più tardi o contatta l'amministratore.";
  }

  // Re-inserisci solo la sessione corrente (se presente) per non sloggare l'utente
  // che sta cambiando password. Salva l'hash del token, non il token grezzo.
  let avvisoSessione: string | undefined;
  if (tokenCorrente) {
    const tokenHash = await hashTokenSessione(tokenCorrente);
    const nuovaScadenza = calcolaScadenzaSessione();
    try {
      await inserisciSessione(db, {
        id: tokenHash,
        id_account: account.id,
        scade_il: nuovaScadenza,
      });
    } catch (errore) {
      console.error("Errore re-inserimento sessione corrente:", errore);
      avvisoSessione =
        "La password è stata aggiornata ma non è stato possibile rinnovare la sessione. Riesegui il login.";
    }
  }

  return new Response(
    JSON.stringify({
      ok: true,
      ...(avvisoSessioni ? { avviso: avvisoSessioni } : {}),
      ...(avvisoSessione ? { avviso: avvisoSessione } : {}),
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
};
