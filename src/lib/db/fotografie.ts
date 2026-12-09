/*
  Funzioni di accesso D1 per l'entità fotografia.
*/

import type {
  Fotografia,
  NuovaFotografia,
  AggiornamentoFotografia,
  FotografiaConDettagli,
  StatoModerazione,
} from "@/types";

export async function inserisciFotografia(
  db: D1Database,
  dati: NuovaFotografia
): Promise<number> {
  const risultato = await db
    .prepare(
      `INSERT INTO fotografie (
        titolo, id_gruppo, id_autore, chiave_r2,
        dati_acquisizione_json, didascalia
      ) VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(
      dati.titolo,
      dati.id_gruppo,
      dati.id_autore,
      dati.chiave_r2,
      dati.dati_acquisizione_json ?? null,
      dati.didascalia ?? null
    )
    .run();

  if (!risultato.meta.last_row_id) {
    throw new Error("Inserimento fotografia fallito: nessun ID generato");
  }

  return risultato.meta.last_row_id;
}

export async function trovaFotografiaPerId(
  db: D1Database,
  id: number
): Promise<Fotografia | null> {
  return db
    .prepare(`SELECT * FROM fotografie WHERE id = ?`)
    .bind(id)
    .first<Fotografia>();
}

export async function trovaFotografieApprovate(
  db: D1Database,
  pagina: number = 1,
  perPagina: number = 24,
  idGruppoFiltro?: number
): Promise<{ fotografie: FotografiaConDettagli[]; totale: number }> {
  // Clamping difensivo dei parametri di paginazione: evita offset negativi,
  // page size spropositate e risultati non deterministici tra pagine
  // con timestamp pubblicata_il identici.
  const perPaginaClamp = Math.min(Math.max(Math.floor(perPagina) || 24, 1), 200);
  const paginaClamp = Math.max(Math.floor(pagina) || 1, 1);
  const offset = (paginaClamp - 1) * perPaginaClamp;

  let clausolaGruppo = "";
  const parametriGruppo: number[] = [];

  if (idGruppoFiltro !== undefined) {
    clausolaGruppo = "AND f.id_gruppo = ?";
    parametriGruppo.push(idGruppoFiltro);
  }

  const rigaTotale = await db
    .prepare(
      `SELECT COUNT(*) as totale FROM fotografie f
       JOIN gruppi g ON f.id_gruppo = g.id
       WHERE f.stato_moderazione = 'approvato' AND g.stato = 'approvato' ${clausolaGruppo}`
    )
    .bind(...parametriGruppo)
    .first<{ totale: number }>();

  const totale = rigaTotale?.totale ?? 0;

  const risultato = await db
    .prepare(
      `SELECT f.*,
              ac.nome as nome_autore,
              ac.cognome as cognome_autore,
              g.nome as nome_gruppo
       FROM fotografie f
       JOIN account ac ON f.id_autore = ac.id
       JOIN gruppi g ON f.id_gruppo = g.id
       WHERE f.stato_moderazione = 'approvato' AND g.stato = 'approvato' ${clausolaGruppo}
       ORDER BY f.pubblicata_il DESC, f.id DESC
       LIMIT ? OFFSET ?`
    )
    .bind(...parametriGruppo, perPaginaClamp, offset)
    .all<FotografiaConDettagli>();

  return { fotografie: risultato.results, totale };
}

export async function trovaUltimeFotografieGruppo(
  db: D1Database,
  idGruppo: number,
  limite: number = 12
): Promise<FotografiaConDettagli[]> {
  const limiteClamp = Math.min(Math.max(Math.floor(limite) || 12, 1), 200);
  const risultato = await db
    .prepare(
      `SELECT f.*,
              ac.nome as nome_autore,
              ac.cognome as cognome_autore,
              g.nome as nome_gruppo
       FROM fotografie f
       JOIN account ac ON f.id_autore = ac.id
       JOIN gruppi g ON f.id_gruppo = g.id
       WHERE f.id_gruppo = ? AND f.stato_moderazione = 'approvato'
       ORDER BY f.pubblicata_il DESC, f.id DESC
       LIMIT ?`
    )
    .bind(idGruppo, limiteClamp)
    .all<FotografiaConDettagli>();

  return risultato.results;
}

export async function aggiornaFotografia(
  db: D1Database,
  id: number,
  dati: AggiornamentoFotografia
): Promise<void> {
  const campi: string[] = [];
  const valori: (string | number | null)[] = [];

  if (dati.titolo !== undefined) { campi.push("titolo = ?"); valori.push(dati.titolo); }
  if (dati.dati_acquisizione_json !== undefined) { campi.push("dati_acquisizione_json = ?"); valori.push(dati.dati_acquisizione_json ?? null); }
  if (dati.didascalia !== undefined) { campi.push("didascalia = ?"); valori.push(dati.didascalia ?? null); }
  if (dati.stato_moderazione !== undefined) { campi.push("stato_moderazione = ?"); valori.push(dati.stato_moderazione); }
  if (dati.pubblicata_il !== undefined) { campi.push("pubblicata_il = ?"); valori.push(dati.pubblicata_il ?? null); }

  if (campi.length === 0) return;

  campi.push("aggiornato_il = datetime('now')");
  valori.push(id);

  await db
    .prepare(`UPDATE fotografie SET ${campi.join(", ")} WHERE id = ?`)
    .bind(...valori)
    .run();
}

/*
  Approvazione atomica di una fotografia.
  La clausola WHERE include stato_moderazione = 'in_attesa' per prevenire
  race condition TOCTOU tra lettura (check) e scrittura (update).
  Ritorna true se una riga è stata aggiornata, false se già moderata.
*/
export async function approvaFotografiaAtomico(
  db: D1Database,
  id: number,
  pubblicataIlIso: string
): Promise<boolean> {
  const risultato = await db
    .prepare(
      `UPDATE fotografie
       SET stato_moderazione = 'approvato', pubblicata_il = ?, aggiornato_il = datetime('now')
       WHERE id = ? AND stato_moderazione = 'in_attesa'`
    )
    .bind(pubblicataIlIso, id)
    .run();
  return (risultato.meta.changes ?? 0) === 1;
}

/*
  Rifiuto atomico di una fotografia.
  Stessa semantica di approvaFotografiaAtomico ma per lo stato 'rifiutato'.
*/
export async function rifiutaFotografiaAtomico(
  db: D1Database,
  id: number
): Promise<boolean> {
  const risultato = await db
    .prepare(
      `UPDATE fotografie
       SET stato_moderazione = 'rifiutato', aggiornato_il = datetime('now')
       WHERE id = ? AND stato_moderazione = 'in_attesa'`
    )
    .bind(id)
    .run();
  return (risultato.meta.changes ?? 0) === 1;
}

export async function contaFotografiePerStato(
  db: D1Database
): Promise<Record<StatoModerazione, number>> {
  const risultato = await db
    .prepare(
      `SELECT stato_moderazione, COUNT(*) as conteggio
       FROM fotografie GROUP BY stato_moderazione`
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

export async function trovaFotografieInAttesa(
  db: D1Database,
  idGruppoFiltro?: number
): Promise<FotografiaConDettagli[]> {
  if (idGruppoFiltro !== undefined) {
    const risultato = await db
      .prepare(
        `SELECT f.*,
                ac.nome as nome_autore,
                ac.cognome as cognome_autore,
                g.nome as nome_gruppo
         FROM fotografie f
         JOIN account ac ON f.id_autore = ac.id
         JOIN gruppi g ON f.id_gruppo = g.id
         WHERE f.stato_moderazione = 'in_attesa'
           AND f.id_gruppo = ?
         ORDER BY f.creata_il ASC, f.id ASC`
      )
      .bind(idGruppoFiltro)
      .all<FotografiaConDettagli>();

    return risultato.results;
  }

  const risultato = await db
    .prepare(
      `SELECT f.*,
              ac.nome as nome_autore,
              ac.cognome as cognome_autore,
              g.nome as nome_gruppo
       FROM fotografie f
       JOIN account ac ON f.id_autore = ac.id
       JOIN gruppi g ON f.id_gruppo = g.id
       WHERE f.stato_moderazione = 'in_attesa'
       ORDER BY f.creata_il ASC, f.id ASC`
    )
    .all<FotografiaConDettagli>();

  return risultato.results;
}
