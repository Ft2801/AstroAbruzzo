/*
  Funzioni di accesso D1 per l'entità sessione.
*/

import type { Sessione, NuovaSessione } from "@/types";

/*
  Inserisce una nuova sessione.
*/
export async function inserisciSessione(
  db: D1Database,
  dati: NuovaSessione
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO sessioni (id, id_account, scade_il) VALUES (?, ?, ?)`
    )
    .bind(dati.id, dati.id_account, dati.scade_il)
    .run();
}

/*
  Recupera una sessione per ID.
  Restituisce null se non trovata o scaduta.
*/
export async function trovaSessioneValida(
  db: D1Database,
  id: string
): Promise<Sessione | null> {
  return db
    .prepare(
      `SELECT * FROM sessioni
       WHERE id = ? AND scade_il > datetime('now')`
    )
    .bind(id)
    .first<Sessione>();
}

/*
  Elimina una sessione per ID.
  Usato al logout.
  Restituisce il numero di righe eliminate (0 se la sessione non esisteva).
*/
export async function eliminaSessione(
  db: D1Database,
  id: string
): Promise<number> {
  const risultato = await db
    .prepare(`DELETE FROM sessioni WHERE id = ?`)
    .bind(id)
    .run();

  return risultato.meta.changes ?? 0;
}

/*
  Elimina tutte le sessioni scadute.
  Chiamato dal cron job /api/cron/pulizia-sessioni.
  Restituisce il numero di righe eliminate.
*/
export async function eliminaSessioniScadute(
  db: D1Database
): Promise<number> {
  const risultato = await db
    .prepare(`DELETE FROM sessioni WHERE scade_il <= datetime('now')`)
    .run();

  return risultato.meta.changes ?? 0;
}

/*
  Elimina tutte le sessioni di un account.
  Usato quando un account viene disattivato.
*/
export async function eliminaSessioniAccount(
  db: D1Database,
  idAccount: number
): Promise<void> {
  await db
    .prepare(`DELETE FROM sessioni WHERE id_account = ?`)
    .bind(idAccount)
    .run();
}

/*
  Conta le sessioni attive (non scadute).
  Usato nella verifica dello schema.
*/
export async function contaSessioniAttive(db: D1Database): Promise<number> {
  const riga = await db
    .prepare(
      `SELECT COUNT(*) as conteggio FROM sessioni WHERE scade_il > datetime('now')`
    )
    .first<{ conteggio: number }>();

  return riga?.conteggio ?? 0;
}
