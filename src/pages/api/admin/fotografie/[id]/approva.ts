/*
  Endpoint POST /api/admin/fotografie/[id]/approva
  
  Accessibile a super_admin e moderatore_gruppo (solo per foto del proprio gruppo).
  Le fotografie hanno sempre un id_gruppo non nullable: non esiste il caso
  limite degli eventi senza gruppo.
  
  All'approvazione imposta pubblicata_il = datetime('now').
*/

import type { APIRoute } from "astro";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";
import {
  trovaFotografiaPerId,
  approvaFotografiaAtomico,
  inserisciLogModerazione,
  trovaAccountPubblicoPerId,
} from "@/lib/db";
import { AZIONI_MODERAZIONE } from "@/types";
import { inviaEmail, templateFotografiaApprovata } from "@/lib/email";
import { oraSqlite } from "@/lib/util";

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
    return rispostaErrore(400, "ID fotografia non valido", "ID_NON_VALIDO");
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

  const foto = await trovaFotografiaPerId(db, id);
  if (!foto) {
    return rispostaErrore(404, "Fotografia non trovata", "NON_TROVATA");
  }

  if (foto.stato_moderazione !== "in_attesa") {
    return rispostaErrore(
      409,
      `La fotografia ha già stato: ${foto.stato_moderazione}`,
      "STATO_NON_VALIDO"
    );
  }

  // Verifica permessi per moderatore_gruppo e referente_principale
  if (isModeratoreOReferente && !isSuperAdmin) {
    if (foto.id_gruppo !== account.id_gruppo) {
      return rispostaErrore(
        403,
        "Non puoi moderare fotografie di altri gruppi",
        "PERMESSI_INSUFFICIENTI"
      );
    }
  }

  // Prevenzione auto-approvazione: un utente non super_admin non può
  // moderare un proprio contenuto per evitare conflitti di interesse.
  if (!isSuperAdmin && foto.id_autore === account.id) {
    return rispostaErrore(
      403,
      "Non puoi moderare un tuo contenuto",
      "AUTO_APPROVAZIONE_NON_PERMESSA"
    );
  }

  const ora = oraSqlite();

  try {
    const aggiornato = await approvaFotografiaAtomico(db, id, ora);
    if (!aggiornato) {
      return rispostaErrore(
        409,
        "La fotografia è stata già moderata da un altro moderatore",
        "STATO_NON_VALIDO"
      );
    }
  } catch (errore) {
    console.error("Errore aggiornamento fotografia:", errore);
    return rispostaErrore(500, "Errore durante l'aggiornamento", "ERRORE_DATABASE");
  }

  await inserisciLogModerazione(db, {
    id_moderatore: account.id,
    tipo_entita: "fotografia",
    id_entita: id,
    azione: AZIONI_MODERAZIONE.FOTOGRAFIA_APPROVATA,
    nota,
  }).catch((e) => console.error("Errore log moderazione:", e));

  // Notifica autore
  const autore = await trovaAccountPubblicoPerId(db, foto.id_autore);
  if (autore) {
    const templateEmail = templateFotografiaApprovata({ titolo: foto.titolo, id }, env.SITO_DOMINIO);
    inviaEmail(env, {
      destinatario: autore.email,
      oggetto: templateEmail.oggetto,
      corpo: templateEmail.corpo,
      corpoTesto: templateEmail.corpoTesto,
    }).catch((e) => console.error("Errore email approvazione fotografia:", e));
  }

  return new Response(
    JSON.stringify({ ok: true, messaggio: "Fotografia approvata" }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
};
