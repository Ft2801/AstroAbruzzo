/*
  Tipi TypeScript per la gestione dei media su R2.
  Usati dal componente UploadImmagine e dall'endpoint /api/media/upload.
*/

export type CategoriaMediaR2 =
  | "logo_gruppo"
  | "fotografia"
  | "immagine_inline";

/*
  Prefissi delle cartelle R2 per categoria, con slash finale inclusa.
  Usati sia nella generazione delle chiavi univoche (src/pages/api/media/upload.ts)
  sia nella validazione delle chiavi fornite dai client (src/lib/validazione-media.ts).
  La convenzione con slash finale garantisce coerenza tra generazione e
  validazione: una chiave viene sempre costruita come
  `${PREFISSI_R2[categoria]}${anno}/${mese}/${uuid}${estensione}` e validata
  con `chiave.startsWith(PREFISSI_R2[categoria])`.
*/
export const PREFISSI_R2: Record<CategoriaMediaR2, string> = {
  logo_gruppo: "loghi/",
  fotografia: "fotografie/",
  immagine_inline: "inline/",
};

/*
  Record della tabella media_uploads. Traccia ownership degli oggetti R2:
  un utente può referenziare solo chiavi R2 che ha caricato lui stesso.
  Per gli upload anonimi del logo gruppo (iscrizione pubblica), id_uploader
  è NULL e il tracciamento si limita alla categoria e alla chiave.
*/
export interface MediaUpload {
  id: number;
  chiave_r2: string;
  id_uploader: number | null;
  categoria: CategoriaMediaR2;
  caricato_il: string;
}

/*
  Risposta dell'endpoint di upload in caso di successo.
*/
export interface RispostaUpload {
  chiave: string;
}

/*
  Risposta dell'endpoint in caso di errore.
  Formato coerente per tutti gli endpoint.
*/
export interface RispostaErrore {
  errore: string;
  codice: string;
}
