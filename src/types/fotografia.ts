/*
  Tipi TypeScript per l'entità fotografia.
*/

import type { StatoModerazione } from "./evento";

export type { StatoModerazione };

export interface DatiAcquisizione {
  strumento?: string;
  data_ripresa?: string;
  luogo_ripresa?: string;
  focale?: string;
  tempo_esposizione?: string;
  iso?: string;
  numero_scatti?: number;
  sensore?: string;
  filtri?: string;
  elaborazione?: string;
}

export interface Fotografia {
  id: number;
  titolo: string;
  id_gruppo: number;
  id_autore: number;
  chiave_r2: string;
  dati_acquisizione_json: string | null;
  didascalia: string | null;
  stato_moderazione: StatoModerazione;
  pubblicata_il: string | null;
  creata_il: string;
  aggiornato_il: string;
}

export interface NuovaFotografia {
  titolo: string;
  id_gruppo: number;
  id_autore: number;
  chiave_r2: string;
  dati_acquisizione_json?: string | null;
  didascalia?: string | null;
}

export interface AggiornamentoFotografia {
  titolo?: string;
  dati_acquisizione_json?: string | null;
  didascalia?: string | null;
  stato_moderazione?: StatoModerazione;
  pubblicata_il?: string | null;
}

/*
  Fotografia arricchita con i dati di autore e gruppo.
*/
export interface FotografiaConDettagli extends Fotografia {
  nome_autore: string;
  cognome_autore: string;
  nome_gruppo: string;
}

/*
  Deserializza il campo dati_acquisizione_json in modo sicuro.
  Restituisce null se il campo è assente, vuoto o non è JSON valido.
*/
export function parseDatiAcquisizione(
  json: string | null
): DatiAcquisizione | null {
  if (!json || json.trim() === "") return null;
  try {
    const parsed = JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as DatiAcquisizione;
  } catch {
    return null;
  }
}
