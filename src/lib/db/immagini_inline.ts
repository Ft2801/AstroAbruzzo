/*
  Funzioni di accesso D1 per l'entità immagine_inline.
*/

import type { ImmagineInline, NuovaImmagineInline } from "@/types";

export async function inserisciImmagineInline(
  db: D1Database,
  dati: NuovaImmagineInline
): Promise<number> {
  const risultato = await db
    .prepare(
      `INSERT INTO immagini_inline (id_articolo, chiave_r2, didascalia)
       VALUES (?, ?, ?)`
    )
    .bind(dati.id_articolo, dati.chiave_r2, dati.didascalia ?? null)
    .run();

  if (!risultato.meta.last_row_id) {
    throw new Error("Inserimento immagine inline fallito: nessun ID generato");
  }

  return risultato.meta.last_row_id;
}

export async function trovaImmaginiPerArticolo(
  db: D1Database,
  idArticolo: number
): Promise<ImmagineInline[]> {
  const risultato = await db
    .prepare(
      `SELECT * FROM immagini_inline WHERE id_articolo = ? ORDER BY creata_il ASC, id ASC`
    )
    .bind(idArticolo)
    .all<ImmagineInline>();

  return risultato.results;
}

export async function eliminaImmagineInline(
  db: D1Database,
  id: number
): Promise<void> {
  await db
    .prepare(`DELETE FROM immagini_inline WHERE id = ?`)
    .bind(id)
    .run();
}
