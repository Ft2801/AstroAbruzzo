/*
  Endpoint PATCH /api/admin/account/[id]
  
  Accessibile solo a super_admin.
  Permette di aggiornare: ruolo, id_gruppo, stato.
  Non permette di modificare email o password tramite questo endpoint.
  
  Se lo stato viene cambiato a 'disattivato', tutte le sessioni
  dell'account vengono eliminate (force logout).
  
  Risposte:
  - 200: { ok: true }
  - 400: validazione fallita
  - 401/403: autenticazione/autorizzazione
  - 404: account non trovato
  - 500: errore interno
*/

import type { APIRoute } from "astro";
import type { RuoloAccount, StatoAccount } from "@/types";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";
import {
  trovaAccountPubblicoPerId,
  aggiornaAccount,
  eliminaSessioniAccount,
  trovaPerId as trovaGruppoPerId,
  inserisciLogModerazione,
} from "@/lib/db";
import { AZIONI_MODERAZIONE } from "@/types";
import { inviaEmail, templateModificaAccount } from "@/lib/email";

const RUOLI_VALIDI: RuoloAccount[] = [
  "super_admin",
  "referente_principale",
  "moderatore_gruppo",
];

const STATI_VALIDI: StatoAccount[] = ["attivo", "disattivato"];

function rispostaErrore(
  stato: number,
  messaggio: string,
  codice: string
): Response {
  return new Response(
    JSON.stringify({ errore: messaggio, codice }),
    {
      status: stato,
      headers: { "Content-Type": "application/json" },
    }
  );
}

export const PATCH: APIRoute = async ({ params, request, locals }) => {
  const accountRichiedente = ottieniAccountDaLocals(locals);
  if (!accountRichiedente) {
    return rispostaErrore(401, "Autenticazione richiesta", "NON_AUTENTICATO");
  }
  if (!haRuolo(accountRichiedente, "super_admin")) {
    return rispostaErrore(403, "Permessi insufficienti", "PERMESSI_INSUFFICIENTI");
  }

  const env = locals.runtime?.env;
  if (!env) {
    return rispostaErrore(503, "Servizio non disponibile", "RUNTIME_NON_DISPONIBILE");
  }

  const idRaw = params.id;
  const idTarget = idRaw ? parseInt(idRaw, 10) : NaN;
  if (isNaN(idTarget) || idTarget <= 0) {
    return rispostaErrore(400, "ID account non valido", "ID_NON_VALIDO");
  }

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

  // Fase 1: validazione del formato dei campi presenti nel body.
  // Questa fase non richiede il lookup dell'account target: verifica solo
  // che i valori forniti siano sintatticamente corretti (ruolo ammissibile,
  // stato ammissibile, id_gruppo numerico positivo o null).
  const aggiornamento: {
    ruolo?: RuoloAccount;
    id_gruppo?: number | null;
    stato?: StatoAccount;
  } = {};

  if ("ruolo" in dati) {
    const ruolo = dati["ruolo"];
    if (typeof ruolo !== "string" || !RUOLI_VALIDI.includes(ruolo as RuoloAccount)) {
      return rispostaErrore(400, "Ruolo non valido", "RUOLO_NON_VALIDO");
    }
    aggiornamento.ruolo = ruolo as RuoloAccount;
  }

  if ("id_gruppo" in dati) {
    const idGruppoRaw = dati["id_gruppo"];
    if (idGruppoRaw === null || idGruppoRaw === undefined) {
      aggiornamento.id_gruppo = null;
    } else {
      const idParsed = parseInt(String(idGruppoRaw), 10);
      if (isNaN(idParsed) || idParsed <= 0) {
        return rispostaErrore(400, "ID gruppo non valido", "ID_GRUPPO_NON_VALIDO");
      }
      aggiornamento.id_gruppo = idParsed;
    }
  }

  if ("stato" in dati) {
    const stato = dati["stato"];
    if (typeof stato !== "string" || !STATI_VALIDI.includes(stato as StatoAccount)) {
      return rispostaErrore(400, "Stato non valido", "STATO_NON_VALIDO");
    }
    aggiornamento.stato = stato as StatoAccount;
  }

  if (Object.keys(aggiornamento).length === 0) {
    return rispostaErrore(400, "Nessun campo da aggiornare", "NESSUN_CAMPO");
  }

  const db = env.DB as D1Database;

  // Fase 2: verifica che l'account target esista. Il lookup avviene dopo
  // la validazione del formato del body: in questo modo un body con campi
  // non validi riceve 400 anche se l'account non esiste, mantenendo la
  // semantica di validazione coerente con le aspettative del client.
  const accountTarget = await trovaAccountPubblicoPerId(db, idTarget);
  if (!accountTarget) {
    return rispostaErrore(404, "Account non trovato", "NON_TROVATO");
  }

  // Fase 3: confronto tra i valori forniti e lo stato corrente dell'account
  // per generare i messaggi di modifica da comunicare all'utente via email
  // e da registrare nel log di moderazione.
  const messaggiModifica: string[] = [];

  if (aggiornamento.ruolo !== undefined && aggiornamento.ruolo !== accountTarget.ruolo) {
    messaggiModifica.push(`ruolo cambiato in ${aggiornamento.ruolo.replace(/_/g, " ")}`);
  }

  if (aggiornamento.id_gruppo !== undefined && aggiornamento.id_gruppo !== (accountTarget.id_gruppo ?? null)) {
    messaggiModifica.push(
      aggiornamento.id_gruppo === null
        ? "gruppo associato rimosso"
        : `gruppo associato cambiato`
    );
  }

  if (aggiornamento.stato !== undefined && aggiornamento.stato !== accountTarget.stato) {
    messaggiModifica.push(aggiornamento.stato === "disattivato" ? "account disattivato" : "account riattivato");
  }

  // Coerenza ruolo-gruppo: se il ruolo viene modificato, verifichiamo che
  // la combinazione ruolo/id_gruppo sia ammissibile. I super_admin non
  // possono avere un gruppo associato; moderatori e referenti devono
  // avere un gruppo.
  const ruoloCambiato = aggiornamento.ruolo !== undefined;
  const ruoloEffettivo = aggiornamento.ruolo ?? accountTarget.ruolo;

  if (ruoloCambiato) {
    if (ruoloEffettivo === "super_admin") {
      if (aggiornamento.id_gruppo !== undefined && aggiornamento.id_gruppo !== null) {
        return rispostaErrore(
          400,
          "Un super_admin non può essere associato a un gruppo",
          "GRUPPO_NON_COMPATIBILE"
        );
      }
      // Forza id_gruppo a null per i super_admin quando non specificato.
      if (aggiornamento.id_gruppo === undefined) {
        aggiornamento.id_gruppo = null;
      }
    } else if (ruoloEffettivo === "moderatore_gruppo" || ruoloEffettivo === "referente_principale") {
      const idGruppoEffettivo =
        aggiornamento.id_gruppo !== undefined
          ? aggiornamento.id_gruppo
          : accountTarget.id_gruppo ?? null;
      if (idGruppoEffettivo === null || idGruppoEffettivo === undefined) {
        return rispostaErrore(
          400,
          "Il ruolo selezionato richiede un gruppo associato",
          "GRUPPO_RICHIESTO"
        );
      }
    }
  } else if (aggiornamento.id_gruppo !== undefined) {
    // Cambio solo id_gruppo senza cambio ruolo: verifico la coerenza
    // con il ruolo esistente dell'account.
    if (
      accountTarget.ruolo === "moderatore_gruppo" ||
      accountTarget.ruolo === "referente_principale"
    ) {
      if (aggiornamento.id_gruppo === null) {
        return rispostaErrore(
          400,
          "Il ruolo attuale richiede un gruppo associato",
          "GRUPPO_RICHIESTO"
        );
      }
    } else if (accountTarget.ruolo === "super_admin" && aggiornamento.id_gruppo !== null) {
      return rispostaErrore(
        400,
        "Un super_admin non può essere associato a un gruppo",
        "GRUPPO_NON_COMPATIBILE"
      );
    }
  }

  // Protezione: un super_admin non può disattivare o declassare sé stesso.
  // Permettere il self-downgrade lascerebbe il sistema senza un amministratore
  // operativo se l'admin si sbaglia; il caso di un super_admin che vuole
  // passare il testimone è gestito promuovendo prima un altro account.
  if (
    idTarget === accountRichiedente.id &&
    (aggiornamento.stato === "disattivato" ||
      (aggiornamento.ruolo !== undefined && aggiornamento.ruolo !== "super_admin"))
  ) {
    return rispostaErrore(
      400,
      "Non puoi disattivare o declassare il tuo stesso account super_admin",
      "AUTOMODIFICA_NON_PERMESSA"
    );
  }

  // Protezione: non è possibile disattivare o declassare l'ultimo
  // super_admin attivo, altrimenti il sistema resterebbe senza un
  // amministratore con privilegi massimi.
  // Il blocco copre tre scenari: disattivazione (stato -> disattivato),
  // cambio ruolo (ruolo -> non super_admin) e rimozione del ruolo
  // super_admin quando l'account target è super_admin.
  const downgradeSuperAdmin =
    accountTarget.ruolo === "super_admin" &&
    (aggiornamento.stato === "disattivato" ||
      (aggiornamento.ruolo !== undefined && aggiornamento.ruolo !== "super_admin"));

  // Verifica gruppo se specificato (va fatto prima dell'UPDATE atomico
  // per evitare di applicare il downgrade se il gruppo non è valido).
  if (aggiornamento.id_gruppo !== undefined && aggiornamento.id_gruppo !== null) {
    const gruppo = await trovaGruppoPerId(db, aggiornamento.id_gruppo);
    if (!gruppo) {
      return rispostaErrore(400, "Gruppo non trovato", "GRUPPO_NON_TROVATO");
    }
    if (gruppo.stato !== "approvato") {
      return rispostaErrore(
        400,
        "Non è possibile assegnare un account a un gruppo non approvato",
        "GRUPPO_NON_APPROVATO"
      );
    }
  }

  if (downgradeSuperAdmin) {
    // Protezione atomica contro la race condition TOCTOU: l'UPDATE condizionale
    // verifica al momento stesso dell'esecuzione che esista almeno un altro
    // super_admin attivo. Se due richieste concorrenti tentano di declassare
    // gli unici due super_admin, una delle due vedrà meta.changes === 0 perché
    // nel frattempo l'altra avrà già modificato l'altro account.
    const condizioniDowngrade: string[] = [];
    const parametriDowngrade: (string | number | null)[] = [];

    if (aggiornamento.stato === "disattivato") {
      condizioniDowngrade.push("stato = ?");
      parametriDowngrade.push("disattivato");
    }
    if (aggiornamento.ruolo !== undefined && aggiornamento.ruolo !== "super_admin") {
      condizioniDowngrade.push("ruolo = ?");
      parametriDowngrade.push(aggiornamento.ruolo);
    }
    if (aggiornamento.id_gruppo !== undefined) {
      condizioniDowngrade.push("id_gruppo = ?");
      parametriDowngrade.push(aggiornamento.id_gruppo);
    }

    parametriDowngrade.push(idTarget);
    parametriDowngrade.push(idTarget);

    const verificaAtomica = await db
      .prepare(
        `UPDATE account
         SET ${condizioniDowngrade.join(", ")}, aggiornato_il = datetime('now')
         WHERE id = ?
           AND EXISTS (
             SELECT 1 FROM account
             WHERE ruolo = 'super_admin' AND stato = 'attivo' AND id != ?
           )`
      )
      .bind(...parametriDowngrade)
      .run();

    if ((verificaAtomica.meta.changes ?? 0) === 0) {
      return rispostaErrore(
        400,
        "Non puoi disattivare o declassare l'ultimo super_admin attivo",
        "ULTIMO_SUPER_ADMIN"
      );
    }

    // L'aggiornamento atomico è già stato applicato: saltiamo la
    // successiva chiamata generica ad aggiornaAccount per evitare un
    // secondo UPDATE non atomico sugli stessi campi.
    Object.defineProperty(aggiornamento, "_giaApplicato", { value: true, enumerable: false });
  }

  // Applica aggiornamento. Se l'UPDATE atomico del blocco ULTIMO_SUPER_ADMIN
  // è già stato eseguito (caso downgradeSuperAdmin), saltiamo il secondo
  // UPDATE per evitare una scrittura non atomica ridondante.
  const giaApplicato = (aggiornamento as unknown as { _giaApplicato?: boolean })._giaApplicato === true;
  if (!giaApplicato) {
    try {
      await aggiornaAccount(db, idTarget, aggiornamento);
    } catch (errore) {
      console.error("Errore aggiornamento account:", errore);
      return rispostaErrore(500, "Errore durante l'aggiornamento", "ERRORE_DATABASE");
    }
  }

  // Se l'account viene disattivato: elimina tutte le sue sessioni (force logout)
  if (aggiornamento.stato === "disattivato") {
    await eliminaSessioniAccount(db, idTarget).catch((errore) => {
      console.error("Errore eliminazione sessioni account disattivato:", errore);
    });

    // Inserisci log moderazione
    await inserisciLogModerazione(db, {
      id_moderatore: accountRichiedente.id,
      tipo_entita: "account",
      id_entita: idTarget,
      azione: AZIONI_MODERAZIONE.ACCOUNT_DISATTIVATO,
    }).catch((errore) => {
      console.error("Errore inserimento log moderazione:", errore);
    });
  }

  if (aggiornamento.stato === "attivo" && accountTarget.stato === "disattivato") {
    await inserisciLogModerazione(db, {
      id_moderatore: accountRichiedente.id,
      tipo_entita: "account",
      id_entita: idTarget,
      azione: AZIONI_MODERAZIONE.ACCOUNT_RIATTIVATO,
    }).catch((errore) => {
      console.error("Errore inserimento log moderazione:", errore);
    });
  }

  // Audit log per cambiamenti di ruolo o id_gruppo. Questo blocco copre
  // sia il caso in cui SOLO ruolo/id_gruppo vengono modificati (stato ===
  // undefined), sia il caso in cui stato e ruolo/id_gruppo vengono modificati
  // insieme: in quest'ultimo caso, oltre al log specifico di stato sopra,
  // registriamo anche il log ACCOUNT_MODIFICATO con i dettagli di ruolo e
  // gruppo per tracciare completamente l'operazione di moderazione.
  if (
    (aggiornamento.ruolo !== undefined || aggiornamento.id_gruppo !== undefined) &&
    aggiornamento.stato === undefined
  ) {
    await inserisciLogModerazione(db, {
      id_moderatore: accountRichiedente.id,
      tipo_entita: "account",
      id_entita: idTarget,
      azione: AZIONI_MODERAZIONE.ACCOUNT_MODIFICATO,
      nota: messaggiModifica.join(", ") || "modifica ruolo/gruppo",
    }).catch((errore) => {
      console.error("Errore inserimento log moderazione:", errore);
    });
  }

  // Notifica email all'utente modificato (fire-and-forget).
  // Usiamo accountTarget.email (già disponibile) invece di rifare una query.
  if (messaggiModifica.length > 0) {
    const templateEmail = templateModificaAccount({
      nome: accountTarget.nome,
      cognome: accountTarget.cognome,
      modifica: messaggiModifica.join(", "),
    }, env.SITO_DOMINIO);
    inviaEmail(env, {
      destinatario: accountTarget.email,
      oggetto: templateEmail.oggetto,
      corpo: templateEmail.corpo,
      corpoTesto: templateEmail.corpoTesto,
    }).catch((errore) => {
      console.error("Errore invio email modifica account:", errore);
    });
  }

  return new Response(
    JSON.stringify({ ok: true }),
    {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }
  );
};
