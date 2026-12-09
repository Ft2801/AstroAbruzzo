/*
  Costanti di sicurezza condivise tra middleware e endpoint API.
  Estratte in un modulo separato per evitare la dipendenza circolare con
  `astro:middleware` (modulo virtuale non disponibile nei test).
*/

/*
  Hash Argon2id dell'account demo id=999 documentato nella migrazione
  0014_seed_dati_demo.sql. In ambiente di produzione l'autenticazione
  di questo account con l'hash noto è rifiutata: se la migrazione
  viene applicata per errore al database di produzione, l'account
  resta inutilizzabile e l'amministratore legittimo deve crearne uno
  nuovo tramite scripts/genera-hash.js + wrangler.
*/
export const HASH_DEMO_ADMIN_NOTO =
  "$argon2id$v=19$m=65536,t=3,p=1$m64obU6Pi1BrUAsUXwixKA$G8UWgkpwfY6ri3iWK8VDWGeQPj7scKcgBdeCTo6h7Qs";
