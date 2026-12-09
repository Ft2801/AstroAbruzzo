/*
  Endpoint POST /api/admin/eventi/[id]/approva
  
  Accessibile a super_admin e moderatore_gruppo.
  Il moderatore_gruppo può approvare solo eventi del proprio gruppo.
  Gli eventi senza gruppo (id_gruppo_organizzatore = null) sono
  approvabili solo dal super_admin.
*/

import type { APIRoute } from "astro";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";
import {
  trovaEventoPerId,
  aggiornaStatoEventoAtomico,
  inserisciLogModerazione,
  trovaAccountPubblicoPerId,
} from "@/lib/db";
import { AZIONI_MODERAZIONE } from "@/types";
import { inviaEmail, templateEventoApprovato } from "@/lib/email";

function rispostaErrore(stato: number, messaggio: string, codice: string): Response {
  return new Response(JSON.stringify({ errore: messaggio, codice }), {
    status: stato,
    headers: { "Content-Type": "application/json" },
  });
}

export const POST: APIRoute = async ({ params, request, locals }) => {
  const account = ottieniAccountDaLocals(locals);
  if (!account) {
    return rispostaErrore(401, "Autenticazione richiesta", "NON_AUTENTICATO");
  }

  const isSuperAdmin = haRuolo(account, "super_admin");
  const isModeratoreOReferente =
    account.ruolo === "moderatore_gruppo" ||
    account.ruolo === "referente_principale";

  if (!isSuperAdmin && !isModeratoreOReferente) {
    return rispostaErrore(403, "Permessi insufficienti", "PERMESSI_INSUFFICIENTI");
  }

  const env = locals.runtime?.env;
  if (!env) {
    return rispostaErrore(503, "Servizio non disponibile", "RUNTIME_NON_DISPONIBILE");
  }

  const idRaw = params.id;
  const id = idRaw ? parseInt(idRaw, 10) : NaN;
  if (isNaN(id) || id <= 0) {
    return rispostaErrore(400, "ID evento non valido", "ID_NON_VALIDO");
  }

  let nota: string | null = null;
  try {
    const corpo = await request.json() as Record<string, unknown>;
    if (typeof corpo["nota"] === "string" && corpo["nota"].trim()) {
      nota = corpo["nota"].trim();
    }
  } catch { /* nota opzionale */ }

  if (nota && nota.length > 1000) {
    return rispostaErrore(400, "La nota non può superare 1000 caratteri", "NOTA_TROPPO_LUNGA");
  }

  const db = env.DB as D1Database;

  const evento = await trovaEventoPerId(db, id);
  if (!evento) {
    return rispostaErrore(404, "Evento non trovato", "NON_TROVATO");
  }

  if (evento.stato_moderazione !== "in_attesa") {
    return rispostaErrore(
      409,
      `L'evento ha già stato: ${evento.stato_moderazione}`,
      "STATO_NON_VALIDO"
    );
  }

  // Verifica permessi per moderatore_gruppo e referente_principale.
  // Un evento senza gruppo può essere moderato solo dal super_admin.
  if (isModeratoreOReferente && !isSuperAdmin) {
    if (evento.id_gruppo_organizzatore === null) {
      return rispostaErrore(
        403,
        "Non puoi moderare eventi senza gruppo organizzatore",
        "PERMESSI_INSUFFICIENTI"
      );
    }
    if (evento.id_gruppo_organizzatore !== account.id_gruppo) {
      return rispostaErrore(
        403,
        "Non puoi moderare eventi di altri gruppi",
        "PERMESSI_INSUFFICIENTI"
      );
    }
  }

  // Prevenzione auto-approvazione: un utente non super_admin non può
  // moderare un proprio contenuto per evitare conflitti di interesse.
  if (!isSuperAdmin && evento.id_creatore === account.id) {
    return rispostaErrore(
      403,
      "Non puoi moderare un tuo contenuto",
      "AUTO_APPROVAZIONE_NON_PERMESSA"
    );
  }

  try {
    const aggiornato = await aggiornaStatoEventoAtomico(db, id, "approvato");
    if (!aggiornato) {
      return rispostaErrore(
        409,
        "L'evento è stato già moderato da un altro moderatore",
        "STATO_NON_VALIDO"
      );
    }
  } catch (errore) {
    console.error("Errore aggiornamento stato evento:", errore);
    return rispostaErrore(500, "Errore durante l'aggiornamento", "ERRORE_DATABASE");
  }

  await inserisciLogModerazione(db, {
    id_moderatore: account.id,
    tipo_entita: "evento",
    id_entita: id,
    azione: AZIONI_MODERAZIONE.EVENTO_APPROVATO,
    nota,
  }).catch((e) => console.error("Errore log moderazione:", e));

  // Notifica al creatore dell'evento
  const creatore = await trovaAccountPubblicoPerId(db, evento.id_creatore);
  if (creatore) {
    const templateEmail = templateEventoApprovato({ titolo: evento.titolo, id }, env.SITO_DOMINIO);
    inviaEmail(env, {
      destinatario: creatore.email,
      oggetto: templateEmail.oggetto,
      corpo: templateEmail.corpo,
      corpoTesto: templateEmail.corpoTesto,
    }).catch((e) => console.error("Errore email approvazione evento:", e));
  }

  return new Response(
    JSON.stringify({ ok: true, messaggio: "Evento approvato" }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
};
