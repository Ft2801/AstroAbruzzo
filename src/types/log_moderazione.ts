/*
  Tipi TypeScript per l'entità log_moderazione.
  Il log è immutabile: non esiste un tipo di aggiornamento.
  
  tipo_entita corrisponde al nome SQL 'tipo_entita' (senza apostrofo).
  Il documento originale riportava 'tipo_entita'' con apostrofo,
  interpretato come refuso tipografico.
*/

export type TipoEntitaModerata =
  | "gruppo"
  | "account"
  | "evento"
  | "articolo"
  | "fotografia";

export interface LogModerazione {
  id: number;
  id_moderatore: number;
  tipo_entita: TipoEntitaModerata;
  id_entita: number;
  azione: string;
  nota: string | null;
  creato_il: string;
}

export interface NuovoLogModerazione {
  id_moderatore: number;
  tipo_entita: TipoEntitaModerata;
  id_entita: number;
  azione: string;
  nota?: string | null;
}

/*
  Azioni standard usate nel sistema di moderazione.
  Non è un enum rigido: il campo 'azione' in SQL è testo libero,
  ma queste costanti garantiscono coerenza nel codice applicativo.
*/
export const AZIONI_MODERAZIONE = {
  GRUPPO_APPROVATO: "gruppo_approvato",
  GRUPPO_RIFIUTATO: "gruppo_rifiutato",
  GRUPPO_SOSPESO: "gruppo_sospeso",
  GRUPPO_RIAPERTO: "gruppo_riaperto",
  GRUPPO_MODIFICATO: "gruppo_modificato",
  EVENTO_APPROVATO: "evento_approvato",
  EVENTO_RIFIUTATO: "evento_rifiutato",
  ARTICOLO_APPROVATO: "articolo_approvato",
  ARTICOLO_RIFIUTATO: "articolo_rifiutato",
  FOTOGRAFIA_APPROVATA: "fotografia_approvata",
  FOTOGRAFIA_RIFIUTATA: "fotografia_rifiutata",
  ACCOUNT_DISATTIVATO: "account_disattivato",
  ACCOUNT_RIATTIVATO: "account_riattivato",
  ACCOUNT_MODIFICATO: "account_modificato",
  SESSIONE_REVOCATA: "revoca_sessione",
} as const;

export type AzioneModerazione =
  (typeof AZIONI_MODERAZIONE)[keyof typeof AZIONI_MODERAZIONE];
