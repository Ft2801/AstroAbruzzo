/*
  Tipi TypeScript per l'entità evento.
  Gli enum rispecchiano esattamente i vincoli CHECK SQL della migrazione 0004.
*/

export type CategoriaEvento =
  | "osservazione"
  | "conferenza"
  | "corso"
  | "altro";

export type StatoModerazione = "in_attesa" | "approvato" | "rifiutato";

export interface Evento {
  id: number;
  titolo: string;
  descrizione: string;
  data_inizio: string;
  data_fine: string | null;
  luogo: string;
  categoria: CategoriaEvento;
  id_gruppo_organizzatore: number | null;
  id_creatore: number;
  stato_moderazione: StatoModerazione;
  creato_il: string;
  aggiornato_il: string;
}

export interface NuovoEvento {
  titolo: string;
  descrizione: string;
  data_inizio: string;
  data_fine?: string | null;
  luogo: string;
  categoria: CategoriaEvento;
  id_gruppo_organizzatore?: number | null;
  id_creatore: number;
}

export interface AggiornamentoEvento {
  titolo?: string;
  descrizione?: string;
  data_inizio?: string;
  data_fine?: string | null;
  luogo?: string;
  categoria?: CategoriaEvento;
  id_gruppo_organizzatore?: number | null;
  stato_moderazione?: StatoModerazione;
}

/*
  Evento arricchito con i dati del gruppo organizzatore.
  Usato nelle pagine pubbliche che mostrano l'elenco degli eventi.
*/
export interface EventoConGruppo extends Evento {
  nome_gruppo: string | null;
}
