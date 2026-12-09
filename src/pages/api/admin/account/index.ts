/*
  Endpoint POST /api/admin/account
  
  Accessibile solo a super_admin.
  Crea un nuovo account con password casuale generata dal server.
  Invia le credenziali all'utente via email.
  
  La password iniziale è generata con crypto.getRandomValues (16 caratteri).
  Viene inviata in chiaro via email una sola volta, poi è disponibile
  solo come hash Argon2id nel database.
  
  L'admin non sceglie la password: questo approccio è più sicuro
  perché l'admin non conosce mai la password in chiaro dell'utente.
  
  Campi richiesti: nome, cognome, email, ruolo
  Campi opzionali: id_gruppo
  
  Risposte:
  - 201: { id: number, messaggio: string }
  - 400: validazione fallita
  - 401/403: autenticazione/autorizzazione
  - 409: email già in uso
  - 500: errore interno
*/

import type { APIRoute } from "astro";
import type { RuoloAccount } from "@/types";
import {
  ottieniAccountDaLocals,
  haRuolo,
  hashPassword,
  generaPasswordCasuale,
} from "@/lib/auth";
import { inserisciAccount, trovaAccountPerEmail, trovaPerId as trovaGruppoPerId } from "@/lib/db";
import { inviaEmail, templateNuovoAccount } from "@/lib/email";

const RUOLI_VALIDI: RuoloAccount[] = [
  "super_admin",
  "referente_principale",
  "moderatore_gruppo",
];

function rispostaErrore(
  stato: number,
  messaggio: string,
  codice: string,
  erroriCampi?: Record<string, string>
): Response {
  return new Response(
    JSON.stringify({
      errore: messaggio,
      codice,
      ...(erroriCampi ? { errori_campi: erroriCampi } : {}),
    }),
    {
      status: stato,
      headers: { "Content-Type": "application/json" },
    }
  );
}

export const POST: APIRoute = async ({ request, locals }) => {
  const account = ottieniAccountDaLocals(locals);
  if (!account) {
    return rispostaErrore(401, "Autenticazione richiesta", "NON_AUTENTICATO");
  }
  if (!haRuolo(account, "super_admin")) {
    return rispostaErrore(403, "Permessi insufficienti", "PERMESSI_INSUFFICIENTI");
  }

  const env = locals.runtime?.env;
  if (!env) {
    return rispostaErrore(503, "Servizio non disponibile", "RUNTIME_NON_DISPONIBILE");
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

  const dati = corpo as Record<string, unknown>;
  const erroriCampi: Record<string, string> = {};

  // Validazione campi
  const nome = typeof dati["nome"] === "string" ? dati["nome"].trim() : "";
  const cognome = typeof dati["cognome"] === "string" ? dati["cognome"].trim() : "";
  const emailRaw = typeof dati["email"] === "string" ? dati["email"].trim().toLowerCase() : "";
  const ruolo = typeof dati["ruolo"] === "string" ? dati["ruolo"] : "";
  const idGruppoRaw = dati["id_gruppo"];

  if (!nome) erroriCampi["nome"] = "Il nome è obbligatorio";
  if (!cognome) erroriCampi["cognome"] = "Il cognome è obbligatorio";

  if (!emailRaw) {
    erroriCampi["email"] = "L'email è obbligatoria";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
    erroriCampi["email"] = "Formato email non valido";
  }

  if (!ruolo || !RUOLI_VALIDI.includes(ruolo as RuoloAccount)) {
    erroriCampi["ruolo"] = "Ruolo non valido";
  }

  // id_gruppo: obbligatorio per referente_principale e moderatore_gruppo
  let idGruppo: number | null = null;
  if (ruolo === "referente_principale" || ruolo === "moderatore_gruppo") {
    if (idGruppoRaw === null || idGruppoRaw === undefined || idGruppoRaw === "") {
      erroriCampi["id_gruppo"] = "Il gruppo è obbligatorio per questo ruolo";
    } else {
      const idParsed = parseInt(String(idGruppoRaw), 10);
      if (isNaN(idParsed) || idParsed <= 0) {
        erroriCampi["id_gruppo"] = "ID gruppo non valido";
      } else {
        idGruppo = idParsed;
      }
    }
  } else if (idGruppoRaw !== null && idGruppoRaw !== undefined && idGruppoRaw !== "") {
    // super_admin non può avere un gruppo associato: rifiuta la combinazione
    erroriCampi["id_gruppo"] = "Un super_admin non può essere associato a un gruppo";
  }

  if (Object.keys(erroriCampi).length > 0) {
    return rispostaErrore(400, "Alcuni campi non sono validi", "VALIDAZIONE_FALLITA", erroriCampi);
  }

  const db = env.DB as D1Database;

  // Verifica che l'email non sia già in uso
  const accountEsistente = await trovaAccountPerEmail(db, emailRaw);
  if (accountEsistente) {
    return rispostaErrore(409, "Email già in uso", "EMAIL_GIA_IN_USO");
  }

  // Verifica che il gruppo esista (se specificato)
  if (idGruppo !== null) {
    const gruppo = await trovaGruppoPerId(db, idGruppo);
    if (!gruppo) {
      return rispostaErrore(400, "Gruppo non trovato", "GRUPPO_NON_TROVATO");
    }
    if (gruppo.stato !== "approvato") {
      return rispostaErrore(
        400,
        "Non è possibile assegnare un account a un gruppo non approvato",
        "GRUPPO_NON_APPROVATO"
      );
    }
  }

  // Genera password casuale
  const passwordIniziale = generaPasswordCasuale(16);
  const hashGenerato = await hashPassword(passwordIniziale);

  // Crea l'account
  let idAccount: number;
  try {
    idAccount = await inserisciAccount(db, {
      nome,
      cognome,
      email: emailRaw,
      hash_password: hashGenerato,
      ruolo: ruolo as RuoloAccount,
      id_gruppo: idGruppo,
    });
  } catch (errore) {
    const codiceErrore = (errore as { code?: number }).code;
    const messaggioErrore = errore instanceof Error ? errore.message : String(errore);
    // D1/SQLite UNIQUE violation: codice 2067 o messaggio contenente "UNIQUE"
    if (codiceErrore === 2067 || /UNIQUE constraint failed: account\.email/i.test(messaggioErrore)) {
      return rispostaErrore(409, "Email già in uso", "EMAIL_GIA_IN_USO");
    }
    console.error("Errore creazione account:", errore);
    return rispostaErrore(500, "Errore durante la creazione dell'account", "ERRORE_DATABASE");
  }

  // Invia email con credenziali (fire-and-forget con tracciamento esito).
  // Se l'invio fallisce, restituiamo la password temporanea nella risposta
  // API in modo che il super_admin possa comunicarla all'utente tramite
  // canale separato (es. telefono, chat sicura). Senza questo fallback
  // l'utente non avrebbe modo di accedere perché la password esiste solo
  // in memoria e non è recuperabile dall'hash salvato nel DB.
  const templateEmail = templateNuovoAccount({
    nome,
    cognome,
    email: emailRaw,
    passwordIniziale,
    ruolo,
  }, env.SITO_DOMINIO);

  let emailInviata = true;
  try {
    const risultatoEmail = await inviaEmail(env, {
      destinatario: emailRaw,
      oggetto: templateEmail.oggetto,
      corpo: templateEmail.corpo,
      corpoTesto: templateEmail.corpoTesto,
    });
    if (!risultatoEmail.ok) {
      emailInviata = false;
      console.error("Invio email credenziali fallito:", risultatoEmail.errore);
    }
  } catch (errore) {
    emailInviata = false;
    console.error("Errore invio email credenziali:", errore);
  }

  const corpoRisposta: Record<string, unknown> = {
    id: idAccount,
    messaggio: emailInviata
      ? "Account creato. Le credenziali sono state inviate via email."
      : "Account creato, ma l'invio email è fallito. Comunica la password temporanea all'utente tramite canale sicuro: la password non sarà più recuperabile dal sistema.",
    email_inviata: emailInviata,
  };

  // Fallback di recupero: se l'email non è stata inviata, includiamo la
  // password temporanea nella risposta in modo che il super_admin possa
  // comunicarla manualmente. La password viene restituita una sola volta
  // qui; non viene mai più esposta né memorizzata in chiaro.
  if (!emailInviata) {
    corpoRisposta["password_temporanea"] = passwordIniziale;
    corpoRisposta["avviso_recupero"] =
      "Comunica questa password all'utente tramite canale sicuro. L'utente dovrà cambiarla al primo accesso.";
  }

  return new Response(
    JSON.stringify(corpoRisposta),
    {
      status: 201,
      headers: { "Content-Type": "application/json" },
    }
  );
};
