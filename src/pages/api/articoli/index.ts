/*
  Endpoint POST /api/articoli

  Crea un nuovo articolo con stato 'in_attesa'.
  Dopo la creazione, estrae le chiavi R2 dai segnaposto del corpo
  e le registra nella tabella immagini_inline.

  Nota architetturale: le immagini inline vengono registrate dopo la
  creazione dell'articolo perché la tabella immagini_inline richiede
  id_articolo NOT NULL. Durante la composizione, le chiavi R2 esistono
  solo come segnaposto nel testo del corpo.
*/

import type { APIRoute } from "astro";
import { ottieniAccountDaLocals, haRuolo } from "@/lib/auth";
import {
  inserisciArticolo,
  inserisciImmagineInline,
  verificaOwnershipChiave,
} from "@/lib/db";
import { estraiChiaviR2DalCorpo, validaChiaviInline } from "@/lib/articoli/rendering";
import { inviaEmail, templateArticoloInAttesa } from "@/lib/email";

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

export const POST: APIRoute = async ({ request, locals }) => {
  const account = ottieniAccountDaLocals(locals);
  if (!account) {
    return rispostaErrore(401, "Autenticazione richiesta", "NON_AUTENTICATO");
  }

  const env = locals.runtime?.env;
  if (!env) {
    return rispostaErrore(503, "Servizio non disponibile", "RUNTIME_NON_DISPONIBILE");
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
  const erroriCampi: Record<string, string> = {};

  const titolo = typeof dati["titolo"] === "string" ? dati["titolo"].trim() : "";
  const corpoArticolo = typeof dati["corpo"] === "string" ? dati["corpo"].trim() : "";

  if (!titolo) erroriCampi["titolo"] = "Il titolo è obbligatorio";
  else if (titolo.length > 200) erroriCampi["titolo"] = "Il titolo supera la lunghezza massima di 200 caratteri";
  if (!corpoArticolo) erroriCampi["corpo"] = "Il corpo è obbligatorio";
  else if (corpoArticolo.length > 100_000) erroriCampi["corpo"] = "Il corpo supera la lunghezza massima di 100000 caratteri";

  // Gruppo: obbligatorio
  let idGruppo: number | null = null;
  if (dati["id_gruppo"] !== undefined && dati["id_gruppo"] !== null) {
    const idParsed = parseInt(String(dati["id_gruppo"]), 10);
    if (!isNaN(idParsed) && idParsed > 0) {
      if (!haRuolo(account, "super_admin") && account.id_gruppo !== idParsed) {
        erroriCampi["id_gruppo"] = "Non puoi pubblicare per questo gruppo";
      } else {
        idGruppo = idParsed;
      }
    }
  } else if (!haRuolo(account, "super_admin") && account.id_gruppo) {
    idGruppo = account.id_gruppo;
  }

  if (!idGruppo) {
    erroriCampi["id_gruppo"] = "Seleziona un gruppo";
  }

  // Validazione chiavi R2 inline: previene segnaposto con URL http/https/data/javascript
  if (corpoArticolo) {
    const risultatoValidazione = validaChiaviInline(corpoArticolo);
    if (!risultatoValidazione.ok) {
      erroriCampi["corpo"] = `Chiave immagine inline non valida: ${risultatoValidazione.chiaveInvalida}`;
    }
  }

  if (Object.keys(erroriCampi).length > 0) {
    return rispostaErrore(400, "Alcuni campi non sono validi", "VALIDAZIONE_FALLITA", erroriCampi);
  }

  const db = env.DB as D1Database;

  // Estrai le chiavi R2 dal corpo ed esegui la verifica ownership PRIMA
  // di inserire l'articolo: in caso di chiave non posseduta l'articolo
  // non viene creato, evitando record orfani con immagini non registrate.
  // Limite difensivo sul numero di immagini inline: il corpo e limitato a
  // 100000 caratteri ma un utente malevolo potrebbe inserire migliaia di
  // segnaposto minimi, generando altrettante query in sequenza. Sopra le
  // 50 immagini richiediamo un corpo più sintetico.
  const immaginiInline = estraiChiaviR2DalCorpo(corpoArticolo);
  const LIMITE_IMMAGINI_INLINE = 50;

  if (immaginiInline.length > LIMITE_IMMAGINI_INLINE) {
    return rispostaErrore(
      400,
      `Il corpo contiene troppe immagini inline (massimo ${LIMITE_IMMAGINI_INLINE}).`,
      "TROPPE_IMMAGINI_INLINE"
    );
  }

  if (immaginiInline.length > 0) {
    // Verifica ownership di tutte le chiavi in un unico passaggio per evitare
    // ulteriori query quando le chiavi sono ripetute.
    const chiaviVerificate = new Set<string>();
    for (const { chiaveR2 } of immaginiInline) {
      if (chiaviVerificate.has(chiaveR2)) continue;
      chiaviVerificate.add(chiaveR2);
      const possiede = await verificaOwnershipChiave(db, chiaveR2, account.id, "immagine_inline");
      if (!possiede) {
        return rispostaErrore(
          403,
          `Non sei il proprietario dell'immagine inline: ${chiaveR2}`,
          "OWNERSHIP_IMMAGINE_INLINE"
        );
      }
    }
  }

  // Crea l'articolo
  let idArticolo: number;
  try {
    idArticolo = await inserisciArticolo(db, {
      titolo,
      corpo: corpoArticolo,
      id_gruppo: idGruppo!,
      id_autore: account.id,
    });
  } catch (errore) {
    const msg = String(errore instanceof Error ? errore.message : errore);
    if (/FOREIGN KEY constraint failed/i.test(msg)) {
      return rispostaErrore(404, "Gruppo non trovato", "GRUPPO_NON_TROVATO");
    }
    console.error("Errore inserimento articolo:", errore);
    return rispostaErrore(500, "Errore durante il salvataggio", "ERRORE_DATABASE");
  }

  // Registra le immagini inline nel DB (best-effort con gestione UNIQUE)
  if (immaginiInline.length > 0) {
    const chiaviUniche = new Set<string>();
    const registrazioniImmagini = immaginiInline
      .filter(({ chiaveR2 }) => {
        if (chiaviUniche.has(chiaveR2)) return false;
        chiaviUniche.add(chiaveR2);
        return true;
      })
      .map(({ chiaveR2, didascalia }) =>
        inserisciImmagineInline(db, {
          id_articolo: idArticolo,
          chiave_r2: chiaveR2,
          didascalia,
        }).catch((errore) => {
          const msg = String(errore instanceof Error ? errore.message : errore);
          if (msg.includes("UNIQUE") || msg.includes("constraint") || msg.includes("2067")) {
            // La chiave è già registrata per un altro articolo: non bloccare,
            // l'immagine sarà comunque visibile pubblicamente perché la query
            // di visibilità in media/[...chiave].ts verifica l'esistenza in
            // immagini_inline con JOIN su articoli approvati.
          } else {
            console.error(
              `Errore registrazione immagine inline ${chiaveR2}:`,
              errore
            );
          }
        })
      );

    await Promise.allSettled(registrazioniImmagini);
  }

  // Notifica email al super_admin (fire-and-forget)
  const nomeAutore = `${account.nome} ${account.cognome}`;
  const templateEmail = templateArticoloInAttesa({ titolo, nomeAutore }, env.SITO_DOMINIO);

  inviaEmail(env, {
    destinatario: env.SUPER_ADMIN_EMAIL,
    oggetto: templateEmail.oggetto,
    corpo: templateEmail.corpo,
    corpoTesto: templateEmail.corpoTesto,
  }).catch((e) => console.error("Errore email notifica articolo:", e));

  return new Response(
    JSON.stringify({
      ok: true,
      id: idArticolo,
      messaggio: "Articolo inviato. Sarà visibile dopo l'approvazione.",
    }),
    {
      status: 201,
      headers: { "Content-Type": "application/json" },
    }
  );
};
