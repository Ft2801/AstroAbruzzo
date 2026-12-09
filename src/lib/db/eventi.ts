/*
  Funzioni di accesso D1 per l'entità evento.
*/

import type {
  Evento,
  NuovoEvento,
  AggiornamentoEvento,
  EventoConGruppo,
  StatoModerazione,
} from "@/types";

export async function inserisciEvento(
  db: D1Database,
  dati: NuovoEvento
): Promise<number> {
  const risultato = await db
    .prepare(
      `INSERT INTO eventi (
        titolo, descrizione, data_inizio, data_fine,
        luogo, categoria, id_gruppo_organizzatore, id_creatore
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      dati.titolo,
      dati.descrizione,
      dati.data_inizio,
      dati.data_fine ?? null,
      dati.luogo,
      dati.categoria,
      dati.id_gruppo_organizzatore ?? null,
      dati.id_creatore
    )
    .run();

  if (!risultato.meta.last_row_id) {
    throw new Error("Inserimento evento fallito: nessun ID generato");
  }

  return risultato.meta.last_row_id;
}

export async function trovaEventoPerId(
  db: D1Database,
  id: number
): Promise<Evento | null> {
  return db
    .prepare(`SELECT * FROM eventi WHERE id = ?`)
    .bind(id)
    .first<Evento>();
}

export async function trovaEventiApprovatiPerMese(
  db: D1Database,
  anno: number,
  mese: number
): Promise<EventoConGruppo[]> {
  // Validazione difensiva dei parametri: mese fuori range produrrebbe
  // stringhe di data non valide (es. "2026-13-01") che altererebbero
  // i confronti lessicografici delle query SQL.
  if (!Number.isInteger(anno) || anno < 1) return [];
  if (!Number.isInteger(mese) || mese < 1 || mese > 12) return [];

  // Calcola il bound di inizio mese (inclusivo) e il primo giorno del mese
  // successivo (esclusivo) per evitare errori off-by-one sui mesi che
  // terminano il 30 o il 31 (es. evento del 31 marzo verrebbe perso con
  // un bound "<= 31" se febbraio ha 28 giorni, o duplicato con "<= 31").
  const inizioMese = `${anno}-${String(mese).padStart(2, "0")}-01`;
  const meseSuccessivo = mese === 12 ? 1 : mese + 1;
  const annoSuccessivo = mese === 12 ? anno + 1 : anno;
  const fineMese = `${annoSuccessivo}-${String(meseSuccessivo).padStart(2, "0")}-01`;

  const risultato = await db
    .prepare(
      `SELECT e.*, g.nome as nome_gruppo
       FROM eventi e
       LEFT JOIN gruppi g ON e.id_gruppo_organizzatore = g.id
       WHERE e.stato_moderazione = 'approvato'
         AND (g.stato = 'approvato' OR e.id_gruppo_organizzatore IS NULL)
         AND e.data_inizio >= ?
         AND e.data_inizio < ?
       ORDER BY e.data_inizio ASC, e.id ASC`
    )
    .bind(inizioMese, fineMese)
    .all<EventoConGruppo>();

  return risultato.results;
}

export async function trovaEventiApprovatiFuturi(
  db: D1Database,
  daDataIso: string,
  limite: number = 4
): Promise<EventoConGruppo[]> {
  // Clamp difensivo: SQLite tratta LIMIT -1 come "nessun limite".
  const limiteClamp = Math.min(Math.max(Math.floor(limite) || 4, 1), 200);
  const risultato = await db
    .prepare(
      `SELECT e.*, g.nome as nome_gruppo
       FROM eventi e
       LEFT JOIN gruppi g ON e.id_gruppo_organizzatore = g.id
       WHERE e.stato_moderazione = 'approvato'
         AND (g.stato = 'approvato' OR e.id_gruppo_organizzatore IS NULL)
         AND e.data_inizio >= ?
       ORDER BY e.data_inizio ASC, e.id ASC
       LIMIT ?`
    )
    .bind(daDataIso, limiteClamp)
    .all<EventoConGruppo>();

  return risultato.results;
}

export async function trovaEventiInAttesa(
  db: D1Database,
  idGruppoFiltro?: number
): Promise<EventoConGruppo[]> {
  if (idGruppoFiltro !== undefined) {
    const risultato = await db
      .prepare(
        `SELECT e.*, g.nome as nome_gruppo
         FROM eventi e
         LEFT JOIN gruppi g ON e.id_gruppo_organizzatore = g.id
         WHERE e.stato_moderazione = 'in_attesa'
           AND e.id_gruppo_organizzatore = ?
         ORDER BY e.creato_il ASC, e.id ASC`
      )
      .bind(idGruppoFiltro)
      .all<EventoConGruppo>();

    return risultato.results;
  }

  const risultato = await db
    .prepare(
      `SELECT e.*, g.nome as nome_gruppo
       FROM eventi e
       LEFT JOIN gruppi g ON e.id_gruppo_organizzatore = g.id
       WHERE e.stato_moderazione = 'in_attesa'
       ORDER BY e.creato_il ASC, e.id ASC`
    )
    .all<EventoConGruppo>();

  return risultato.results;
}


/*
  Aggiornamento atomico dello stato di moderazione di un evento.
  La clausola WHERE include stato_moderazione = 'in_attesa' per prevenire
  race condition TOCTOU tra la lettura (check) e la scrittura (update).
  Ritorna true se una riga è stata effettivamente aggiornata,
  false se il record era già stato moderato da un altro moderatore.
*/
export async function aggiornaStatoEventoAtomico(
  db: D1Database,
  id: number,
  statoNuovo: StatoModerazione
): Promise<boolean> {
  const risultato = await db
    .prepare(
      `UPDATE eventi
       SET stato_moderazione = ?, aggiornato_il = datetime('now')
       WHERE id = ? AND stato_moderazione = 'in_attesa'`
    )
    .bind(statoNuovo, id)
    .run();
  return (risultato.meta.changes ?? 0) === 1;
}

export async function aggiornaEvento(
  db: D1Database,
  id: number,
  dati: AggiornamentoEvento
): Promise<void> {
  const campi: string[] = [];
  const valori: (string | number | null)[] = [];

  if (dati.titolo !== undefined) { campi.push("titolo = ?"); valori.push(dati.titolo); }
  if (dati.descrizione !== undefined) { campi.push("descrizione = ?"); valori.push(dati.descrizione); }
  if (dati.data_inizio !== undefined) { campi.push("data_inizio = ?"); valori.push(dati.data_inizio); }
  if (dati.data_fine !== undefined) { campi.push("data_fine = ?"); valori.push(dati.data_fine ?? null); }
  if (dati.luogo !== undefined) { campi.push("luogo = ?"); valori.push(dati.luogo); }
  if (dati.categoria !== undefined) { campi.push("categoria = ?"); valori.push(dati.categoria); }
  if (dati.id_gruppo_organizzatore !== undefined) { campi.push("id_gruppo_organizzatore = ?"); valori.push(dati.id_gruppo_organizzatore ?? null); }
  if (dati.stato_moderazione !== undefined) { campi.push("stato_moderazione = ?"); valori.push(dati.stato_moderazione); }

  if (campi.length === 0) return;

  campi.push("aggiornato_il = datetime('now')");
  valori.push(id);

  await db
    .prepare(`UPDATE eventi SET ${campi.join(", ")} WHERE id = ?`)
    .bind(...valori)
    .run();
}

export async function contaEventiPerStato(
  db: D1Database
): Promise<Record<StatoModerazione, number>> {
  const risultato = await db
    .prepare(
      `SELECT stato_moderazione, COUNT(*) as conteggio
       FROM eventi GROUP BY stato_moderazione`
    )
    .all<{ stato_moderazione: StatoModerazione; conteggio: number }>();

  const conteggi: Record<StatoModerazione, number> = {
    in_attesa: 0,
    approvato: 0,
    rifiutato: 0,
  };

  for (const riga of risultato.results) {
    conteggi[riga.stato_moderazione] = riga.conteggio;
  }

  return conteggi;
}
