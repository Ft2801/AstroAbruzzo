/*
  Funzioni di accesso D1 per l'entità log_moderazione.
  Il log è immutabile: nessuna funzione di eliminazione o modifica.
*/

import type { LogModerazione, NuovoLogModerazione, TipoEntitaModerata } from "@/types";

export async function inserisciLogModerazione(
  db: D1Database,
  dati: NuovoLogModerazione
): Promise<number> {
  const risultato = await db
    .prepare(
      `INSERT INTO log_moderazione (id_moderatore, tipo_entita, id_entita, azione, nota)
       VALUES (?, ?, ?, ?, ?)`
    )
    .bind(
      dati.id_moderatore,
      dati.tipo_entita,
      dati.id_entita,
      dati.azione,
      dati.nota ?? null
    )
    .run();

  if (!risultato.meta.last_row_id) {
    throw new Error("Inserimento log moderazione fallito: nessun ID generato");
  }

  return risultato.meta.last_row_id;
}

export async function trovaLogPerEntita(
  db: D1Database,
  tipoEntita: TipoEntitaModerata,
  idEntita: number
): Promise<LogModerazione[]> {
  const risultato = await db
    .prepare(
      `SELECT * FROM log_moderazione
       WHERE tipo_entita = ? AND id_entita = ?
       ORDER BY creato_il DESC, id DESC`
    )
    .bind(tipoEntita, idEntita)
    .all<LogModerazione>();

  return risultato.results;
}

export async function trovaLogPerModeratore(
  db: D1Database,
  idModeratore: number,
  limite: number = 50
): Promise<LogModerazione[]> {
  // Clamp difensivo: SQLite tratta LIMIT -1 come "nessun limite".
  const limiteClamp = Math.min(Math.max(Math.floor(limite) || 50, 1), 200);
  const risultato = await db
    .prepare(
      `SELECT * FROM log_moderazione
       WHERE id_moderatore = ?
       ORDER BY creato_il DESC, id DESC
       LIMIT ?`
    )
    .bind(idModeratore, limiteClamp)
    .all<LogModerazione>();

  return risultato.results;
}

export async function contaLogPerTipoEntita(
  db: D1Database
): Promise<Record<TipoEntitaModerata, number>> {
  const risultato = await db
    .prepare(
      `SELECT tipo_entita, COUNT(*) as conteggio
       FROM log_moderazione GROUP BY tipo_entita`
    )
    .all<{ tipo_entita: TipoEntitaModerata; conteggio: number }>();

  const conteggi: Record<TipoEntitaModerata, number> = {
    gruppo: 0,
    account: 0,
    evento: 0,
    articolo: 0,
    fotografia: 0,
  };

  for (const riga of risultato.results) {
    conteggi[riga.tipo_entita] = riga.conteggio;
  }

  return conteggi;
}
