/*
  Endpoint POST /api/gruppi/iscriviti
  
  Flusso:
  1. Verifica token Turnstile (prima di qualsiasi altra operazione)
  2. Validazione campi obbligatori
  3. Inserimento gruppo con stato 'in_attesa'
  4. Notifica email al super_admin
  5. Risposta 201 con messaggio di conferma
  
  Non richiede autenticazione: è un endpoint pubblico.
  
  Nota sul logo: il logo è già stato caricato su R2 dal client
  tramite il componente UploadImmagine. L'endpoint riceve solo la chiave R2.
*/

import type { APIRoute } from "astro";
import type { TipoGruppo } from "@/types";
import { verificaTurnstile } from "@/lib/turnstile";
import { inserisciGruppo } from "@/lib/db";
import { validaChiaveR2 } from "@/lib/validazione-media";
import { inviaEmail, templateNuovaIscrizione } from "@/lib/email";

const TIPI_VALIDI: TipoGruppo[] = ["associazione", "osservatorio", "gruppo_informale"];
const PROVINCE_VALIDE = ["AQ", "CH", "PE", "TE"];

/*
  Rate limiting in-memory per l'endpoint pubblico di iscrizione gruppo.
  Limite: 3 iscrizioni per IP in 1 ora.

  La Map è separata da quella del login rate-limiter per evitare che
  tentativi di iscrizione azzerino o interferiscano con il contatore
  dei tentativi di login. Come per gli altri rate limiter del progetto,
  è per-istanza Worker e viene azzerata al riavvio o al rideploy.
*/
const ISCRIZIONI_RATE_LIMIT_FINESTRA_MS = 60 * 60 * 1000; // 1 ora
const ISCRIZIONI_RATE_LIMIT_MAX = 3;

interface RecordIscrizioneRate {
  conteggio: number;
  primoTentativo: number;
}

const iscrizioniRateLimitMap = new Map<string, RecordIscrizioneRate>();

/*
  Verifica se l'IP può effettuare una nuova iscrizione. Ritorna true se la
  richiesta è consentita, false se il limite è stato superato. Aggiorna il
  contatore e pulisce occasionalmente le voci scadute.
*/
function verificaRateLimitIscrizione(ip: string): boolean {
  const ora = Date.now();

  // Pulizia occasionale delle voci scadute.
  if (iscrizioniRateLimitMap.size > 200) {
    for (const [chiave, record] of iscrizioniRateLimitMap.entries()) {
      if (ora - record.primoTentativo > ISCRIZIONI_RATE_LIMIT_FINESTRA_MS) {
        iscrizioniRateLimitMap.delete(chiave);
      }
    }
  }

  const record = iscrizioniRateLimitMap.get(ip);
  if (!record || ora - record.primoTentativo > ISCRIZIONI_RATE_LIMIT_FINESTRA_MS) {
    iscrizioniRateLimitMap.set(ip, { conteggio: 1, primoTentativo: ora });
    return true;
  }

  record.conteggio += 1;
  return record.conteggio <= ISCRIZIONI_RATE_LIMIT_MAX;
}

/*
  Reset della Map del rate limit. Esposizione destinata esclusivamente
  ai test di integrazione per isolare ogni scenario; non richiamare
  in codice di produzione.
*/
export function _resetRateLimitIscrizioniPerTest(): void {
  iscrizioniRateLimitMap.clear();
}

function rispostaErrore(
  stato: number,
  messaggio: string,
  codice: string,
  erroriCampi?: Record<string, string>
): Response {
  return new Response(
    JSON.stringify({
      errore: messaggio,
      codice,
      ...(erroriCampi ? { errori_campi: erroriCampi } : {}),
    }),
    {
      status: stato,
      headers: { "Content-Type": "application/json" },
    }
  );
}

function estraiIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ??
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
    "sconosciuto"
  );
}

export const POST: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime?.env;
  if (!env) {
    return rispostaErrore(503, "Servizio non disponibile", "RUNTIME_NON_DISPONIBILE");
  }

  // Verifica rate limiting (3 iscrizioni per IP in 1 ora).
  const ip = estraiIp(request);
  if (!verificaRateLimitIscrizione(ip)) {
    return rispostaErrore(
      429,
      "Troppe richieste di iscrizione da questo indirizzo IP. Riprova tra un'ora.",
      "RATE_LIMIT_SUPERATO"
    );
  }

  // Leggi il corpo
  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return rispostaErrore(400, "Corpo della richiesta non valido", "JSON_NON_VALIDO");
  }

  if (typeof corpo !== "object" || corpo === null) {
    return rispostaErrore(400, "Corpo della richiesta non valido", "CORPO_NON_VALIDO");
  }

  const dati = corpo as Record<string, unknown>;

  // 1. Verifica Turnstile - prima di qualsiasi altra operazione
  const tokenTurnstile = dati["token_turnstile"];
  if (typeof tokenTurnstile !== "string" || tokenTurnstile.trim() === "") {
    return rispostaErrore(400, "Token anti-bot mancante", "TURNSTILE_MANCANTE");
  }

  const risultatoTurnstile = await verificaTurnstile(
    env.TURNSTILE_SECRET_KEY,
    tokenTurnstile,
    ip
  );

  if (!risultatoTurnstile.ok) {
    return rispostaErrore(
      400,
      risultatoTurnstile.errore ?? "Verifica anti-bot fallita",
      "TURNSTILE_FALLITO"
    );
  }

  // 2. Validazione campi
  const erroriCampi: Record<string, string> = {};

  const nome = typeof dati["nome"] === "string" ? dati["nome"].trim() : "";
  const tipo = typeof dati["tipo"] === "string" ? dati["tipo"] : "";
  const comune = typeof dati["comune"] === "string" ? dati["comune"].trim() : "";
  const provincia = typeof dati["provincia"] === "string" ? dati["provincia"].trim().toUpperCase() : "";
  const email = typeof dati["email"] === "string" ? dati["email"].trim().toLowerCase() : "";

  if (!nome) erroriCampi["nome"] = "Il nome è obbligatorio";
  else if (nome.length > 200) erroriCampi["nome"] = "Il nome supera la lunghezza massima di 200 caratteri";
  if (!tipo || !TIPI_VALIDI.includes(tipo as TipoGruppo)) {
    erroriCampi["tipo"] = "Tipo non valido";
  }
  if (!comune) erroriCampi["comune"] = "Il comune è obbligatorio";
  else if (comune.length > 100) erroriCampi["comune"] = "Il comune supera la lunghezza massima di 100 caratteri";
  if (!provincia) {
    erroriCampi["provincia"] = "Provincia non valida";
  } else if (!PROVINCE_VALIDE.includes(provincia)) {
    erroriCampi["provincia"] = "Provincia non valida";
  }
  if (!email) {
    erroriCampi["email"] = "L'email è obbligatoria";
  } else if (email.length > 254) {
    erroriCampi["email"] = "L'email supera la lunghezza massima di 254 caratteri";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    erroriCampi["email"] = "Formato email non valido";
  }

  // Campi opzionali con validazione
  let annoFondazione: number | null = null;
  if (dati["anno_fondazione"] !== undefined && dati["anno_fondazione"] !== null) {
    const anno = Number(dati["anno_fondazione"]);
    const annoCorrente = new Date().getFullYear();
    if (isNaN(anno) || anno < 1800 || anno > annoCorrente) {
      erroriCampi["anno_fondazione"] = `Anno non valido (1800-${annoCorrente})`;
    } else {
      annoFondazione = anno;
    }
  }

  let sitoWeb: string | null = null;
  if (typeof dati["sito_web"] === "string" && dati["sito_web"].trim() !== "") {
    const sw = dati["sito_web"].trim();
    if (!/^https?:\/\/.+/.test(sw)) {
      erroriCampi["sito_web"] = "Il sito web deve iniziare con http:// o https://";
    } else if (sw.length > 500) {
      erroriCampi["sito_web"] = "Il sito web supera la lunghezza massima di 500 caratteri";
    } else {
      sitoWeb = sw;
    }
  }

  const indirizzo =
    typeof dati["indirizzo"] === "string" && dati["indirizzo"].trim()
      ? dati["indirizzo"].trim()
      : null;

  if (indirizzo && indirizzo.length > 300) {
    erroriCampi["indirizzo"] = "L'indirizzo supera la lunghezza massima di 300 caratteri";
  }

  const telefono =
    typeof dati["telefono"] === "string" && dati["telefono"].trim()
      ? dati["telefono"].trim()
      : null;

  if (telefono) {
    if (telefono.length > 30) {
      erroriCampi["telefono"] = "Il telefono supera la lunghezza massima di 30 caratteri";
    } else {
      // Validazione formato telefono: cifra, spazi, +, -, parentesi tonde.
      // Richiede almeno 6 cifre per evitare stringhe casuali corte.
      // Allineato con la validazione in /api/gruppi/[id]/modifica.ts per
      // garantire coerenza tra iscrizione e modifica: un telefono accettato
      // in iscrizione deve essere accettato anche in modifica successiva.
      const cifre = telefono.replace(/\D/g, "");
      if (cifre.length < 6 || !/^[\d\s+()-]+$/.test(telefono)) {
        erroriCampi["telefono"] = "Telefono non valido (cifre, spazi, +, -, parentesi; minimo 6 cifre)";
      }
    }
  }

  const descrizione =
    typeof dati["descrizione"] === "string" && dati["descrizione"].trim()
      ? dati["descrizione"].trim()
      : null;

  if (descrizione && descrizione.length > 5000) {
    erroriCampi["descrizione"] = "La descrizione supera la lunghezza massima di 5000 caratteri";
  }

  // social_json: stringa JSON opzionale (facebook, instagram, ecc.)
  let socialJson: string | null = null;
  if (dati["social_json"] !== undefined && dati["social_json"] !== null) {
    if (typeof dati["social_json"] !== "string") {
      erroriCampi["social_json"] = "social_json deve essere una stringa JSON";
    } else {
      const jsonRaw = dati["social_json"].trim();
      if (jsonRaw) {
        if (jsonRaw.length > 2000) {
          erroriCampi["social_json"] = "Il campo social_json supera la lunghezza massima di 2000 caratteri";
        } else {
          try {
            const parsed = JSON.parse(jsonRaw);
            if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
              erroriCampi["social_json"] = "social_json deve essere un oggetto JSON";
            } else {
              socialJson = jsonRaw;
            }
          } catch {
            erroriCampi["social_json"] = "Formato JSON non valido per social_json";
          }
        }
      }
    }
  }

  const logoChiaveR2 =
    typeof dati["logo_chiave_r2"] === "string" && dati["logo_chiave_r2"].trim()
      ? dati["logo_chiave_r2"].trim()
      : null;

  if (logoChiaveR2 && !validaChiaveR2(logoChiaveR2, "logo_gruppo")) {
    erroriCampi["logo_chiave_r2"] = "Chiave logo non valida";
  }

  if (Object.keys(erroriCampi).length > 0) {
    return rispostaErrore(
      400,
      "Alcuni campi non sono validi",
      "VALIDAZIONE_FALLITA",
      erroriCampi
    );
  }

  // 3. Inserimento nel database
  const db = env.DB as D1Database;

  // Verifica che il logo (se fornito) sia stato effettivamente caricato
  // tramite l'endpoint di upload: l'utente non è autenticato, quindi non
  // possiamo vincolare la verifica all'id_uploader, ma almeno ci assicuriamo
  // che la chiave esista in media_uploads con categoria 'logo_gruppo'.
  // Inoltre verifichiamo che la chiave non sia già stata usata da un altro
  // gruppo: l'upload anonimo per categoria logo_gruppo è condiviso, e senza
  // questa verifica due richieste concorrenti potrebbero riutilizzare la
  // stessa chiave per loghi diversi.
  if (logoChiaveR2) {
    const rigaLogo = await db
      .prepare(
        `SELECT 1 FROM media_uploads WHERE chiave_r2 = ? AND categoria = 'logo_gruppo'`
      )
      .bind(logoChiaveR2)
      .first<{ "1": number }>();

    if (!rigaLogo) {
      return rispostaErrore(
        400,
        "Il logo fornito non risulta caricato sul server",
        "LOGO_NON_TROVATO",
        { logo_chiave_r2: "Carica nuovamente il logo" }
      );
    }

    const giaUsato = await db
      .prepare(`SELECT 1 FROM gruppi WHERE logo_chiave_r2 = ?`)
      .bind(logoChiaveR2)
      .first<{ "1": number }>();
    if (giaUsato) {
      erroriCampi["logo_chiave_r2"] = "Questo logo è già in uso da un altro gruppo";
    }
  }

  // Se dopo i controlli su DB sono emersi errori sui campi (es. logo già
  // usato), restituisci 400 prima di tentare l'inserimento.
  if (Object.keys(erroriCampi).length > 0) {
    return rispostaErrore(
      400,
      "Alcuni campi non sono validi",
      "VALIDAZIONE_FALLITA",
      erroriCampi
    );
  }
  let idGruppo: number;

  try {
    idGruppo = await inserisciGruppo(db, {
      nome,
      tipo: tipo as TipoGruppo,
      anno_fondazione: annoFondazione,
      comune,
      provincia,
      indirizzo,
      sito_web: sitoWeb,
      email,
      telefono,
      social_json: socialJson,
      descrizione,
      logo_chiave_r2: logoChiaveR2,
    });
  } catch (errore) {
    // Gestione del vincolo UNIQUE su gruppi.logo_chiave_r2 (migrazione 0013):
    // due richieste concorrenti che tentano di assegnare lo stesso logo
    // passano il pre-check giaUsato ma una delle due fallisce qui con errore
    // 2067. Restituiamo 409 LOGO_GIA_IN_USO per una UX coerente.
    const codiceErrore = (errore as { code?: number }).code;
    const messaggioErrore = errore instanceof Error ? errore.message : String(errore);
    if (codiceErrore === 2067 || /UNIQUE constraint failed: gruppi\.logo_chiave_r2/i.test(messaggioErrore)) {
      return rispostaErrore(409, "Questo logo è già in uso da un altro gruppo", "LOGO_GIA_IN_USO", {
        logo_chiave_r2: "Carica un logo diverso",
      });
    }
    console.error("Errore inserimento gruppo:", errore);
    return rispostaErrore(500, "Errore durante il salvataggio", "ERRORE_DATABASE");
  }

  // 4. Notifica email al super_admin (fire-and-forget)
  const templateEmail = templateNuovaIscrizione({
    nome,
    tipo,
    comune,
    provincia,
    email,
    idGruppo,
  }, env.SITO_DOMINIO);

  inviaEmail(env, {
    destinatario: env.SUPER_ADMIN_EMAIL,
    oggetto: templateEmail.oggetto,
    corpo: templateEmail.corpo,
    corpoTesto: templateEmail.corpoTesto,
  }).catch((errore) => {
    console.error("Errore invio email notifica iscrizione:", errore);
  });

  // 5. Risposta di successo
  return new Response(
    JSON.stringify({
      ok: true,
      messaggio: "Richiesta di iscrizione ricevuta. Verrai contattato via email.",
      id: idGruppo,
    }),
    {
      status: 201,
      headers: { "Content-Type": "application/json" },
    }
  );
};
