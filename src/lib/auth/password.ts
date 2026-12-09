/*
  Hashing e verifica password con Argon2id.

  Scelta libreria: @node-rs/argon2
  Motivazione: fornisce binding nativi e variante WASM, compatibile con
  Workers senza richiedere moduli nativi Node.js. È l'unica implementazione
  Argon2 verificata funzionante su Workers nel piano gratuito.
  Alternativa scartata: il pacchetto "argon2" richiede moduli nativi Node.js
  non disponibili nel runtime Workers. La variante WASM di @node-rs/argon2 viene risolta automaticamente dal bundler quando il target e wasm32.

  Parametri Argon2id scelti:
  - memoryCost: 65536 (64 MB) - bilanciamento sicurezza/tempo sul Worker
  - timeCost: 3 - numero di iterazioni
  - parallelism: 1 - Workers è single-threaded
  - outputLen: 32 byte
  
  Questi parametri sono conformi alle raccomandazioni OWASP per Argon2id
  (memoria minima 64 MB, iterazioni minime 1 con memoria elevata).
*/

import { hash, verify } from "@node-rs/argon2";

const PARAMETRI_ARGON2 = {
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
  outputLen: 32,
} as const;

/*
  Genera l'hash Argon2id di una password in chiaro.
  Il salt è generato automaticamente dalla libreria.
  Restituisce la stringa hash codificata nel formato PHC (include salt e parametri).
*/
export async function hashPassword(passwordInChiaro: string): Promise<string> {
  return hash(passwordInChiaro, PARAMETRI_ARGON2);
}

/*
  Verifica una password in chiaro contro un hash Argon2id esistente.
  Restituisce true se la password corrisponde, false altrimenti.
  Non lancia eccezioni per password errate: restituisce false.

  Nota: la funzione verify() di @node-rs/argon2 ricava i parametri (memoryCost,
  timeCost, parallelism) direttamente dall'hash nel formato PHC, quindi non è
  necessario passarli esplicitamente. Per questo motivo verify() riceve solo
  l'hash e la password in chiaro.
*/
export async function verificaPassword(
  passwordInChiaro: string,
  hashEsistente: string
): Promise<boolean> {
  try {
    return await verify(hashEsistente, passwordInChiaro);
  } catch {
    return false;
  }
}
