/*
  File indice dei tipi TypeScript.
  Riesporta tutto da un unico punto di ingresso per import puliti.
  
  Uso: import type { Gruppo, Account, Evento } from "@/types";
*/

export type {
  TipoGruppo,
  StatoGruppo,
  Gruppo,
  NuovoGruppo,
  AggiornamentoGruppo,
  SocialGruppo,
} from "./gruppo";

export type {
  RuoloAccount,
  StatoAccount,
  Account,
  AccountPubblico,
  NuovoAccount,
  AggiornamentoAccount,
} from "./account";

export { GERARCHIA_RUOLI } from "./account";

export type { Sessione, NuovaSessione } from "./sessione";

export type {
  CategoriaEvento,
  StatoModerazione,
  Evento,
  NuovoEvento,
  AggiornamentoEvento,
  EventoConGruppo,
} from "./evento";

export type {
  Articolo,
  NuovoArticolo,
  AggiornamentoArticolo,
  ArticoloConDettagli,
} from "./articolo";

export type {
  ImmagineInline,
  NuovaImmagineInline,
} from "./immagine_inline";

export type {
  DatiAcquisizione,
  Fotografia,
  NuovaFotografia,
  AggiornamentoFotografia,
  FotografiaConDettagli,
} from "./fotografia";

export { parseDatiAcquisizione } from "./fotografia";

export type {
  TipoEntitaModerata,
  LogModerazione,
  NuovoLogModerazione,
  AzioneModerazione,
} from "./log_moderazione";

export { AZIONI_MODERAZIONE } from "./log_moderazione";

export type {
  CategoriaMediaR2,
  MediaUpload,
  RispostaUpload,
  RispostaErrore,
} from "./media";

export { PREFISSI_R2 } from "./media";
