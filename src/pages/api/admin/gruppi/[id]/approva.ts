/*
  Endpoint POST /api/admin/gruppi/[id]/approva
  
  Accessibile solo a super_admin.
  Aggiorna lo stato del gruppo ad 'approvato', inserisce log_moderazione,
  invia notifica email all'indirizzo email del gruppo.
  
  Nota: la notifica va all'email del gruppo, non a un account utente,
  perché al momento dell'approvazione potrebbe non esserci ancora un
  account referente creato. Questo comportamento è documentato.
*/

import type { APIRoute } from "astro";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";
import { trovaPerId, approvaGruppoAtomico, inserisciLogModerazione } from "@/lib/db";
import { AZIONI_MODERAZIONE } from "@/types";
import { inviaEmail, templateGruppoApprovato } from "@/lib/email";

function rispostaErrore(stato: number, messaggio: string, codice: string): Response {
  return new Response(JSON.stringify({ errore: messaggio, codice }), {
    status: stato,
    headers: { "Content-Type": "application/json" },
  });
}

export const POST: APIRoute = async ({ params, request, locals }) => {
  // Autenticazione e autorizzazione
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

  // Validazione parametro ID
  const idRaw = params.id;
  const id = idRaw ? parseInt(idRaw, 10) : NaN;
  if (isNaN(id) || id <= 0) {
    return rispostaErrore(400, "ID gruppo non valido", "ID_NON_VALIDO");
  }

  // Lettura nota opzionale dal corpo
  let nota: string | null = null;
  try {
    const corpo = await request.json() as Record<string, unknown>;
    if (typeof corpo["nota"] === "string" && corpo["nota"].trim()) {
      nota = corpo["nota"].trim();
    }
  } catch {
    // Corpo vuoto o non JSON: accettabile, la nota è opzionale
  }

  if (nota && nota.length > 1000) {
    return rispostaErrore(400, "La nota non può superare 1000 caratteri", "NOTA_TROPPO_LUNGA");
  }

  const db = env.DB as D1Database;

  // Verifica che il gruppo esista e sia in attesa
  const gruppo = await trovaPerId(db, id);
  if (!gruppo) {
    return rispostaErrore(404, "Gruppo non trovato", "NON_TROVATO");
  }
  if (gruppo.stato !== "in_attesa") {
    return rispostaErrore(
      409,
      `Il gruppo ha già stato: ${gruppo.stato}`,
      "STATO_NON_VALIDO"
    );
  }

  // Aggiorna stato
  try {
    const aggiornato = await approvaGruppoAtomico(db, id);
    if (!aggiornato) {
      return rispostaErrore(
        409,
        "Il gruppo è stato già moderato da un altro moderatore",
        "STATO_NON_VALIDO"
      );
    }
  } catch (errore) {
    console.error("Errore aggiornamento stato gruppo:", errore);
    return rispostaErrore(500, "Errore durante l'aggiornamento", "ERRORE_DATABASE");
  }

  // Inserisci log moderazione (fire-and-forget: non blocca la risposta)
  await inserisciLogModerazione(db, {
    id_moderatore: account.id,
    tipo_entita: "gruppo",
    id_entita: id,
    azione: AZIONI_MODERAZIONE.GRUPPO_APPROVATO,
    nota,
  }).catch((errore) => {
    console.error("Errore inserimento log moderazione:", errore);
  });

  // Notifica email al gruppo (fire-and-forget)
  const templateEmail = templateGruppoApprovato({ nome: gruppo.nome, id }, env.SITO_DOMINIO);
  inviaEmail(env, {
    destinatario: gruppo.email,
    oggetto: templateEmail.oggetto,
    corpo: templateEmail.corpo,
    corpoTesto: templateEmail.corpoTesto,
  }).catch((errore) => {
    console.error("Errore invio email approvazione gruppo:", errore);
  });

  return new Response(
    JSON.stringify({ ok: true, messaggio: "Gruppo approvato" }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
};
