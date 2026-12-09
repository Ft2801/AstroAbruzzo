/*
  Funzioni di accesso D1 per l'entità gruppo.
  Tutte le query usano parametri bindati: zero interpolazione di stringhe.
*/

import type {
  Gruppo,
  NuovoGruppo,
  AggiornamentoGruppo,
  StatoGruppo,
  TipoGruppo,
} from "@/types";

/*
  Inserisce un nuovo gruppo con stato 'in_attesa'.
  Restituisce l'ID generato.
*/
export async function inserisciGruppo(
  db: D1Database,
  dati: NuovoGruppo
): Promise<number> {
  const risultato = await db
    .prepare(
      `INSERT INTO gruppi (
        nome, tipo, anno_fondazione, comune, provincia,
        indirizzo, sito_web, email, telefono,
        social_json, descrizione, logo_chiave_r2
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
    )
    .bind(
      dati.nome,
      dati.tipo,
      dati.anno_fondazione ?? null,
      dati.comune,
      dati.provincia,
      dati.indirizzo ?? null,
      dati.sito_web ?? null,
      dati.email,
      dati.telefono ?? null,
      dati.social_json ?? null,
      dati.descrizione ?? null,
      dati.logo_chiave_r2 ?? null
    )
    .run();

  if (!risultato.meta.last_row_id) {
    throw new Error("Inserimento gruppo fallito: nessun ID generato");
  }

  return risultato.meta.last_row_id;
}

/*
  Recupera un gruppo per ID.
  Restituisce null se non trovato.
*/
export async function trovaPerId(
  db: D1Database,
  id: number
): Promise<Gruppo | null> {
  return db
    .prepare(`SELECT * FROM gruppi WHERE id = ?`)
    .bind(id)
    .first<Gruppo>();
}

/*
  Recupera tutti i gruppi approvati.
  Filtrabili per provincia e tipo.
*/
export async function trovaGruppiApprovati(
  db: D1Database,
  filtri?: {
    provincia?: string;
    tipo?: TipoGruppo;
  }
): Promise<Gruppo[]> {
  const condizioni: string[] = ["stato = 'approvato'"];
  const parametri: (string | number | null)[] = [];

  if (filtri?.provincia) {
    condizioni.push("provincia = ?");
    parametri.push(filtri.provincia);
  }

  if (filtri?.tipo) {
    condizioni.push("tipo = ?");
    parametri.push(filtri.tipo);
  }

  const clausolaWhere = condizioni.join(" AND ");
  const query = `SELECT * FROM gruppi WHERE ${clausolaWhere} ORDER BY nome ASC, id ASC`;

  const risultato = await db
    .prepare(query)
    .bind(...parametri)
    .all<Gruppo>();

  return risultato.results;
}

/*
  Recupera i gruppi filtrati per stato.
  Usato nelle pagine di amministrazione.
*/
export async function trovaGruppiPerStato(
  db: D1Database,
  stato: StatoGruppo
): Promise<Gruppo[]> {
  const risultato = await db
    .prepare(
      `SELECT * FROM gruppi WHERE stato = ? ORDER BY data_iscrizione DESC, id DESC`
    )
    .bind(stato)
    .all<Gruppo>();

  return risultato.results;
}

/*
  Aggiorna un gruppo esistente.
  Aggiorna sempre il campo aggiornato_il.
*/
export async function aggiornaGruppo(
  db: D1Database,
  id: number,
  dati: AggiornamentoGruppo
): Promise<void> {
  const campi: string[] = [];
  const valori: (string | number | null)[] = [];

  if (dati.nome !== undefined) {
    campi.push("nome = ?");
    valori.push(dati.nome);
  }
  if (dati.tipo !== undefined) {
    campi.push("tipo = ?");
    valori.push(dati.tipo);
  }
  if (dati.anno_fondazione !== undefined) {
    campi.push("anno_fondazione = ?");
    valori.push(dati.anno_fondazione ?? null);
  }
  if (dati.comune !== undefined) {
    campi.push("comune = ?");
    valori.push(dati.comune);
  }
  if (dati.provincia !== undefined) {
    campi.push("provincia = ?");
    valori.push(dati.provincia);
  }
  if (dati.indirizzo !== undefined) {
    campi.push("indirizzo = ?");
    valori.push(dati.indirizzo ?? null);
  }
  if (dati.sito_web !== undefined) {
    campi.push("sito_web = ?");
    valori.push(dati.sito_web ?? null);
  }
  if (dati.email !== undefined) {
    campi.push("email = ?");
    valori.push(dati.email);
  }
  if (dati.telefono !== undefined) {
    campi.push("telefono = ?");
    valori.push(dati.telefono ?? null);
  }
  if (dati.social_json !== undefined) {
    campi.push("social_json = ?");
    valori.push(dati.social_json ?? null);
  }
  if (dati.descrizione !== undefined) {
    campi.push("descrizione = ?");
    valori.push(dati.descrizione ?? null);
  }
  if (dati.logo_chiave_r2 !== undefined) {
    campi.push("logo_chiave_r2 = ?");
    valori.push(dati.logo_chiave_r2 ?? null);
  }
  if (dati.stato !== undefined) {
    campi.push("stato = ?");
    valori.push(dati.stato);
  }

  if (campi.length === 0) return;

  campi.push("aggiornato_il = datetime('now')");
  valori.push(id);

  await db
    .prepare(
      `UPDATE gruppi SET ${campi.join(", ")} WHERE id = ?`
    )
    .bind(...valori)
    .run();
}

/*
  Approvazione atomica di un gruppo.
  La clausola WHERE include stato = 'in_attesa' per prevenire
  race condition TOCTOU tra lettura (check) e scrittura (update).
  I gruppi usano il campo `stato` (non `stato_moderazione`).
  Ritorna true se una riga è stata aggiornata, false se già moderato.
*/
export async function approvaGruppoAtomico(
  db: D1Database,
  id: number
): Promise<boolean> {
  const risultato = await db
    .prepare(
      `UPDATE gruppi
       SET stato = 'approvato', aggiornato_il = datetime('now')
       WHERE id = ? AND stato = 'in_attesa'`
    )
    .bind(id)
    .run();
  return (risultato.meta.changes ?? 0) === 1;
}

/*
  Rifiuto atomico di un gruppo.
  Stessa semantica di approvaGruppoAtomico ma per lo stato 'rifiutato'.
*/
export async function rifiutaGruppoAtomico(
  db: D1Database,
  id: number
): Promise<boolean> {
  const risultato = await db
    .prepare(
      `UPDATE gruppi
       SET stato = 'rifiutato', aggiornato_il = datetime('now')
       WHERE id = ? AND stato = 'in_attesa'`
    )
    .bind(id)
    .run();
  return (risultato.meta.changes ?? 0) === 1;
}

/*
  Conta il numero totale di gruppi per stato.
  Usato nella homepage per la verifica dello schema.
*/
export async function contaGruppiPerStato(
  db: D1Database
): Promise<Record<StatoGruppo, number>> {
  const risultato = await db
    .prepare(
      `SELECT stato, COUNT(*) as conteggio FROM gruppi GROUP BY stato`
    )
    .all<{ stato: StatoGruppo; conteggio: number }>();

  const conteggi: Record<StatoGruppo, number> = {
    in_attesa: 0,
    approvato: 0,
    sospeso: 0,
    rifiutato: 0,
  };

  for (const riga of risultato.results) {
    conteggi[riga.stato] = riga.conteggio;
  }

  return conteggi;
}
