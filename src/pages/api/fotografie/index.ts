/*
  Endpoint POST /api/fotografie
  
  Crea una nuova fotografia con stato 'in_attesa'.
  La chiave R2 dell'immagine è già stata caricata dal client.
  Notifica email al super_admin.
*/

import type { APIRoute } from "astro";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";
import { inserisciFotografia, verificaOwnershipChiave } from "@/lib/db";
import { validaChiaveR2 } from "@/lib/validazione-media";
import { inviaEmail, templateFotografiaInAttesa } from "@/lib/email";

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
  const chiaveR2 = typeof dati["chiave_r2"] === "string" ? dati["chiave_r2"].trim() : "";

  if (!titolo) erroriCampi["titolo"] = "Il titolo è obbligatorio";
  else if (titolo.length > 200) erroriCampi["titolo"] = "Il titolo supera la lunghezza massima di 200 caratteri";
  if (!chiaveR2) erroriCampi["foto"] = "La fotografia è obbligatoria";
  else if (!validaChiaveR2(chiaveR2, "fotografia")) {
    erroriCampi["foto"] = "Chiave fotografia non valida";
  }

  // Gruppo: obbligatorio per non-super_admin
  let idGruppo: number | null = null;
  if (dati["id_gruppo"] !== undefined && dati["id_gruppo"] !== null) {
    const idParsed = parseInt(String(dati["id_gruppo"]), 10);
    if (!isNaN(idParsed) && idParsed > 0) {
      if (!haRuolo(account, "super_admin") && account.id_gruppo !== idParsed) {
        erroriCampi["id_gruppo"] = "Non puoi pubblicare per questo gruppo";
      } else {
        idGruppo = idParsed;
      }
    }
  } else if (!haRuolo(account, "super_admin") && account.id_gruppo) {
    idGruppo = account.id_gruppo;
  }

  if (!idGruppo) {
    erroriCampi["id_gruppo"] = "Seleziona un gruppo";
  }

  const didascalia =
    typeof dati["didascalia"] === "string" && dati["didascalia"].trim()
      ? dati["didascalia"].trim()
      : null;

  if (didascalia && didascalia.length > 500) {
    erroriCampi["didascalia"] = "La didascalia supera la lunghezza massima di 500 caratteri";
  }

  // Valida JSON dati acquisizione se presente
  let datiAcquisizioneJson: string | null = null;
  if (dati["dati_acquisizione_json"] !== undefined && dati["dati_acquisizione_json"] !== null) {
    if (typeof dati["dati_acquisizione_json"] !== "string") {
      erroriCampi["dati_acquisizione_json"] = "I dati di acquisizione devono essere una stringa JSON";
    } else {
      const jsonRaw = dati["dati_acquisizione_json"].trim();
      if (jsonRaw) {
        if (jsonRaw.length > 4000) {
          erroriCampi["dati_acquisizione_json"] = "I dati di acquisizione superano la lunghezza massima di 4000 caratteri";
        } else {
          try {
            const parsed = JSON.parse(jsonRaw);
            if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
              erroriCampi["dati_acquisizione_json"] = "I dati di acquisizione devono essere un oggetto JSON";
            } else {
              datiAcquisizioneJson = jsonRaw;
            }
          } catch {
            erroriCampi["dati_acquisizione_json"] = "Formato JSON non valido per i dati di acquisizione";
          }
        }
      }
    }
  }

  if (Object.keys(erroriCampi).length > 0) {
    return rispostaErrore(400, "Alcuni campi non sono validi", "VALIDAZIONE_FALLITA", erroriCampi);
  }

  const db = env.DB as D1Database;

  // Verifica ownership della chiave R2: l'utente deve aver caricato lui stesso
  // l'immagine tramite /api/media/upload. Previene IDOR sulle chiavi R2:
  // un utente può referenziare solo chiavi di immagini che ha caricato
  // personalmente tramite l'endpoint di upload.
  const ownershipOk = await verificaOwnershipChiave(db, chiaveR2, account.id, "fotografia").catch(() => false);
  if (!ownershipOk) {
    return rispostaErrore(403, "La chiave R2 non appartiene all'utente corrente o non è stata caricata come fotografia", "CHIAVE_R2_NON_POSSESSA");
  }

  let idFotografia: number;
  try {
    idFotografia = await inserisciFotografia(db, {
      titolo,
      id_gruppo: idGruppo!,
      id_autore: account.id,
      chiave_r2: chiaveR2,
      dati_acquisizione_json: datiAcquisizioneJson,
      didascalia,
    });
  } catch (errore) {
    const msg = String(errore instanceof Error ? errore.message : errore);
    // Restringiamo il match a UNIQUE constraint su fotografie.chiave_r2 per
    // non confondere un errore di chiave esterna (es. id_gruppo inesistente)
    // con un duplicato di chiave R2. Distinguiamo i due casi restituendo
    // 404 GRUPPO_NON_TROVATO per la chiave esterna e 409 CHIAVE_R2_GIA_USATA
    // solo per il vincolo UNIQUE effettivo.
    if (/FOREIGN KEY constraint failed/i.test(msg)) {
      return rispostaErrore(404, "Gruppo non trovato", "GRUPPO_NON_TROVATO");
    }
    if (
      msg.includes("2067") ||
      /UNIQUE constraint failed:\s*fotografie\.chiave_r2/i.test(msg)
    ) {
      return rispostaErrore(409, "Questa immagine è già stata registrata come fotografia", "CHIAVE_R2_GIA_USATA");
    }
    console.error("Errore inserimento fotografia:", errore);
    return rispostaErrore(500, "Errore durante il salvataggio", "ERRORE_DATABASE");
  }

  // Notifica email al super_admin (fire-and-forget)
  const nomeAutore = `${account.nome} ${account.cognome}`;
  const templateEmail = templateFotografiaInAttesa({ titolo, nomeAutore }, env.SITO_DOMINIO);

  inviaEmail(env, {
    destinatario: env.SUPER_ADMIN_EMAIL,
    oggetto: templateEmail.oggetto,
    corpo: templateEmail.corpo,
    corpoTesto: templateEmail.corpoTesto,
  }).catch((e) => console.error("Errore email notifica fotografia:", e));

  return new Response(
    JSON.stringify({
      ok: true,
      id: idFotografia,
      messaggio: "Fotografia inviata. Sarà visibile dopo l'approvazione.",
    }),
    {
      status: 201,
      headers: { "Content-Type": "application/json" },
    }
  );
};
