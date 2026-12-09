/*
  Endpoint POST /api/admin/gruppi/[id]/rifiuta
  
  Accessibile solo a super_admin.
  Aggiorna lo stato del gruppo a 'rifiutato', inserisce log_moderazione,
  invia notifica email all'indirizzo email del gruppo.
*/

import type { APIRoute } from "astro";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";
import { trovaPerId, rifiutaGruppoAtomico, inserisciLogModerazione } from "@/lib/db";
import { AZIONI_MODERAZIONE } from "@/types";
import { inviaEmail, templateGruppoRifiutato } from "@/lib/email";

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
  if (!haRuolo(account, "super_admin")) {
    return rispostaErrore(403, "Permessi insufficienti", "PERMESSI_INSUFFICIENTI");
  }

  const env = locals.runtime?.env;
  if (!env) {
    return rispostaErrore(503, "Servizio non disponibile", "RUNTIME_NON_DISPONIBILE");
  }

  const idRaw = params.id;
  const id = idRaw ? parseInt(idRaw, 10) : NaN;
  if (isNaN(id) || id <= 0) {
    return rispostaErrore(400, "ID gruppo non valido", "ID_NON_VALIDO");
  }

  // Lettura nota opzionale
  let nota: string | null = null;
  try {
    const corpo = await request.json() as Record<string, unknown>;
    if (typeof corpo["nota"] === "string" && corpo["nota"].trim()) {
      nota = corpo["nota"].trim();
    }
  } catch {
    // Nota opzionale
  }

  if (nota && nota.length > 1000) {
    return rispostaErrore(400, "La nota non può superare 1000 caratteri", "NOTA_TROPPO_LUNGA");
  }

  const db = env.DB as D1Database;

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

  try {
    const aggiornato = await rifiutaGruppoAtomico(db, id);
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
    azione: AZIONI_MODERAZIONE.GRUPPO_RIFIUTATO,
    nota,
  }).catch((errore) => {
    console.error("Errore inserimento log moderazione:", errore);
  });

  const templateEmail = templateGruppoRifiutato({ nome: gruppo.nome, nota }, env.SITO_DOMINIO);
  inviaEmail(env, {
    destinatario: gruppo.email,
    oggetto: templateEmail.oggetto,
    corpo: templateEmail.corpo,
    corpoTesto: templateEmail.corpoTesto,
  }).catch((errore) => {
    console.error("Errore invio email rifiuto gruppo:", errore);
  });

  return new Response(
    JSON.stringify({ ok: true, messaggio: "Gruppo rifiutato" }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
};
