/*
  Endpoint GET /api/admin/metriche
  Restituisce metriche di sistema per il dashboard admin (funzionalità Enterprise).
  Richiede ruolo super_admin.

  Metriche restituite:
  - Conteggi per stato (gruppi, articoli, eventi, fotografie)
  - Conteggi per ruolo (account)
  - Sessioni attive
  - Log moderazione per tipo entità
  - Ultimi 10 log di moderazione di tutti i moderatori

  Risposte:
  - 200: { metriche: {...} }
  - 401: non autenticato
  - 403: ruolo insufficiente
  - 503: runtime non disponibile
*/

import type { APIRoute } from "astro";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";
import {
  contaGruppiPerStato,
  contaArticoliPerStato,
  contaEventiPerStato,
  contaFotografiePerStato,
  contaAccountPerRuolo,
  contaSessioniAttive,
  contaLogPerTipoEntita,
} from "@/lib/db";

function rispostaErrore(stato: number, messaggio: string, codice: string): Response {
  return new Response(JSON.stringify({ errore: messaggio, codice }), {
    status: stato,
    headers: { "Content-Type": "application/json" },
  });
}

export const GET: APIRoute = async ({ locals }) => {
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

  const db = env.DB as D1Database;

  try {
    const [
      gruppiPerStato,
      articoliPerStato,
      eventiPerStato,
      fotografiePerStato,
      accountPerRuolo,
      sessioniAttive,
      logPerTipoEntita,
      ultimiLogResult,
    ] = await Promise.all([
      contaGruppiPerStato(db),
      contaArticoliPerStato(db),
      contaEventiPerStato(db),
      contaFotografiePerStato(db),
      contaAccountPerRuolo(db),
      contaSessioniAttive(db),
      contaLogPerTipoEntita(db),
      db
        .prepare(
          `SELECT l.*, a.nome, a.cognome
           FROM log_moderazione l
           LEFT JOIN account a ON l.id_moderatore = a.id
           ORDER BY l.creato_il DESC
           LIMIT 10`
        )
        .all(),
    ]);

    const metriche = {
      contenuti: {
        gruppi: gruppiPerStato,
        articoli: articoliPerStato,
        eventi: eventiPerStato,
        fotografie: fotografiePerStato,
      },
      account: {
        per_ruolo: accountPerRuolo,
      },
      sessioni: {
        attive: sessioniAttive,
      },
      moderazione: {
        log_per_tipo_entita: logPerTipoEntita,
        ultimi_log: ultimiLogResult.results,
      },
      timestamp: new Date().toISOString(),
    };

    return new Response(JSON.stringify({ metriche }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch (errore) {
    console.error("Errore recupero metriche:", errore);
    return rispostaErrore(500, "Errore durante il recupero delle metriche", "ERRORE_INTERNO");
  }
};
