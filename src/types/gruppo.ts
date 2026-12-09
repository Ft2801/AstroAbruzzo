/*
  Tipi TypeScript per l'entità gruppo.
  Gli enum rispecchiano esattamente i vincoli CHECK SQL della migrazione 0001.
*/

export type TipoGruppo =
  | "associazione"
  | "osservatorio"
  | "gruppo_informale";

export type StatoGruppo =
  | "in_attesa"
  | "approvato"
  | "sospeso"
  | "rifiutato";

export interface Gruppo {
  id: number;
  nome: string;
  tipo: TipoGruppo;
  anno_fondazione: number | null;
  comune: string;
  provincia: string;
  indirizzo: string | null;
  sito_web: string | null;
  email: string;
  telefono: string | null;
  social_json: string | null;
  descrizione: string | null;
  logo_chiave_r2: string | null;
  stato: StatoGruppo;
  data_iscrizione: string;
  aggiornato_il: string;
}

/*
  Versione del gruppo senza i campi generati automaticamente dal DB.
  Usata per l'inserimento di nuovi record.
*/
export interface NuovoGruppo {
  nome: string;
  tipo: TipoGruppo;
  anno_fondazione?: number | null;
  comune: string;
  provincia: string;
  indirizzo?: string | null;
  sito_web?: string | null;
  email: string;
  telefono?: string | null;
  social_json?: string | null;
  descrizione?: string | null;
  logo_chiave_r2?: string | null;
}

/*
  Campi aggiornabili di un gruppo esistente.
*/
export interface AggiornamentoGruppo {
  nome?: string;
  tipo?: TipoGruppo;
  anno_fondazione?: number | null;
  comune?: string;
  provincia?: string;
  indirizzo?: string | null;
  sito_web?: string | null;
  email?: string;
  telefono?: string | null;
  social_json?: string | null;
  descrizione?: string | null;
  logo_chiave_r2?: string | null;
  stato?: StatoGruppo;
}

/*
  Social network del gruppo, deserializzato da social_json.
*/
export interface SocialGruppo {
  facebook?: string;
  instagram?: string;
  twitter?: string;
  youtube?: string;
  altro?: string;
}
