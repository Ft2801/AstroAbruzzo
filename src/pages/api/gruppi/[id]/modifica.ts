/*
  Endpoint POST /api/gruppi/[id]/modifica

  Permette al referente_principale o super_admin di modificare il proprio gruppo.
  Il moderatore_gruppo può modificare solo i campi "presentazionali"
  (descrizione, indirizzo, telefono, sito_web, social_json, logo_chiave_r2).
  Il super_admin e il referente_principale possono modificare tutti i campi.

  Tutti i campi sono validati server-side con gli stessi criteri di /api/gruppi/iscriviti.
  I campi non specificati nel body non vengono toccati (no reset silente a null).

  Risposte:
  - 200: { ok: true }
  - 400: { errore, codice, errori_campi? }
  - 401: non autenticato
  - 403: non autorizzato (non è il proprio gruppo, o ruolo insufficiente per il campo)
  - 404: gruppo non trovato
  - 500: errore interno
*/

import type { APIRoute } from "astro";
import type { AggiornamentoGruppo, StatoGruppo, TipoGruppo } from "@/types";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";
import { trovaPerId as trovaGruppoPerId, aggiornaGruppo, inserisciLogModerazione, verificaOwnershipChiave } from "@/lib/db";
import { AZIONI_MODERAZIONE } from "@/types";

const PROVINCE_VALIDE_ABRUZZO = ["AQ", "TE", "PE", "CH"] as const;
const TIPI_GRUPPO_VALIDI: TipoGruppo[] = ["associazione", "osservatorio", "gruppo_informale"];

// Campi che un moderatore_gruppo può modificare (solo presentazionali).
const CAMPI_MODIFICABILI_MODERATORE = new Set([
  "descrizione",
  "indirizzo",
  "telefono",
  "sito_web",
  "social_json",
  "logo_chiave_r2",
]);

const LIMITE_LUNGHEZZA: Record<string, number> = {
  nome: 200,
  comune: 100,
  provincia: 2,
  indirizzo: 300,
  sito_web: 500,
  email: 254,
  telefono: 30,
  social_json: 2000,
  descrizione: 5000,
  logo_chiave_r2: 300,
};

function rispostaErrore(
  stato: number,
  messaggio: string,
  codice: string,
  extra?: Record<string, unknown>
): Response {
  return new Response(
    JSON.stringify({ errore: messaggio, codice, ...(extra ?? {}) }),
    { status: stato, headers: { "Content-Type": "application/json" } }
  );
}

function validaUrlHttps(url: string): boolean {
  const limite = LIMITE_LUNGHEZZA.sito_web!;
  if (url.length > limite) return false;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function validaEmail(email: string): boolean {
  const limite = LIMITE_LUNGHEZZA.email!;
  if (email.length > limite) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validaTelefono(telefono: string): boolean {
  const limite = LIMITE_LUNGHEZZA.telefono!;
  if (telefono.length > limite) return false;
  // Permette cifre, spazi, +, -, parentesi tonde. Almeno 6 cifre.
  const cifre = telefono.replace(/\D/g, "");
  if (cifre.length < 6) return false;
  return /^[\d\s+()-]+$/.test(telefono);
}

function validaChiaveR2(chiave: string): boolean {
  const limite = LIMITE_LUNGHEZZA.logo_chiave_r2!;
  if (chiave.length > limite) return false;
  // Permette path con sottocartelle alfanumerici, trattini, underscore, slash, e estensione immagine.
  return /^[a-z0-9/_-]+\.(webp|jpg|jpeg|png|gif)$/i.test(chiave);
}

export const POST: APIRoute = async ({ params, request, locals }) => {
  const account = ottieniAccountDaLocals(locals);
  if (!account) {
    return rispostaErrore(401, "Autenticazione richiesta", "NON_AUTENTICATO");
  }

  const env = locals.runtime?.env;
  if (!env) {
    return rispostaErrore(503, "Servizio non disponibile", "RUNTIME_NON_DISPONIBILE");
  }

  const idRaw = params.id;
  const idGruppo = idRaw ? parseInt(idRaw, 10) : NaN;
  if (isNaN(idGruppo) || idGruppo <= 0) {
    return rispostaErrore(400, "ID gruppo non valido", "ID_NON_VALIDO");
  }

  // Parse e validazione tipo del body
  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return rispostaErrore(400, "Corpo della richiesta non valido", "JSON_NON_VALIDO");
  }
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) {
    return rispostaErrore(400, "Corpo della richiesta non valido", "CORPO_NON_VALIDO");
  }
  const dati = corpo as Record<string, unknown>;

  const db = env.DB as D1Database;

  // Verifica che il gruppo esista
  const gruppo = await trovaGruppoPerId(db, idGruppo);
  if (!gruppo) {
    return rispostaErrore(404, "Gruppo non trovato", "NON_TROVATO");
  }

  // Autorizzazione: solo super_admin, referente_principale del gruppo,
  // o moderatore_gruppo del gruppo possono modificare.
  const isSuperAdmin = haRuolo(account, "super_admin");
  const isReferente = account.ruolo === "referente_principale" && account.id_gruppo === idGruppo;
  const isModeratore = account.ruolo === "moderatore_gruppo" && account.id_gruppo === idGruppo;

  if (!isSuperAdmin && !isReferente && !isModeratore) {
    return rispostaErrore(403, "Non puoi modificare questo gruppo", "PERMESSI_INSUFFICIENTI");
  }

  const isModeratoreOnly = isModeratore && !isSuperAdmin && !isReferente;

  // Costruisce l'aggiornamento validando ogni campo presente
  const aggiornamento: AggiornamentoGruppo = {};
  const erroriCampi: Record<string, string> = {};
  const campiModificati: string[] = [];

  // Verifica che i campi richiesti siano consentiti per il ruolo
  for (const chiave of Object.keys(dati)) {
    if (isModeratoreOnly && !CAMPI_MODIFICABILI_MODERATORE.has(chiave)) {
      return rispostaErrore(
        403,
        `Il ruolo moderatore_gruppo non può modificare il campo '${chiave}'`,
        "CAMPO_NON_PERMESSO",
        { campo: chiave }
      );
    }
  }

  // Nome
  if ("nome" in dati) {
    const v = dati["nome"];
    const limite = LIMITE_LUNGHEZZA.nome!;
    if (typeof v !== "string" || v.trim().length === 0) {
      erroriCampi["nome"] = "Il nome è obbligatorio";
    } else if (v.length > limite) {
      erroriCampi["nome"] = `Il nome non può superare ${limite} caratteri`;
    } else {
      aggiornamento.nome = v.trim();
      campiModificati.push("nome");
    }
  }

  // Tipo
  if ("tipo" in dati) {
    const v = dati["tipo"];
    if (typeof v !== "string" || !TIPI_GRUPPO_VALIDI.includes(v as TipoGruppo)) {
      erroriCampi["tipo"] = "Tipo non valido (valori ammessi: associazione, osservatorio, gruppo_informale)";
    } else {
      aggiornamento.tipo = v as TipoGruppo;
      campiModificati.push("tipo");
    }
  }

  // Anno fondazione
  if ("anno_fondazione" in dati) {
    const v = dati["anno_fondazione"];
    if (v === null || v === undefined || v === "") {
      aggiornamento.anno_fondazione = null;
      campiModificati.push("anno_fondazione");
    } else {
      const anno = typeof v === "number" ? v : parseInt(String(v), 10);
      const annoCorrente = new Date().getFullYear();
      if (isNaN(anno) || anno < 1800 || anno > annoCorrente) {
        erroriCampi["anno_fondazione"] = `Anno non valido (1800-${annoCorrente})`;
      } else {
        aggiornamento.anno_fondazione = anno;
        campiModificati.push("anno_fondazione");
      }
    }
  }

  // Comune
  if ("comune" in dati) {
    const v = dati["comune"];
    const limite = LIMITE_LUNGHEZZA.comune!;
    if (typeof v !== "string" || v.trim().length === 0) {
      erroriCampi["comune"] = "Il comune è obbligatorio";
    } else if (v.length > limite) {
      erroriCampi["comune"] = `Il comune non può superare ${limite} caratteri`;
    } else {
      aggiornamento.comune = v.trim();
      campiModificati.push("comune");
    }
  }

  // Provincia
  if ("provincia" in dati) {
    const v = dati["provincia"];
    if (typeof v !== "string" || !PROVINCE_VALIDE_ABRUZZO.includes(v.toUpperCase() as typeof PROVINCE_VALIDE_ABRUZZO[number])) {
      erroriCampi["provincia"] = "Provincia non valida (valori ammessi in Abruzzo: AQ, TE, PE, CH)";
    } else {
      aggiornamento.provincia = v.toUpperCase();
      campiModificati.push("provincia");
    }
  }

  // Indirizzo (opzionale)
  if ("indirizzo" in dati) {
    const v = dati["indirizzo"];
    const limite = LIMITE_LUNGHEZZA.indirizzo!;
    if (v === null || v === undefined || v === "") {
      aggiornamento.indirizzo = null;
      campiModificati.push("indirizzo");
    } else if (typeof v !== "string" || v.length > limite) {
      erroriCampi["indirizzo"] = `Indirizzo non valido (massimo ${limite} caratteri)`;
    } else {
      aggiornamento.indirizzo = v.trim();
      campiModificati.push("indirizzo");
    }
  }

  // Sito web
  if ("sito_web" in dati) {
    const v = dati["sito_web"];
    if (v === null || v === undefined || v === "") {
      aggiornamento.sito_web = null;
      campiModificati.push("sito_web");
    } else if (typeof v !== "string" || !validaUrlHttps(v.trim())) {
      erroriCampi["sito_web"] = "Sito web non valido (deve iniziare con http:// o https://)";
    } else {
      aggiornamento.sito_web = v.trim();
      campiModificati.push("sito_web");
    }
  }

  // Email
  if ("email" in dati) {
    const v = dati["email"];
    if (typeof v !== "string" || v.trim().length === 0) {
      erroriCampi["email"] = "L'email è obbligatoria";
    } else {
      const emailNorm = v.trim().toLowerCase();
      if (!validaEmail(emailNorm)) {
        erroriCampi["email"] = "Formato email non valido";
      } else {
        aggiornamento.email = emailNorm;
        campiModificati.push("email");
      }
    }
  }

  // Telefono
  if ("telefono" in dati) {
    const v = dati["telefono"];
    if (v === null || v === undefined || v === "") {
      aggiornamento.telefono = null;
      campiModificati.push("telefono");
    } else if (typeof v !== "string" || !validaTelefono(v.trim())) {
      erroriCampi["telefono"] = "Telefono non valido (cifre, spazi, +, -, parentesi; minimo 6 cifre)";
    } else {
      aggiornamento.telefono = v.trim();
      campiModificati.push("telefono");
    }
  }

  // Social JSON
  if ("social_json" in dati) {
    const v = dati["social_json"];
    const limite = LIMITE_LUNGHEZZA.social_json!;
    if (v === null || v === undefined || v === "") {
      aggiornamento.social_json = null;
      campiModificati.push("social_json");
    } else if (typeof v !== "string") {
      erroriCampi["social_json"] = "social_json deve essere una stringa JSON";
    } else if (v.length > limite) {
      erroriCampi["social_json"] = `social_json troppo lungo (massimo ${limite} caratteri)`;
    } else {
      // Verifica che sia JSON valido e oggetto
      try {
        const parsed = JSON.parse(v);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          erroriCampi["social_json"] = "social_json deve essere un oggetto JSON";
        } else {
          aggiornamento.social_json = v;
          campiModificati.push("social_json");
        }
      } catch {
        erroriCampi["social_json"] = "social_json non è JSON valido";
      }
    }
  }

  // Descrizione
  if ("descrizione" in dati) {
    const v = dati["descrizione"];
    const limite = LIMITE_LUNGHEZZA.descrizione!;
    if (v === null || v === undefined || v === "") {
      aggiornamento.descrizione = null;
      campiModificati.push("descrizione");
    } else if (typeof v !== "string" || v.length > limite) {
      erroriCampi["descrizione"] = `Descrizione troppo lunga (massimo ${limite} caratteri)`;
    } else {
      aggiornamento.descrizione = v;
      campiModificati.push("descrizione");
    }
  }

  // Logo chiave R2
  if ("logo_chiave_r2" in dati) {
    const v = dati["logo_chiave_r2"];
    if (v === null || v === undefined || v === "") {
      aggiornamento.logo_chiave_r2 = null;
      campiModificati.push("logo_chiave_r2");
    } else if (typeof v !== "string" || !validaChiaveR2(v.trim())) {
      erroriCampi["logo_chiave_r2"] = "Chiave logo non valida (formato atteso: loghi/AAAA/MM/uuid.estensione)";
    } else if (!v.startsWith("loghi/")) {
      erroriCampi["logo_chiave_r2"] = "La chiave del logo deve appartenere alla categoria 'loghi/'";
    } else {
      aggiornamento.logo_chiave_r2 = v.trim();
      campiModificati.push("logo_chiave_r2");
    }
  }

  // Stato (solo super_admin)
  if ("stato" in dati) {
    if (!isSuperAdmin) {
      return rispostaErrore(403, "Solo il super_admin può cambiare lo stato del gruppo", "PERMESSI_INSUFFICIENTI");
    }
    const v = dati["stato"];
    const STATI_VALIDI: StatoGruppo[] = ["in_attesa", "approvato", "sospeso", "rifiutato"];
    if (typeof v !== "string" || !STATI_VALIDI.includes(v as StatoGruppo)) {
      erroriCampi["stato"] = "Stato non valido";
    } else {
      aggiornamento.stato = v as StatoGruppo;
      campiModificati.push("stato");
    }
  }

  if (Object.keys(erroriCampi).length > 0) {
    return rispostaErrore(400, "Alcuni campi non sono validi", "VALIDAZIONE_FALLITA", { errori_campi: erroriCampi });
  }

  if (campiModificati.length === 0) {
    return rispostaErrore(400, "Nessun campo da aggiornare", "NESSUN_CAMPO");
  }

  // Verifica ownership del nuovo logo (se fornito, non nullo e diverso
  // dal logo attuale): l'utente autenticato deve essere il proprietario
  // del file caricato. Se il logo inviato coincide con quello attuale,
  // l'ownership non viene verificata: il logo non sta cambiando e potrebbe
  // essere stato caricato anonimamente durante l'iscrizione (id_uploader = 0).
  if (aggiornamento.logo_chiave_r2 && aggiornamento.logo_chiave_r2 !== gruppo.logo_chiave_r2) {
    const possiede = await verificaOwnershipChiave(
      db,
      aggiornamento.logo_chiave_r2,
      account.id,
      "logo_gruppo"
    );
    if (!possiede) {
      return rispostaErrore(
        403,
        "Non sei il proprietario del logo fornito",
        "OWNERSHIP_LOGO",
        { errori_campi: { logo_chiave_r2: "Carica nuovamente il logo" } }
      );
    }

    // Pre-check anti-riuso del logo: il vincolo UNIQUE su gruppi.logo_chiave_r2
    // (migrazione 0013) garantisce atomicità a livello DB, ma verifichiamo
    // esplicitamente prima dell'UPDATE per restituire un errore 409 più
    // chiaro (LOGO_GIA_IN_USO) anziché un generico 500 ERRORE_DATABASE.
    const giaUsato = await db
      .prepare(`SELECT 1 FROM gruppi WHERE logo_chiave_r2 = ? AND id != ?`)
      .bind(aggiornamento.logo_chiave_r2, idGruppo)
      .first<{ "1": number }>();
    if (giaUsato) {
      return rispostaErrore(
        409,
        "Questo logo è già in uso da un altro gruppo",
        "LOGO_GIA_IN_USO",
        { errori_campi: { logo_chiave_r2: "Carica un logo diverso" } }
      );
    }
  }

  try {
    await aggiornaGruppo(db, idGruppo, aggiornamento);
  } catch (errore) {
    // Gestione del vincolo UNIQUE su gruppi.logo_chiave_r2 (migrazione 0013):
    // due richieste concorrenti che tentano di assegnare lo stesso logo
    // passano il pre-check ma una delle due fallisce qui con errore 2067.
    // Restituiamo 409 LOGO_GIA_IN_USO per una UX coerente.
    const codiceErrore = (errore as { code?: number }).code;
    const messaggioErrore = errore instanceof Error ? errore.message : String(errore);
    if (codiceErrore === 2067 || /UNIQUE constraint failed: gruppi\.logo_chiave_r2/i.test(messaggioErrore)) {
      return rispostaErrore(
        409,
        "Questo logo è già in uso da un altro gruppo",
        "LOGO_GIA_IN_USO",
        { errori_campi: { logo_chiave_r2: "Carica un logo diverso" } }
      );
    }
    console.error("Errore modifica gruppo", { idGruppo, accountId: account.id, errore });
    return rispostaErrore(500, "Errore durante l'aggiornamento", "ERRORE_DATABASE");
  }

  // Inserisce log di moderazione per audit trail.
  // Quando l'aggiornamento include un cambio di stato, viene usata
  // l'azione di moderazione specifica (GRUPPO_APPROVATO, GRUPPO_SOSPESO,
  // GRUPPO_RIFIUTATO, GRUPPO_RIAPERTO) invece del generico GRUPPO_MODIFICATO,
  // per garantire coerenza nel trail di audit con gli endpoint dedicati
  // /approva e /rifiuta.
  //
  // Semantica delle transizioni di stato:
  //   in_attesa  -> GRUPPO_RIAPERTO  (riapertura di una pratica sospesa/rifiutata)
  //   approvato  -> GRUPPO_APPROVATO (nuova approvazione o riattivazione)
  //   sospeso    -> GRUPPO_SOSPESO   (sospensione di un gruppo approvato)
  //   rifiutato  -> GRUPPO_RIFIUTATO (rifiuto definitivo)
  let azioneLog: string = AZIONI_MODERAZIONE.GRUPPO_MODIFICATO;
  if (aggiornamento.stato === "approvato") {
    azioneLog = AZIONI_MODERAZIONE.GRUPPO_APPROVATO;
  } else if (aggiornamento.stato === "sospeso") {
    azioneLog = AZIONI_MODERAZIONE.GRUPPO_SOSPESO;
  } else if (aggiornamento.stato === "rifiutato") {
    azioneLog = AZIONI_MODERAZIONE.GRUPPO_RIFIUTATO;
  } else if (aggiornamento.stato === "in_attesa") {
    azioneLog = AZIONI_MODERAZIONE.GRUPPO_RIAPERTO;
  }

  await inserisciLogModerazione(db, {
    id_moderatore: account.id,
    tipo_entita: "gruppo",
    id_entita: idGruppo,
    azione: azioneLog,
    nota: `Campi modificati: ${campiModificati.join(", ")}`,
  }).catch((e) => console.error("Errore log moderazione modifica gruppo:", e));

  return new Response(
    JSON.stringify({ ok: true }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
};
