/*
  Endpoint POST /api/admin/articoli/[id]/rifiuta
*/

import type { APIRoute } from "astro";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";
import {
  trovaArticoloPerId,
  rifiutaArticoloAtomico,
  inserisciLogModerazione,
  trovaAccountPubblicoPerId,
} from "@/lib/db";
import { AZIONI_MODERAZIONE } from "@/types";
import { inviaEmail, templateArticoloRifiutato } from "@/lib/email";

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
    return rispostaErrore(400, "ID articolo non valido", "ID_NON_VALIDO");
  }

  let nota: string | null = null;
  try {
    const corpoRichiesta = await request.json() as Record<string, unknown>;
    if (typeof corpoRichiesta["nota"] === "string" && corpoRichiesta["nota"].trim()) {
      nota = corpoRichiesta["nota"].trim();
    }
  } catch { /* nota opzionale */ }

  if (nota && nota.length > 1000) {
    return rispostaErrore(400, "La nota non può superare 1000 caratteri", "NOTA_TROPPO_LUNGA");
  }

  const db = env.DB as D1Database;

  const articolo = await trovaArticoloPerId(db, id);
  if (!articolo) {
    return rispostaErrore(404, "Articolo non trovato", "NON_TROVATO");
  }

  if (articolo.stato_moderazione !== "in_attesa") {
    return rispostaErrore(
      409,
      `L'articolo ha già stato: ${articolo.stato_moderazione}`,
      "STATO_NON_VALIDO"
    );
  }

  if (isModeratoreOReferente && !isSuperAdmin) {
    if (articolo.id_gruppo !== account.id_gruppo) {
      return rispostaErrore(
        403,
        "Non puoi moderare articoli di altri gruppi",
        "PERMESSI_INSUFFICIENTI"
      );
    }
  }

  // Prevenzione auto-approvazione: un utente non super_admin non può
  // moderare un proprio contenuto per evitare conflitti di interesse.
  if (!isSuperAdmin && articolo.id_autore === account.id) {
    return rispostaErrore(
      403,
      "Non puoi moderare un tuo contenuto",
      "AUTO_APPROVAZIONE_NON_PERMESSA"
    );
  }

  try {
    const aggiornato = await rifiutaArticoloAtomico(db, id);
    if (!aggiornato) {
      return rispostaErrore(
        409,
        "L'articolo è stato già moderato da un altro moderatore",
        "STATO_NON_VALIDO"
      );
    }
  } catch (errore) {
    console.error("Errore aggiornamento articolo:", errore);
    return rispostaErrore(500, "Errore durante l'aggiornamento", "ERRORE_DATABASE");
  }

  await inserisciLogModerazione(db, {
    id_moderatore: account.id,
    tipo_entita: "articolo",
    id_entita: id,
    azione: AZIONI_MODERAZIONE.ARTICOLO_RIFIUTATO,
    nota,
  }).catch((e) => console.error("Errore log moderazione:", e));

  // Gestione orfani R2: le immagini inline caricate per questo articolo
  // restano referenziate nella tabella immagini_inline e gli oggetti su R2
  // non vengono eliminati automaticamente. Cleanup manuale raccomandato:
  // 1. Estrarre le chiavi R2 da immagini_inline WHERE id_articolo = id
  // 2. Verificare che nessun altro articolo referenzi le stesse chiavi
  //    (in pratica ciascuna immagine inline è univoca per articolo)
  // 3. Eliminare gli oggetti R2 via env.MEDIA.delete(chiave)
  // 4. Eliminare i record da immagini_inline e media_uploads
  // Non implementato in automatico per evitare di rimuovere file
  // referenziati da altri articoli in caso di chiavi condivise.

  const autore = await trovaAccountPubblicoPerId(db, articolo.id_autore);
  if (autore) {
    const templateEmail = templateArticoloRifiutato({ titolo: articolo.titolo, nota }, env.SITO_DOMINIO);
    inviaEmail(env, {
      destinatario: autore.email,
      oggetto: templateEmail.oggetto,
      corpo: templateEmail.corpo,
      corpoTesto: templateEmail.corpoTesto,
    }).catch((e) => console.error("Errore email rifiuto articolo:", e));
  }

  return new Response(
    JSON.stringify({ ok: true, messaggio: "Articolo rifiutato" }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
};
