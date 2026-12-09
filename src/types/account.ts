/*
  Tipi TypeScript per l'entità account.
  Gli enum rispecchiano esattamente i vincoli CHECK SQL della migrazione 0002.
*/

export type RuoloAccount =
  | "super_admin"
  | "referente_principale"
  | "moderatore_gruppo";

export type StatoAccount = "attivo" | "disattivato";

export interface Account {
  id: number;
  nome: string;
  cognome: string;
  email: string;
  hash_password: string;
  ruolo: RuoloAccount;
  id_gruppo: number | null;
  stato: StatoAccount;
  password_cambiata: number; // 0 = deve cambiare, 1 = già cambiata
  creato_il: string;
  aggiornato_il: string;
}

/*
  Versione dell'account priva di hash_password.
  Usata per passare i dati dell'utente autenticato alle pagine,
  senza mai esporre l'hash al client.
*/
export interface AccountPubblico {
  id: number;
  nome: string;
  cognome: string;
  email: string;
  ruolo: RuoloAccount;
  id_gruppo: number | null;
  stato: StatoAccount;
  password_cambiata: number; // 0 = deve cambiare, 1 = già cambiata
  creato_il: string;
  aggiornato_il: string;
}

export interface NuovoAccount {
  nome: string;
  cognome: string;
  email: string;
  hash_password: string;
  ruolo: RuoloAccount;
  id_gruppo?: number | null;
}

export interface AggiornamentoAccount {
  ruolo?: RuoloAccount;
  id_gruppo?: number | null;
  stato?: StatoAccount;
}

/*
  Gerarchia dei ruoli per il controllo degli accessi.
  Un valore più alto indica un ruolo con più privilegi.
  Usato dalla funzione requireAuth.
*/
export const GERARCHIA_RUOLI: Record<RuoloAccount, number> = {
  moderatore_gruppo: 1,
  referente_principale: 2,
  super_admin: 3,
};
