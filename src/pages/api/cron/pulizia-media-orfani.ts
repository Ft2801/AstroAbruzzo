/*
  Endpoint /api/cron/pulizia-media-orfani
  Invocato tramite scheduler esterno (servizio systemd, GitHub Actions
  schedulato, ecc.) con header Authorization: Bearer <CRON_SECRET>.

  Pulisce gli oggetti orfani nel bucket R2: quando un utente carica
  un'immagine inline o un logo tramite /api/media/upload, l'oggetto R2
  viene scritto e il record media_uploads registrato. Se poi l'utente
  non completa il submit (abbandona il form) o se l'articolo viene
  rifiutato, l'oggetto R2 resta orfano. Con il tempo il bucket si
  riempie di oggetti non referenziati da nessuna tabella, causando
  costi storage crescenti.

  L'endpoint seleziona le chiavi R2 in media_uploads che:
  - non sono referenziate in fotografie.chiave_r2
  - non sono referenziate in gruppi.logo_chiave_r2
  - non sono referenziate in immagini_inline.chiave_r2
  - sono state caricate da più di 7 giorni (caricato_il < datetime('now','-7 days'))
  Per ogni chiave: cancella l'oggetto R2 e il record media_uploads.

  Protezione: identica a /api/cron/pulizia-sessioni (header Authorization
  Bearer con CRON_SECRET, confronto a tempo costante).
*/

import type { APIRoute } from "astro";
import { confrontaTempoCostante } from "@/lib/auth/confronta-tempo-costante";

export const POST: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime?.env;
  if (!env) {
    return new Response(
      JSON.stringify({ errore: "Runtime non disponibile", codice: "RUNTIME_NON_DISPONIBILE" }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
  }

  // Verifica autorizzazione tramite CRON_SECRET con confronto a tempo costante.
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
  const r2 = env.MEDIA as R2Bucket;

  try {
    // Seleziona le chiavi R2 orfane (non referenziate) più vecchie di 7 giorni.
    // LIMIT 200 per evitare query non limitate: se ci sono molti orfani il
    // cron verrà rieseguito al ciclo successivo, completando la pulizia in
    // più iterazioni senza superare il tempo massimo del Worker.
    const risultato = await db
      .prepare(
        `SELECT chiave_r2 FROM media_uploads
         WHERE caricato_il < datetime('now', '-7 days')
           AND NOT EXISTS (SELECT 1 FROM fotografie WHERE chiave_r2 = media_uploads.chiave_r2)
           AND NOT EXISTS (SELECT 1 FROM gruppi WHERE logo_chiave_r2 = media_uploads.chiave_r2)
           AND NOT EXISTS (SELECT 1 FROM immagini_inline WHERE chiave_r2 = media_uploads.chiave_r2)
         LIMIT 200`
      )
      .all<{ chiave_r2: string }>();

    const chiaviOrfane = risultato.results;
    let oggettiCancellati = 0;
    let recordCancellati = 0;

    for (const riga of chiaviOrfane) {
      // Best-effort: cancella l'oggetto R2. La cancellazione del record
      // media_uploads avviene SOLO se l'oggetto R2 è stato effettivamente
      // rimosso (o se risultava già assente, caso legittimo). Questo
      // previene l'accumulo di oggetti orfani permanenti su R2: se
      // r2.delete() fallisce per un errore transitorio (es. outage R2) e
      // noi cancelliamo comunque il record media_uploads, al prossimo ciclo
      // la SELECT non troverà più la chiave (record rimosso) e l'oggetto R2
      // resterebbe orfano per sempre, accumulando costi storage non tracciati.
      let oggettoR2Rimosso = false;
      try {
        await r2.delete(riga.chiave_r2);
        oggettoR2Rimosso = true;
        oggettiCancellati += 1;
      } catch (errore) {
        // Verifica se l'oggetto non esiste già (caso legittimo: già
        // rimosso in un ciclo precedente o manualmente). In tal caso
        // possiamo procedere alla cancellazione del record media_uploads.
        const msg = String(errore instanceof Error ? errore.message : errore).toLowerCase();
        if (msg.includes("not found") || msg.includes("nosuchkey") || msg.includes("does not exist")) {
          oggettoR2Rimosso = true;
        } else {
          console.error("Errore cancellazione R2:", riga.chiave_r2, errore);
          // Lascia il record media_uploads: sarà ritentato al prossimo ciclo.
          continue;
        }
      }

      if (!oggettoR2Rimosso) continue;

      // Cancella il record media_uploads. Se la DELETE fallisce, l'oggetto
      // R2 è già stato rimosso: al prossimo ciclo la SELECT troverà
      // ancora il record (perché non è stato cancellato) e r2.delete()
      // cadrà nel ramo "not found" permettendo la cancellazione del record.
      try {
        await db
          .prepare(`DELETE FROM media_uploads WHERE chiave_r2 = ?`)
          .bind(riga.chiave_r2)
          .run();
        recordCancellati += 1;
      } catch (errore) {
        console.error("Errore cancellazione media_uploads:", riga.chiave_r2, errore);
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        messaggio: "Pulizia media orfani completata",
        oggettiR2Cancellati: oggettiCancellati,
        recordMediaUploadsCancellati: recordCancellati,
        totaliEsaminati: chiaviOrfane.length,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (errore) {
    console.error("Errore durante la pulizia dei media orfani:", errore);
    return new Response(
      JSON.stringify({ errore: "Errore interno del server", codice: "ERRORE_INTERNO" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
};
