/*
  Tipi TypeScript per l'entità immagine_inline.
  Le immagini inline sono incorporate nel corpo degli articoli
  tramite segnaposto [[immagine:chiave_r2|didascalia]].
*/

export interface ImmagineInline {
  id: number;
  id_articolo: number;
  chiave_r2: string;
  didascalia: string | null;
  creata_il: string;
}

export interface NuovaImmagineInline {
  id_articolo: number;
  chiave_r2: string;
  didascalia?: string | null;
}
