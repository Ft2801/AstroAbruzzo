/*
  Tipi TypeScript per l'entità articolo.
  stato_moderazione condivide lo stesso tipo di Evento.
*/

import type { StatoModerazione } from "./evento";

export type { StatoModerazione };

export interface Articolo {
  id: number;
  titolo: string;
  corpo: string;
  id_gruppo: number;
  id_autore: number;
  stato_moderazione: StatoModerazione;
  pubblicato_il: string | null;
  creato_il: string;
  aggiornato_il: string;
}

export interface NuovoArticolo {
  titolo: string;
  corpo: string;
  id_gruppo: number;
  id_autore: number;
}

export interface AggiornamentoArticolo {
  titolo?: string;
  corpo?: string;
  stato_moderazione?: StatoModerazione;
  pubblicato_il?: string | null;
}

/*
  Articolo arricchito con i dati di autore e gruppo.
  Usato nelle pagine pubbliche.
*/
export interface ArticoloConDettagli extends Articolo {
  nome_autore: string;
  cognome_autore: string;
  nome_gruppo: string;
}
