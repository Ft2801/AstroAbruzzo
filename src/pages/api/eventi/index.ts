/*
  Endpoint POST /api/eventi
  
  Crea un nuovo evento con stato 'in_attesa'.
  Notifica via email al super_admin.
  Accessibile a tutti gli utenti autenticati.
*/

import type { APIRoute } from "astro";
import type { CategoriaEvento } from "@/types";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";
import { inserisciEvento } from "@/lib/db";
import { inviaEmail, templateEventoInAttesa } from "@/lib/email";

const CATEGORIE_VALIDE: CategoriaEvento[] = [
  "osservazione", "conferenza", "corso", "altro",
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

  const titolo = typeof dati["titolo"] === "string" ? dati["titolo"].trim() : "";
  const descrizione = typeof dati["descrizione"] === "string" ? dati["descrizione"].trim() : "";
  const dataInizio = typeof dati["data_inizio"] === "string" ? dati["data_inizio"].trim() : "";
  const luogo = typeof dati["luogo"] === "string" ? dati["luogo"].trim() : "";
  const categoria = typeof dati["categoria"] === "string" ? dati["categoria"] : "";

  if (!titolo) erroriCampi["titolo"] = "Il titolo è obbligatorio";
  else if (titolo.length > 200) erroriCampi["titolo"] = "Il titolo supera la lunghezza massima di 200 caratteri";
  if (!descrizione) erroriCampi["descrizione"] = "La descrizione è obbligatoria";
  else if (descrizione.length > 10_000) erroriCampi["descrizione"] = "La descrizione supera la lunghezza massima di 10000 caratteri";
  if (!luogo) erroriCampi["luogo"] = "Il luogo è obbligatorio";
  else if (luogo.length > 300) erroriCampi["luogo"] = "Il luogo supera la lunghezza massima di 300 caratteri";

  // Validazione formato ISO 8601: il trigger SQL trg_eventi_data_fine_valida
  // confronta le date come stringhe, quindi è essenziale che il client invii
  // timestamp nel formato standardizzato (YYYY-MM-DDTHH:mm:ss(.sss)?(Z|+HH:mm)?).
  // Formati ambigui come 01/02/2026 verrebbero accettati da Date.parse ma
  // confrontati in modo errato dal trigger.
  const REGEX_ISO_8601 =
    /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})?)?$/;

  if (!dataInizio) {
    erroriCampi["data_inizio"] = "La data di inizio è obbligatoria";
  } else if (!REGEX_ISO_8601.test(dataInizio) || isNaN(Date.parse(dataInizio))) {
    erroriCampi["data_inizio"] = "Formato data non valido. Usa il formato ISO 8601 (YYYY-MM-DDTHH:mm:ss)";
  }

  if (!categoria || !CATEGORIE_VALIDE.includes(categoria as CategoriaEvento)) {
    erroriCampi["categoria"] = "Categoria non valida";
  }

  // Data fine opzionale
  let dataFine: string | null = null;
  if (dati["data_fine"] !== undefined && dati["data_fine"] !== null) {
    const df = String(dati["data_fine"]).trim();
    if (df && (!REGEX_ISO_8601.test(df) || isNaN(Date.parse(df)))) {
      erroriCampi["data_fine"] = "Formato data di fine non valido. Usa il formato ISO 8601 (YYYY-MM-DDTHH:mm:ss)";
    } else if (df) {
      if (dataInizio && Date.parse(df) <= Date.parse(dataInizio)) {
        erroriCampi["data_fine"] = "La data di fine deve essere successiva alla data di inizio";
      } else {
        dataFine = df;
      }
    }
  }

  // Gruppo organizzatore
  let idGruppoOrganizzatore: number | null = null;
  if (dati["id_gruppo_organizzatore"] !== undefined && dati["id_gruppo_organizzatore"] !== null) {
    const idParsed = parseInt(String(dati["id_gruppo_organizzatore"]), 10);
    if (!isNaN(idParsed) && idParsed > 0) {
      // Verifica che l'utente possa associare questo gruppo
      if (!haRuolo(account, "super_admin") && account.id_gruppo !== idParsed) {
        erroriCampi["id_gruppo_organizzatore"] = "Non puoi associare questo gruppo";
      } else {
        idGruppoOrganizzatore = idParsed;
      }
    }
  }

  // Fallback: se l'utente non è super_admin e non ha specificato un gruppo,
  // usa il proprio gruppo di appartenenza come organizzatore (come fanno
  // gli endpoint articoli e fotografie).
  if (!idGruppoOrganizzatore && !haRuolo(account, "super_admin") && account.id_gruppo) {
    idGruppoOrganizzatore = account.id_gruppo;
  }

  // Validazione finale: per gli utenti non super_admin, l'evento deve avere
  // un gruppo organizzatore. Senza, nessun moderatore potrà moderarlo (la
  // query trovaEventiInAttesa filtra per id_gruppo_organizzatore). Un
  // moderatore/referente senza id_gruppo non può creare eventi. Il
  // super_admin può creare eventi senza gruppo organizzatore (eventi
  // nazionali o non legati a un gruppo specifico).
  if (!idGruppoOrganizzatore && !haRuolo(account, "super_admin")) {
    erroriCampi["id_gruppo_organizzatore"] = "Seleziona un gruppo organizzatore";
  }

  if (Object.keys(erroriCampi).length > 0) {
    return rispostaErrore(400, "Alcuni campi non sono validi", "VALIDAZIONE_FALLITA", erroriCampi);
  }

  const db = env.DB as D1Database;

  let idEvento: number;
  try {
    idEvento = await inserisciEvento(db, {
      titolo,
      descrizione,
      data_inizio: dataInizio,
      data_fine: dataFine,
      luogo,
      categoria: categoria as CategoriaEvento,
      id_gruppo_organizzatore: idGruppoOrganizzatore,
      id_creatore: account.id,
    });
  } catch (errore) {
    const msg = String(errore instanceof Error ? errore.message : errore);
    if (/FOREIGN KEY constraint failed/i.test(msg)) {
      return rispostaErrore(404, "Gruppo organizzatore non trovato", "GRUPPO_NON_TROVATO");
    }
    if (/trg_eventi_data_fine_valida/i.test(msg) || /data_fine/i.test(msg)) {
      return rispostaErrore(400, "La data di fine deve essere successiva alla data di inizio", "DATA_FINE_NON_VALIDA");
    }
    console.error("Errore inserimento evento:", errore);
    return rispostaErrore(500, "Errore durante il salvataggio", "ERRORE_DATABASE");
  }

  // Notifica email al super_admin (fire-and-forget)
  const nomeCreatore = `${account.nome} ${account.cognome}`;
  const templateEmail = templateEventoInAttesa({
    titolo,
    nomeCreatore,
  }, env.SITO_DOMINIO);

  inviaEmail(env, {
    destinatario: env.SUPER_ADMIN_EMAIL,
    oggetto: templateEmail.oggetto,
    corpo: templateEmail.corpo,
    corpoTesto: templateEmail.corpoTesto,
  }).catch((errore) => {
    console.error("Errore invio email notifica evento:", errore);
  });

  return new Response(
    JSON.stringify({
      ok: true,
      id: idEvento,
      messaggio: "Evento proposto. Sarà visibile dopo l'approvazione.",
    }),
    {
      status: 201,
      headers: { "Content-Type": "application/json" },
    }
  );
};
