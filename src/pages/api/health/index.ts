/*
  Endpoint GET /api/health
  Health check per monitoring e orchestrazione.
  Verifica la connettività al database D1 e lo stato del bucket R2.

  La risposta pubblica contiene solo l'informazione minima necessaria per
  il monitoring: status, timestamp, service e version. I dettagli interni
  (database, storage, latenza, ambiente) sono esposti solo agli account
  super_admin autenticati, per evitare di fornire informazioni utili per
  reconnaissance (es. distinguere ambiente di sviluppo da produzione, o
  rilevare outage dei servizi backend durante un attacco temporizzato).
*/

import type { APIRoute } from "astro";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";

/*
  Versione del servizio, allineata a package.json "version": "1.0.0".
  Aggiornare questo valore quando si pubblica una nuova release.
*/
const VERSIONE = "1.0.0";

export const GET: APIRoute = async ({ locals }) => {
  const env = locals.runtime?.env;
  if (!env) {
    return new Response(
      JSON.stringify({
        status: "error",
        codice: "RUNTIME_NON_DISPONIBILE",
        timestamp: new Date().toISOString(),
      }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
  }

  // Risposta pubblica minima (nessuna informazione interna).
  const rispostaBase = {
    status: "ok" as const,
    timestamp: new Date().toISOString(),
    service: "astronomia-abruzzese",
    version: VERSIONE,
  };

  // I dettagli interni (database, storage, latenza, ambiente) sono
  // esposti solo agli account super_admin autenticati.
  const account = ottieniAccountDaLocals(locals);
  const isSuperAdmin = account !== null && haRuolo(account, "super_admin");
  if (!isSuperAdmin) {
    // Per la risposta pubblica non verifichiamo lo stato del DB/R2: il
    // monitoring esterno ha bisogno solo di sapere che il Worker risponde.
    // Lo stato dei backend è rilevante solo per gli amministratori.
    return new Response(
      JSON.stringify(rispostaBase),
      {
        status: 200,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      }
    );
  }

  // Risposta dettagliata per super_admin: include stato dei backend,
  // latenza e ambiente. Utile per diagnosticare outage dalla dashboard.
  const start = Date.now();
  let dbConnesso = false;
  let r2Connesso = false;

  try {
    const db = env.DB as D1Database;
    await db.prepare("SELECT 1 as ok").first();
    dbConnesso = true;
  } catch {
    dbConnesso = false;
  }

  try {
    const r2 = env.MEDIA as R2Bucket;
    // Verifica che R2 risponda (head su una chiave fittizia)
    await r2.head("__health_check__");
    r2Connesso = true;
  } catch {
    // head su chiave inesistente ritorna null, non errore
    // se arriviamo qui con un errore di rete, R2 non è raggiungibile
    r2Connesso = false;
  }

  const latenzaMs = Date.now() - start;
  // R2 non è considerato nel calcolo di tuttoOk perché un malfunzionamento
  // temporaneo del bucket non deve rendere il servizio non healthy:
  // il database resta la fonte di verità per lo stato del portale e i file
  // multimediali possono essere serviti dalla cache del browser o del CDN
  // anche in caso di latenza temporanea di R2.
  const tuttoOk = dbConnesso;

  return new Response(
    JSON.stringify({
      ...rispostaBase,
      status: tuttoOk ? "ok" : "error",
      database: dbConnesso ? "connected" : "disconnected",
      storage: r2Connesso ? "connected" : "disconnected",
      latencyMs: latenzaMs,
      ambiente: env.AMBIENTE ?? "sconosciuto",
    }),
    {
      status: tuttoOk ? 200 : 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    }
  );
};
