/*
  Tipi TypeScript per l'entità sessione.
  I valori di scade_il e creata_il sono stringhe ISO 8601
  come restituite da SQLite con datetime().
*/

export interface Sessione {
  id: string;
  id_account: number;
  scade_il: string;
  creata_il: string;
}

export interface NuovaSessione {
  id: string;
  id_account: number;
  scade_il: string;
}
