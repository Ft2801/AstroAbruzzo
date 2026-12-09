/*
  Endpoint GET /api/admin/sessioni
  Restituisce le sessioni attive per l'audit (funzionalità Enterprise).
  Richiede ruolo super_admin.

  Endpoint DELETE /api/admin/sessioni?token_hash=...
  Revoca una sessione specifica tramite l'hash del token (force logout).
  Richiede ruolo super_admin.

  GET /api/admin/sessioni?account_id=N
  - Filtra per account_id (opzionale)

  Risposte GET:
  - 200: { sessioni: [...] }
  - 401/403: auth
  - 503: runtime

  Risposte DELETE:
  - 200: { ok: true }
  - 400: token_hash mancante o non valido
  - 401/403: auth
*/

import type { APIRoute } from "astro";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";
import { eliminaSessione, inserisciLogModerazione } from "@/lib/db";
import { AZIONI_MODERAZIONE } from "@/types";

function rispostaErrore(stato: number, messaggio: string, codice: string): Response {
  return new Response(JSON.stringify({ errore: messaggio, codice }), {
    status: stato,
    headers: { "Content-Type": "application/json" },
  });
}

export const GET: APIRoute = async ({ request, locals }) => {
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

  const url = new URL(request.url);
  const accountIdFilter = url.searchParams.get("account_id");
  const limitRaw = parseInt(url.searchParams.get("limit") ?? "50", 10);
  const limit = isNaN(limitRaw) || limitRaw < 1 || limitRaw > 200 ? 50 : limitRaw;

  const db = env.DB as D1Database;

  try {
    let query = `
      SELECT s.id, s.id_account, s.scade_il, s.creata_il,
             a.nome, a.cognome, a.email, a.ruolo
      FROM sessioni s
      JOIN account a ON s.id_account = a.id
      WHERE s.scade_il > datetime('now')
    `;
    const params: (string | number)[] = [];

    if (accountIdFilter) {
      const accountId = parseInt(accountIdFilter, 10);
      // Se il parametro è presente ma non è un intero positivo, il filtro
      // viene ignorato: la query restituisce tutte le sessioni attive.
      // Questo comportamento è coerente con la natura opzionale del
      // parametro di query e con il principio di robustezza nei confronti
      // di input non validi.
      if (!isNaN(accountId) && accountId > 0) {
        query += ` AND s.id_account = ?`;
        params.push(accountId);
      }
    }

    query += ` ORDER BY s.creata_il DESC LIMIT ?`;
    params.push(limit);

    const risultato = await db.prepare(query).bind(...params).all();

    return new Response(JSON.stringify({ sessioni: risultato.results }), {
      status: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch (errore) {
    console.error("Errore recupero sessioni:", errore);
    return rispostaErrore(500, "Errore durante il recupero delle sessioni", "ERRORE_INTERNO");
  }
};

export const DELETE: APIRoute = async ({ request, locals }) => {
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

  // Leggi il token hash dalla query o dal body
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");

  if (!tokenHash || tokenHash.length < 64) {
    return rispostaErrore(400, "Token hash mancante o non valido", "TOKEN_HASH_MANCANTE");
  }

  const db = env.DB as D1Database;

  try {
    // Recupera id_account dalla sessione prima di eliminarla, per poter
    // registrare nel log di moderazione l'account a cui apparteneva la
    // sessione revocata. Senza questo pre-fetch, id_entita risulterebbe
    // sempre 0 e sarebbe impossibile auditare "quale utente è stato
    // sloggato".
    const rigaSessione = await db
      .prepare(`SELECT id_account FROM sessioni WHERE id = ?`)
      .bind(tokenHash)
      .first<{ id_account: number }>();

    const righeEliminate = await eliminaSessione(db, tokenHash);
    if (righeEliminate === 0) {
      return rispostaErrore(404, "Sessione non trovata", "SESSIONE_NON_TROVATA");
    }
    // Registrazione nel log di moderazione per coerenza con le altre azioni
    // amministrative (approvazioni, rifiuti, disattivazioni). id_entita
    // contiene l'id dell'account a cui apparteneva la sessione revocata.
    try {
      await inserisciLogModerazione(db, {
        id_moderatore: account.id,
        tipo_entita: "account",
        id_entita: rigaSessione?.id_account ?? 0,
        azione: AZIONI_MODERAZIONE.SESSIONE_REVOCATA,
        nota: `Token hash: ${tokenHash.slice(0, 12)}...`,
      });
    } catch (erroreLog) {
      // Non bloccare la risposta se il log fallisce: l'azione è già avvenuta.
      console.error("Errore log moderazione sessione:", erroreLog);
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (errore) {
    console.error("Errore revoca sessione:", errore);
    return rispostaErrore(500, "Errore durante la revoca della sessione", "ERRORE_INTERNO");
  }
};
