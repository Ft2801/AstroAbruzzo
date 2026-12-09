/*
  Endpoint /api/cron/pulizia-sessioni
  Invocato tramite Cron Trigger di Cloudflare Workers.

  Protezione: l'endpoint accetta solo richieste POST che contengono
  un header Authorization: Bearer <CRON_SECRET>.
  Il secret è condiviso solo tra il Cron Trigger (configurato in wrangler.toml)
  e questo endpoint. Il confronto usa un algoritmo a tempo costante per
  prevenire timing attack. Qualsiasi altra richiesta riceve 403.

  Nota: l'endpoint espone solo POST. Il Cron Trigger di Cloudflare deve
  invocare l'URL con metodo POST (non GET) per evitare che un prefetch
  o una cache intermedia eseguano la pulizia fuori orario.
*/

import type { APIRoute } from "astro";
import { confrontaTempoCostante } from "@/lib/auth/confronta-tempo-costante";

/*
  Re-export della funzione di confronto a tempo costante per mantenere
  la compatibilità con i test e i moduli che importano da questo percorso.
  L'implementazione è in src/lib/auth/confronta-tempo-costante.ts per
  consentire il riuso tra endpoint cron senza accoppiamento diretto tra
  file di pagina.
*/
export { confrontaTempoCostante };

export const POST: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime?.env;
  if (!env) {
    return new Response(
      JSON.stringify({ errore: "Runtime non disponibile", codice: "RUNTIME_NON_DISPONIBILE" }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
  }

  // Verifica autorizzazione: unicamente tramite header Authorization con
  // CRON_SECRET. Il secret deve essere una stringa non vuota: se non è
  // configurata, qualsiasi confronto con "Bearer undefined" (stringa) deve
  // fallire, per questo richiediamo esplicitamente che il secret sia
  // definito e non vuoto. Il confronto usa un algoritmo a tempo costante
  // per prevenire timing attack byte-per-byte.
  const cronSecret = typeof env.CRON_SECRET === "string" ? env.CRON_SECRET : "";
  const authHeader = request.headers.get("Authorization");
  const expectedAuth = `Bearer ${cronSecret}`;

  const isAutorizzato =
    cronSecret.length > 0 &&
    authHeader !== null &&
    confrontaTempoCostante(authHeader, expectedAuth);

  if (!isAutorizzato) {
    return new Response(
      JSON.stringify({ errore: "Accesso negato", codice: "ACCESSO_NEGATO" }),
      { status: 403, headers: { "Content-Type": "application/json" } }
    );
  }

  const db = env.DB as D1Database;

  try {
    const risultato = await db
      .prepare(`DELETE FROM sessioni WHERE scade_il <= datetime('now')`)
      .run();

    return new Response(
      JSON.stringify({
        ok: true,
        messaggio: "Pulizia sessioni completata",
        righeCancellate: risultato.meta.changes,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (errore) {
    console.error("Errore durante la pulizia delle sessioni:", errore);
    return new Response(
      JSON.stringify({ errore: "Errore interno del server", codice: "ERRORE_INTERNO" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
};
