/*
  Funzioni di accesso D1 per l'entità articolo.
*/

import type {
  Articolo,
  NuovoArticolo,
  AggiornamentoArticolo,
  ArticoloConDettagli,
  StatoModerazione,
} from "@/types";

export async function inserisciArticolo(
  db: D1Database,
  dati: NuovoArticolo
): Promise<number> {
  const risultato = await db
    .prepare(
      `INSERT INTO articoli (titolo, corpo, id_gruppo, id_autore)
       VALUES (?, ?, ?, ?)`
    )
    .bind(dati.titolo, dati.corpo, dati.id_gruppo, dati.id_autore)
    .run();

  if (!risultato.meta.last_row_id) {
    throw new Error("Inserimento articolo fallito: nessun ID generato");
  }

  return risultato.meta.last_row_id;
}

export async function trovaArticoloPerId(
  db: D1Database,
  id: number
): Promise<Articolo | null> {
  return db
    .prepare(`SELECT * FROM articoli WHERE id = ?`)
    .bind(id)
    .first<Articolo>();
}

export async function trovaArticoliApprovati(
  db: D1Database,
  pagina: number = 1,
  perPagina: number = 10,
  idGruppoFiltro?: number
): Promise<{ articoli: ArticoloConDettagli[]; totale: number }> {
  // Clamping difensivo dei parametri di paginazione per evitare offset
  // negativi o page size spropositate che causerebbero query lente o
  // risultati non deterministici. Il pattern è lo stesso usato in
  // trovaTuttiGliAccount per coerenza tra le entità.
  const perPaginaClamp = Math.min(Math.max(Math.floor(perPagina) || 10, 1), 200);
  const paginaClamp = Math.max(Math.floor(pagina) || 1, 1);
  const offset = (paginaClamp - 1) * perPaginaClamp;

  let clausolaGruppo = "";
  const parametriGruppo: number[] = [];

  if (idGruppoFiltro !== undefined) {
    clausolaGruppo = "AND a.id_gruppo = ?";
    parametriGruppo.push(idGruppoFiltro);
  }

  const rigaTotale = await db
    .prepare(
      `SELECT COUNT(*) as totale FROM articoli a
       JOIN gruppi g ON a.id_gruppo = g.id
       WHERE a.stato_moderazione = 'approvato' AND g.stato = 'approvato' ${clausolaGruppo}`
    )
    .bind(...parametriGruppo)
    .first<{ totale: number }>();

  const totale = rigaTotale?.totale ?? 0;

  const risultato = await db
    .prepare(
      `SELECT a.*,
              ac.nome as nome_autore,
              ac.cognome as cognome_autore,
              g.nome as nome_gruppo
       FROM articoli a
       JOIN account ac ON a.id_autore = ac.id
       JOIN gruppi g ON a.id_gruppo = g.id
       WHERE a.stato_moderazione = 'approvato' AND g.stato = 'approvato' ${clausolaGruppo}
       ORDER BY a.pubblicato_il DESC, a.id DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...parametriGruppo, perPaginaClamp, offset)
    .all<ArticoloConDettagli>();

  return { articoli: risultato.results, totale };
}

export async function trovaUltimiArticoliGruppo(
  db: D1Database,
  idGruppo: number,
  limite: number = 10
): Promise<ArticoloConDettagli[]> {
  // Clamp difensivo: SQLite tratta LIMIT -1 come "nessun limite", il che
  // potrebbe restituire l'intera tabella. Forziamo il valore nell'intervallo [1, 200].
  const limiteClamp = Math.min(Math.max(Math.floor(limite) || 10, 1), 200);
  const risultato = await db
    .prepare(
      `SELECT a.*,
              ac.nome as nome_autore,
              ac.cognome as cognome_autore,
              g.nome as nome_gruppo
       FROM articoli a
       JOIN account ac ON a.id_autore = ac.id
       JOIN gruppi g ON a.id_gruppo = g.id
       WHERE a.id_gruppo = ? AND a.stato_moderazione = 'approvato'
       ORDER BY a.pubblicato_il DESC, a.id DESC
       LIMIT ?`
    )
    .bind(idGruppo, limiteClamp)
    .all<ArticoloConDettagli>();

  return risultato.results;
}

export async function aggiornaArticolo(
  db: D1Database,
  id: number,
  dati: AggiornamentoArticolo
): Promise<void> {
  const campi: string[] = [];
  const valori: (string | number | null)[] = [];

  if (dati.titolo !== undefined) { campi.push("titolo = ?"); valori.push(dati.titolo); }
  if (dati.corpo !== undefined) { campi.push("corpo = ?"); valori.push(dati.corpo); }
  if (dati.stato_moderazione !== undefined) { campi.push("stato_moderazione = ?"); valori.push(dati.stato_moderazione); }
  if (dati.pubblicato_il !== undefined) { campi.push("pubblicato_il = ?"); valori.push(dati.pubblicato_il ?? null); }

  if (campi.length === 0) return;

  campi.push("aggiornato_il = datetime('now')");
  valori.push(id);

  await db
    .prepare(`UPDATE articoli SET ${campi.join(", ")} WHERE id = ?`)
    .bind(...valori)
    .run();
}

/*
  Approvazione atomica di un articolo.
  La clausola WHERE include stato_moderazione = 'in_attesa' per prevenire
  race condition TOCTOU tra lettura (check) e scrittura (update).
  Ritorna true se una riga è stata aggiornata, false se già moderato.
*/
export async function approvaArticoloAtomico(
  db: D1Database,
  id: number,
  pubblicatoIlIso: string
): Promise<boolean> {
  const risultato = await db
    .prepare(
      `UPDATE articoli
       SET stato_moderazione = 'approvato', pubblicato_il = ?, aggiornato_il = datetime('now')
       WHERE id = ? AND stato_moderazione = 'in_attesa'`
    )
    .bind(pubblicatoIlIso, id)
    .run();
  return (risultato.meta.changes ?? 0) === 1;
}

/*
  Rifiuto atomico di un articolo.
  Stessa semantica di approvaArticoloAtomico ma per lo stato 'rifiutato'.
*/
export async function rifiutaArticoloAtomico(
  db: D1Database,
  id: number
): Promise<boolean> {
  const risultato = await db
    .prepare(
      `UPDATE articoli
       SET stato_moderazione = 'rifiutato', aggiornato_il = datetime('now')
       WHERE id = ? AND stato_moderazione = 'in_attesa'`
    )
    .bind(id)
    .run();
  return (risultato.meta.changes ?? 0) === 1;
}

export async function contaArticoliPerStato(
  db: D1Database
): Promise<Record<StatoModerazione, number>> {
  const risultato = await db
    .prepare(
      `SELECT stato_moderazione, COUNT(*) as conteggio
       FROM articoli GROUP BY stato_moderazione`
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
