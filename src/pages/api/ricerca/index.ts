/*
  Endpoint GET /api/ricerca?q=termine&limit=N&offset=M
  Ricerca full-text su articoli, eventi, gruppi e fotografie approvati.

  Parametri:
  - q: termine di ricerca (minimo 2 caratteri, massimo 100)
  - limit: numero risultati per categoria (default 10, max 50)
  - offset: offset per paginazione (default 0)

  Risposte:
  - 200: { risultati: { articoli, eventi, gruppi, fotografie }, totale }
  - 400: termine mancante o troppo corto
  - 429: rate limit superato
  - 503: runtime non disponibile
*/

import type { APIRoute } from "astro";
import { estraiSnippet } from "@/lib/snippet";

const LIMITE_DEFAULT = 10;
const LIMITE_MAX = 50;
const QUERY_MIN = 2;
const QUERY_MAX = 100;

/*
  Rate limiting in-memory per l'endpoint di ricerca.
  Limite: 20 richieste per IP in 60 secondi.

  Come per il rate limiter del login, questa Map è per-istanza Worker e
  viene azzerata al riavvio o al rideploy: è un deterrente efficace per
  attacchi non distribuiti, non una difesa completa. Per un rate limiting
  persistente servirebbe KV o Durable Objects.
*/
const RATE_LIMIT_FINESTRA_MS = 60 * 1000;
const RATE_LIMIT_MAX_RICHIESTE = 20;

interface RecordRateLimit {
  conteggio: number;
  primoTentativo: number;
}

const rateLimitMap = new Map<string, RecordRateLimit>();

function estraiIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ??
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
    "sconosciuto"
  );
}

/*
  Verifica se l'IP può effettuare la richiesta. Ritorna true se la richiesta
  è consentita, false se il limite è stato superato. Aggiorna il contatore
  e pulisce occasionalmente le voci scadute.
*/
function verificaRateLimit(ip: string): boolean {
  const ora = Date.now();

  // Pulizia occasionale delle voci scadute (ogni ~100 richieste).
  if (rateLimitMap.size > 200) {
    for (const [chiave, record] of rateLimitMap.entries()) {
      if (ora - record.primoTentativo > RATE_LIMIT_FINESTRA_MS) {
        rateLimitMap.delete(chiave);
      }
    }
  }

  const record = rateLimitMap.get(ip);
  if (!record || ora - record.primoTentativo > RATE_LIMIT_FINESTRA_MS) {
    rateLimitMap.set(ip, { conteggio: 1, primoTentativo: ora });
    return true;
  }

  record.conteggio += 1;
  return record.conteggio <= RATE_LIMIT_MAX_RICHIESTE;
}

/*
  Reset della Map del rate limit. Esposizione destinata esclusivamente
  ai test di integrazione per isolare ogni scenario; non richiamare
  in codice di produzione.
*/
export function _resetRateLimitPerTest(): void {
  rateLimitMap.clear();
}

function rispostaErrore(stato: number, messaggio: string, codice: string): Response {
  return new Response(JSON.stringify({ errore: messaggio, codice }), {
    status: stato,
    headers: { "Content-Type": "application/json" },
  });
}

export const GET: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime?.env;
  if (!env) {
    return rispostaErrore(503, "Servizio non disponibile", "RUNTIME_NON_DISPONIBILE");
  }

  // Verifica rate limit prima di eseguire qualsiasi query.
  const ip = estraiIp(request);
  if (!verificaRateLimit(ip)) {
    return rispostaErrore(
      429,
      "Troppe richieste di ricerca. Riprova tra poco.",
      "RATE_LIMIT_SUPERATO"
    );
  }

  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim() ?? "";
  const limitRaw = parseInt(url.searchParams.get("limit") ?? String(LIMITE_DEFAULT), 10);
  const offsetRaw = parseInt(url.searchParams.get("offset") ?? "0", 10);

  if (query.length < QUERY_MIN) {
    return rispostaErrore(400, `Il termine di ricerca deve essere di almeno ${QUERY_MIN} caratteri`, "QUERY_TROPPO_CORTA");
  }
  if (query.length > QUERY_MAX) {
    return rispostaErrore(400, `Il termine di ricerca non può superare ${QUERY_MAX} caratteri`, "QUERY_TROPPO_LUNGA");
  }

  const limit = isNaN(limitRaw) || limitRaw < 1 ? LIMITE_DEFAULT : Math.min(limitRaw, LIMITE_MAX);
  const offset = isNaN(offsetRaw) || offsetRaw < 0 ? 0 : offsetRaw;

  const db = env.DB as D1Database;
  // Escape dei caratteri speciali LIKE (backslash, % e _) per evitare
  // che l'utente possa passare termini che agiscono come wildcard
  // (% matcha tutto, _ matcha un singolo carattere) o sequenze di
  // escape non intese (backslash davanti a lettera non speciale).
  // L'escape del backslash deve avvenire prima degli altri caratteri
  // per evitare doppi escape (es. "\%" diverrebbe "\\%").
  const queryEscapata = query.replace(/[%_\\]/g, "\\$&");
  const likeQuery = `%${queryEscapata}%`;

  try {
    const [artRes, evRes, grRes, phRes] = await Promise.all([
      db.prepare(
        `SELECT a.id, a.titolo, a.pubblicato_il, g.nome as nome_gruppo
         FROM articoli a
         LEFT JOIN gruppi g ON a.id_gruppo = g.id
         WHERE a.stato_moderazione = 'approvato'
           AND (a.titolo LIKE ? ESCAPE '\\' OR a.corpo LIKE ? ESCAPE '\\')
         ORDER BY a.pubblicato_il DESC
         LIMIT ? OFFSET ?`
      ).bind(likeQuery, likeQuery, limit, offset).all(),
      db.prepare(
        `SELECT e.id, e.titolo, e.data_inizio, e.luogo, g.nome as nome_gruppo
         FROM eventi e
         LEFT JOIN gruppi g ON e.id_gruppo_organizzatore = g.id
         WHERE e.stato_moderazione = 'approvato'
           AND (e.titolo LIKE ? ESCAPE '\\' OR e.descrizione LIKE ? ESCAPE '\\' OR e.luogo LIKE ? ESCAPE '\\')
         ORDER BY e.data_inizio DESC
         LIMIT ? OFFSET ?`
      ).bind(likeQuery, likeQuery, likeQuery, limit, offset).all(),
      db.prepare(
        `SELECT id, nome, comune, provincia, tipo
         FROM gruppi
         WHERE stato = 'approvato'
           AND (nome LIKE ? ESCAPE '\\' OR descrizione LIKE ? ESCAPE '\\' OR comune LIKE ? ESCAPE '\\')
         ORDER BY nome ASC
         LIMIT ? OFFSET ?`
      ).bind(likeQuery, likeQuery, likeQuery, limit, offset).all(),
      db.prepare(
        `SELECT f.id, f.titolo, f.didascalia, f.pubblicata_il,
                ac.nome as nome_autore, ac.cognome as cognome_autore, g.nome as nome_gruppo
         FROM fotografie f
         LEFT JOIN account ac ON f.id_autore = ac.id
         LEFT JOIN gruppi g ON f.id_gruppo = g.id
         WHERE f.stato_moderazione = 'approvato'
           AND (f.titolo LIKE ? ESCAPE '\\' OR f.didascalia LIKE ? ESCAPE '\\')
         ORDER BY f.pubblicata_il DESC
         LIMIT ? OFFSET ?`
      ).bind(likeQuery, likeQuery, limit, offset).all(),
    ]);

    const base = (await import("@/lib/base-url")).normalizzaBaseUrl();

    const articoli = (artRes.results as Array<Record<string, unknown>>).map((a) => ({
      tipo: "articolo",
      id: a.id,
      titolo: estraiSnippet(String(a.titolo ?? ""), 100),
      sottotitolo: a.nome_gruppo ?? "",
      url: `${base}/articoli/${a.id}`,
    }));

    const eventi = (evRes.results as Array<Record<string, unknown>>).map((e) => ({
      tipo: "evento",
      id: e.id,
      titolo: estraiSnippet(String(e.titolo ?? ""), 100),
      sottotitolo: `${e.nome_gruppo ? String(e.nome_gruppo) + " · " : ""}${e.luogo ?? ""}`,
      url: `${base}/calendario/${e.id}`,
    }));

    const gruppi = (grRes.results as Array<Record<string, unknown>>).map((g) => ({
      tipo: "gruppo",
      id: g.id,
      titolo: String(g.nome ?? ""),
      sottotitolo: `${g.comune ?? ""} (${g.provincia ?? ""})`,
      url: `${base}/gruppi/${g.id}`,
    }));

    const fotografie = (phRes.results as Array<Record<string, unknown>>).map((f) => ({
      tipo: "fotografia",
      id: f.id,
      titolo: estraiSnippet(String(f.titolo ?? ""), 100),
      sottotitolo: `Foto di ${f.nome_autore ?? ""} ${f.cognome_autore ?? ""}`,
      url: `${base}/galleria/${f.id}`,
    }));

    // Nota: il campo `totale` rappresenta il numero di risultati restituiti
    // nella risposta corrente (limitato dal parametro `limit` per ogni
    // categoria), NON il numero totale assoluto di corrispondenze nel
    // database. Per conoscere il totale globale delle corrispondenze
    // servirebbero query COUNT(*) separate per ogni categoria.
    //
    // l'endpoint restituisce JSON consumato dal client, e l'escaping HTML
    // è già gestito lato client in Navigazione.astro tramite escapaHtml()
    // ed evidenzia(). La sanificazione server-side per define:vars è
    // ridondante per output JSON.
    const risultati = {
      articoli,
      eventi,
      gruppi,
      fotografie,
      totale: articoli.length + eventi.length + gruppi.length + fotografie.length,
    };

    return new Response(JSON.stringify(risultati), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        // Cache-Control public per permettere caching CDN dei risultati
        // pubblici (i risultati di ricerca non contengono dati
        // personalizzati). Vary: Accept segnala ai cache che la risposta
        // varia in base all'header Accept del client: previene cache
        // poisoning se in futuro l'endpoint supporterà formati diversi.
        "Cache-Control": "public, max-age=60",
        "Vary": "Accept",
      },
    });
  } catch (errore) {
    console.error("Errore endpoint ricerca:", errore);
    return rispostaErrore(500, "Errore durante la ricerca", "ERRORE_INTERNO");
  }
};
