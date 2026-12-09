/*
  Endpoint per servire i file da R2 come stream binario.
  Determina il Content-Type dall'estensione della chiave.
  Cache-Control immutable per i file di produzione.

  Controllo degli accessi basato sul prefisso della chiave:
  - loghi/: pubblico (i loghi dei gruppi approvati sono visibili a tutti)
  - fotografie/ e inline/: richiedono autenticazione e verifica ownership
    (l'utente autenticato deve essere il proprietario del file caricato)
  - qualsiasi altro prefisso: richiede autenticazione e ownership

  Se un file non viene trovato su R2, restituisce 404 senza
  eseguire richieste esterne (prevenzione SSRF).

  Sicurezza:
  - La chiave è validata con una regex whitelist (caratteri sicuri + estensioni
    permesse) per prevenire path traversal e accesso a file arbitrari.
  - Per i file SVG (che possono contenere script), viene forzato
    Content-Disposition: attachment per impedirne l'esecuzione inline nel
    browser, e viene imposto Content-Security-Policy: default-src 'none'
    come ulteriore difesa in profondità.
  - Content-Security-Policy: default-src 'none' è applicato a tutte le
    risposte di questo endpoint per neutralizzare qualsiasi contenuto attivo.
*/

import type { APIRoute } from "astro";
import type { CategoriaMediaR2 } from "@/types";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";
import { verificaOwnershipChiave } from "@/lib/db";

const TIPI_MIME: Record<string, string> = {
  webp: "image/webp",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  txt: "text/plain; charset=utf-8",
  svg: "image/svg+xml",
};

// Regex whitelist per le chiavi R2 servite da questo endpoint.
// Accetta solo caratteri alfanumerici minuscoli, underscore, slash, trattino,
// seguiti da una delle estensioni permesse. Rifiuta path traversal (..), spazi,
// e qualsiasi estensione non nella whitelist.
const REGEX_CHIAVE_VALIDA = /^[a-z0-9/_-]+\.(webp|jpg|jpeg|png|gif|svg|txt)$/i;

function determinaTipoMime(chiave: string): string {
  // split(".") restituisce sempre almeno un elemento, quindi pop() non è undefined.
  const estensione = chiave.split(".").pop()!.toLowerCase();
  // La regex REGEX_CHIAVE_VALIDA garantisce che l'estensione sia una di quelle
  // in TIPI_MIME, quindi l'indicizzazione è sicura (uso ! per asserirlo).
  return TIPI_MIME[estensione]!;
}

/*
  Verifica se la chiave fa riferimento a un file SVG. I file SVG possono
  contenere script embedded (onload, <script>, ecc.) e vengono serviti con
  Content-Disposition: attachment per impedirne l'esecuzione inline nel
  browser, oltre alla CSP default-src 'none' applicata a tutte le risposte.
*/
function isSvg(chiave: string): boolean {
  return chiave.toLowerCase().endsWith(".svg");
}

/*
  Mappa il prefisso della chiave alla categoria media corrispondente.
  Ritorna null per le chiavi pubbliche (loghi/) e undefined per i prefissi
  non riconosciuti, che vengono trattati come non autorizzati.
*/
function categoriaPerPrefisso(chiave: string): {
  pubblica: boolean;
  categoria: CategoriaMediaR2 | null;
} {
  if (chiave.startsWith("loghi/")) {
    return { pubblica: true, categoria: null };
  }
  if (chiave.startsWith("fotografie/")) {
    return { pubblica: false, categoria: "fotografia" };
  }
  if (chiave.startsWith("inline/")) {
    return { pubblica: false, categoria: "immagine_inline" };
  }
  // Prefisso non riconosciuto: trattato come privato richiedente ownership,
  // ma senza categoria nota la verifica fallirà sempre (deny by default).
  return { pubblica: false, categoria: null };
}

export const GET: APIRoute = async ({ params, locals, request }) => {
  const chiave = params.chiave;

  if (!chiave) {
    return new Response(
      JSON.stringify({ errore: "Chiave non specificata", codice: "CHIAVE_MANCANTE" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  // Validazione whitelist della chiave: previene path traversal e accesso
  // a file con estensioni non permesse (es. .html, .js).
  if (!REGEX_CHIAVE_VALIDA.test(chiave)) {
    return new Response(
      JSON.stringify({ errore: "Chiave non valida", codice: "CHIAVE_NON_VALIDA" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const env = locals.runtime?.env;
  if (!env) {
    return new Response(
      JSON.stringify({ errore: "Runtime non disponibile", codice: "RUNTIME_NON_DISPONIBILE" }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
  }

  const { pubblica, categoria } = categoriaPerPrefisso(chiave);

  const db = env.DB as D1Database;

  // Eccezione pubblica per le fotografie approvate e le immagini inline
  // collegate ad articoli approvati: devono essere visibili anche agli
  // utenti anonimi per il rendering pubblico del corpo dell'articolo e
  // delle pagine di dettaglio.
  if (!pubblica && chiave.startsWith("fotografie/")) {
    const fotoApprovata = await db.prepare(
      `SELECT 1 FROM fotografie WHERE chiave_r2 = ? AND stato_moderazione = 'approvato'`
    ).bind(chiave).first();
    if (fotoApprovata) {
      return serviOggettoR2(env, chiave, false, request);
    }
  }

  if (!pubblica && chiave.startsWith("inline/")) {
    const articoloApprovato = await db
      .prepare(
        `SELECT 1 FROM immagini_inline ii
         JOIN articoli a ON ii.id_articolo = a.id
         WHERE ii.chiave_r2 = ? AND a.stato_moderazione = 'approvato'`
      )
      .bind(chiave)
      .first<{ "1": number }>();
    if (articoloApprovato) {
      return serviOggettoR2(env, chiave, false, request);
    }
  }

  // Per le chiavi private richiediamo autenticazione e verifica ownership.
  if (!pubblica) {
    const account = ottieniAccountDaLocals(locals);
    if (!account) {
      return new Response(
        JSON.stringify({ errore: "Autenticazione richiesta", codice: "NON_AUTENTICATO" }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      );
    }

    // Se la categoria è nota, verifichiamo che l'utente sia il proprietario.
    // Per prefissi non riconosciuti (categoria null) neghiamo l'accesso.
    if (categoria === null) {
      return new Response(
        JSON.stringify({ errore: "Accesso non autorizzato", codice: "ACCESSO_NEGATO" }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      );
    }

    // Bypass per super_admin: può accedere a qualsiasi chiave privata per
    // moderare foto e immagini inline senza doverne essere il proprietario.
    const isSuperAdmin = haRuolo(account, "super_admin");

    // Bypass per moderatore_gruppo e referente_principale: possono accedere
    // alle foto e alle immagini inline del proprio gruppo durante la
    // moderazione, anche se non ne sono gli autori. L'appartenenza al gruppo
    // viene verificata con una query diretta sulla tabella che contiene la
    // chiave R2 (fotografie o immagini_inline collegate a articoli).
    const isModeratoreOReferente =
      account.ruolo === "moderatore_gruppo" ||
      account.ruolo === "referente_principale";

    if (!isSuperAdmin) {
      const fotoDelProprioGruppo =
        isModeratoreOReferente && account.id_gruppo !== null
          ? await verificaChiaveInGruppoModeratore(db, chiave, account.id_gruppo)
          : false;

      if (!fotoDelProprioGruppo) {
        // Se la chiave non appartiene al gruppo del moderatore/referente,
        // viene comunque concessa se l'utente ne è il proprietario diretto
        // (caso di un moderatore che ha caricato una foto a proprio nome).
        const possiede = await verificaOwnershipChiave(db, chiave, account.id, categoria);
        if (!possiede) {
          return new Response(
            JSON.stringify({ errore: "Accesso non autorizzato", codice: "ACCESSO_NEGATO" }),
            { status: 403, headers: { "Content-Type": "application/json" } }
          );
        }
      }
    }
  }

  return serviOggettoR2(env, chiave, !pubblica, request);
};

/*
  Verifica che una chiave R2 appartenga a un contenuto del gruppo indicato.
  Per le chiavi `fotografie/`: controlla la tabella fotografie.
  Per le chiavi `inline/`: controlla la join tra immagini_inline e articoli.
  Ritorna true se il contenuto esiste ed è associato al gruppo, false altrimenti.
*/
async function verificaChiaveInGruppoModeratore(
  db: D1Database,
  chiave: string,
  idGruppo: number
): Promise<boolean> {
  if (chiave.startsWith("fotografie/")) {
    const riga = await db
      .prepare(
        `SELECT 1 FROM fotografie WHERE chiave_r2 = ? AND id_gruppo = ?`
      )
      .bind(chiave, idGruppo)
      .first<{ "1": number }>();
    return riga !== null;
  }
  const riga = await db
    .prepare(
      `SELECT 1 FROM immagini_inline ii
       JOIN articoli a ON ii.id_articolo = a.id
       WHERE ii.chiave_r2 = ? AND a.id_gruppo = ?`
    )
    .bind(chiave, idGruppo)
    .first<{ "1": number }>();
  return riga !== null;
}

/*
  Estrazione del serving dell'oggetto R2 in funzione separata per poter
  essere riutilizzata sia dal ramo pubblico sia dal ramo privato autorizzato.
  Il parametro `privata` controlla la direttiva Cache-Control: per i file
  pubblichi (loghi, foto approvate, immagini inline in articoli approvati)
  usiamo `public, immutable` per massimizzare la cache condivisa; per i file
  privati (foto non approvate, immagini inline collegate ad articoli non
  approvati) usiamo `private, no-store` per evitare che un proxy intermedio
  memorizzi contenuti visibili solo al proprietario o al moderatore.
*/
async function serviOggettoR2(
  env: AmbienteCloudflare,
  chiave: string,
  privata: boolean,
  request: Request
): Promise<Response> {
  try {
    const r2 = env.MEDIA as R2Bucket;
    const oggetto = await r2.get(chiave);

    if (!oggetto) {
      return new Response(
        JSON.stringify({ errore: "File non trovato", codice: "NON_TROVATO" }),
        { status: 404, headers: { "Content-Type": "application/json" } }
      );
    }

    const tipoMime = determinaTipoMime(chiave);

    // Headers di base comuni a tutte le risposte binarie.
    // Usiamo oggetto.size per Content-Length e streammiamo oggetto.body
    // invece di caricare l'intero ArrayBuffer in memoria (evita memory
    // exhaustion su file grandi in concorrenza).
    const headers = new Headers({
      "Content-Type": tipoMime,
      // Per i file pubblici abilitiamo la cache condivisa (proxy, CDN) con
      // immutabilità per un anno. Per i file privati usiamo no-store per
      // impedire qualsiasi caching intermedio di contenuti che potrebbero
      // essere visibili solo al proprietario o al moderatore.
      "Cache-Control": privata
        ? "private, max-age=0, no-store"
        : "public, max-age=31536000, immutable",
      "Content-Length": String(oggetto.size),
      "ETag": oggetto.etag ? `"${oggetto.etag}"` : "",
      // Difesa in profondità: neutralizza qualsiasi contenuto attivo (script
      // inline, SVG animato, ecc.) anche se il Content-Type venisse interpretato
      // diversamente da un proxy upstream o da un'estensione del browser.
      "Content-Security-Policy": "default-src 'none'",
    });

    // Per i file SVG (che possono contenere script embedded) forziamo
    // Content-Disposition: attachment per impedirne l'esecuzione inline
    // nel browser, come ulteriore difesa oltre alla CSP default-src 'none'.
    if (isSvg(chiave)) {
      const nomeFile = chiave.split("/").pop()!;
      headers.set("Content-Disposition", `attachment; filename="${nomeFile}"`);
    }

    // Gestione conditional GET: se il client ha già una copia in cache con
    // lo stesso ETag, rispondiamo 304 Not Modified senza inviare il corpo.
    // Risparmia banda e risorse R2 senza impatto sulla correttezza.
    const ifNoneMatch = request.headers.get("If-None-Match");
    if (
      ifNoneMatch !== null &&
      oggetto.etag &&
      ifNoneMatch === `"${oggetto.etag}"`
    ) {
      return new Response(null, {
        status: 304,
        headers: {
          "ETag": `"${oggetto.etag}"`,
          "Cache-Control": headers.get("Cache-Control") ?? "",
        },
      });
    }

    // oggetto.body è un ReadableStream tipizzato da R2 (R2ObjectBody).
    // new Response(ReadableStream) effettua lo streaming del corpo senza
    // bufferizzare l'intero contenuto in memoria.
    return new Response(oggetto.body, {
      status: 200,
      headers,
    });
  } catch (errore) {
    console.error("Errore R2 get:", errore);
    return new Response(
      JSON.stringify({ errore: "Errore interno", codice: "ERRORE_INTERNO" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
