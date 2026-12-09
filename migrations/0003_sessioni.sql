-- Migrazione 0003: tabella sessioni
-- Sessioni autenticate degli utenti.
-- id: stringa casuale generata con crypto.getRandomValues, minimo 32 byte in hex.
-- CASCADE su id_account: se un account viene rimosso in via eccezionale
--   (operazione manuale diretta su DB, non tramite applicazione),
--   le sue sessioni vengono eliminate automaticamente.
-- L'applicazione non cancella mai gli account: usa solo stato = 'disattivato'.
-- Le sessioni scadute vengono eliminate dal cron job /api/cron/pulizia-sessioni.

CREATE TABLE sessioni (
  id          TEXT    PRIMARY KEY,
  id_account  INTEGER NOT NULL
              REFERENCES account (id) ON DELETE CASCADE ON UPDATE CASCADE,
  scade_il    TEXT    NOT NULL,
  creata_il   TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_sessioni_id_account ON sessioni (id_account);
CREATE INDEX idx_sessioni_scade_il   ON sessioni (scade_il);
