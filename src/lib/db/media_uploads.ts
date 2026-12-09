/*
  Funzioni di accesso D1 per la tabella media_uploads.
  Traccia ownership degli oggetti R2: un utente può referenziare solo
  chiavi R2 che ha caricato lui stesso. Per gli upload anonimi del logo
  gruppo (iscrizione pubblica), id_uploader è NULL e il tracciamento si
  limita alla categoria e alla chiave.
*/

import type { CategoriaMediaR2, MediaUpload } from "@/types";

export type { MediaUpload };

/*
  Registra un upload: associa la chiave R2 all'account che l'ha caricata.
  Chiamato dall'endpoint /api/media/upload dopo il salvataggio su R2.
  id_uploader può essere null per gli upload anonimi (logo gruppo).
*/
export async function registraUploadMedia(
  db: D1Database,
  dati: { chiave_r2: string; id_uploader: number | null; categoria: CategoriaMediaR2 }
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO media_uploads (chiave_r2, id_uploader, categoria)
       VALUES (?, ?, ?)`
    )
    .bind(dati.chiave_r2, dati.id_uploader, dati.categoria)
    .run();
}

/*
  Verifica che una chiave R2 appartenga all'uploader specificato.
  Ritorna true se la chiave esiste in media_uploads con id_uploader = idUploader
  e categoria = categoriaAttesa. False altrimenti.
*/
export async function verificaOwnershipChiave(
  db: D1Database,
  chiaveR2: string,
  idUploader: number,
  categoriaAttesa: CategoriaMediaR2
): Promise<boolean> {
  const riga = await db
    .prepare(
      `SELECT 1 FROM media_uploads
       WHERE chiave_r2 = ? AND id_uploader = ? AND categoria = ?`
    )
    .bind(chiaveR2, idUploader, categoriaAttesa)
    .first<{ "1": number }>();

  return riga !== null;
}

/*
  Elimina un record da media_uploads (es. quando l'oggetto R2 viene cancellato).
*/
export async function eliminaUploadMedia(
  db: D1Database,
  chiaveR2: string
): Promise<void> {
  await db
    .prepare(`DELETE FROM media_uploads WHERE chiave_r2 = ?`)
    .bind(chiaveR2)
    .run();
}
